// Read-only provider diagnostics with generated pixels; never reads the desktop.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {deflateSync} from 'node:zlib';
const directory=path.join(process.env.APPDATA,'com.planaalive.next');
const config=JSON.parse(await fs.readFile(path.join(directory,'vision-provider.json'),'utf8'));
if(config.channel!=='custom')throw Error('Vision does not use a custom provider');
const modelOverride=process.argv.find(arg=>arg.startsWith('--model='))?.slice(8);
if(modelOverride)config.model=modelOverride;
let key;
try {
 key=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
 "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $c=Get-Content -Raw -LiteralPath (Join-Path $env:APPDATA 'com.planaalive.next/vision-provider.json')|ConvertFrom-Json; $b=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($c.encryptedKey),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Text.Encoding]::UTF8.GetString($b)); [Array]::Clear($b,0,$b.Length)"
 ],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']});
} catch { throw new Error('Unable to decrypt the local vision provider credential'); }
if(!key?.trim())throw new Error('Vision provider credential is empty');
const endpoint=new URL(config.url);const base=endpoint.pathname.replace(/\/$/,'');if(!base.endsWith('/chat/completions'))endpoint.pathname=(base||'/v1')+'/chat/completions';
const modelsUrl=new URL(endpoint);modelsUrl.pathname=modelsUrl.pathname.replace(/\/chat\/completions$/,'/models');
function scrub(value){return String(value??'').split(key).join('[redacted]').replace(/sk-[A-Za-z0-9_-]+/g,'[redacted]').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'[email]').slice(0,1200);}
function errorInfo(body){const error=body?.error??body;return {code:typeof error?.code==='string'?scrub(error.code):undefined,type:typeof error?.type==='string'?scrub(error.type):undefined,message:typeof error?.message==='string'?scrub(error.message):typeof error==='string'?scrub(error):undefined};}
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(type,data){const label=Buffer.from(type),result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);label.copy(result,4);data.copy(result,8);result.writeUInt32BE(crc32(Buffer.concat([label,data])),data.length+8);return result;}
const header=Buffer.alloc(13);header.writeUInt32BE(32);header.writeUInt32BE(16,4);header[8]=8;header[9]=2;const pixels=Buffer.alloc(97*16);
for(let y=0;y<16;y++)for(let x=0;x<32;x++)pixels[y*97+1+x*3+(x<16?0:2)]=255;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
const report={checkedAt:new Date().toISOString(),endpoint:endpoint.href,model:config.model,syntheticImage:true};
try{
 const models=await fetch(modelsUrl,{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(20000)});const data=await models.json().catch(()=>({}));
 report.modelsStatus=models.status;
 if(models.ok){const ids=(data.data??[]).map(m=>m.id).filter(id=>typeof id==='string');report.configuredModelListed=ids.includes(config.model);report.relatedModels=ids.filter(id=>/gemini|flash|gpt-4|gpt-5|qwen.*vl|claude.*haiku/i.test(id)).slice(0,100);}else report.modelsError=errorInfo(data);
 if(process.argv.includes('--list-only')){report.allModels=(data.data??[]).map(m=>m.id).filter(id=>typeof id==='string').slice(0,250);console.log(JSON.stringify(report,null,2));process.exit(0);}
 const response=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:config.model,stream:false,max_tokens:500,messages:[{role:'user',content:[{type:'text',text:'这张合成测试图的左右两侧分别是什么颜色？只回答颜色。'},{type:'image_url',image_url:{url:'data:image/png;base64,'+png.toString('base64')}}]}]}),redirect:'error',signal:AbortSignal.timeout(90000)});
 const body=await response.json().catch(()=>({}));report.visionStatus=response.status;
 if(response.ok){const content=body.choices?.[0]?.message?.content;report.response=typeof content==='string'?scrub(content):undefined;report.validColors=typeof content==='string'&&/红/.test(content)&&/蓝/.test(content);}else report.visionError=errorInfo(body);
 if(!response.ok&&!process.argv.includes('--no-control')){
  const control=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:config.model,stream:false,max_tokens:32,messages:[{role:'user',content:'只回复 OK。'}]}),redirect:'error',signal:AbortSignal.timeout(90000)});
  const controlBody=await control.json().catch(()=>({}));report.textControlStatus=control.status;
  if(control.ok)report.textControlHasContent=Boolean(controlBody.choices?.[0]?.message?.content);else report.textControlError=errorInfo(controlBody);
 }
}catch(error){report.failure=scrub(error.message);}finally{key=undefined;}
const output=path.resolve(process.argv[2]||'../output/initiative-repair-20261204/vision-provider-check.json');await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
