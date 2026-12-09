// Explicit live smoke test. Uploads a generated red/blue image, never desktop pixels.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {deflateSync} from 'node:zlib';
import ts from 'typescript';
import * as desktopProtocol from '../../public/desktop-agent.js';
import * as visualProtocol from '../../public/visual-context.js';
import * as chatProtocol from '../../public/chat-request.js';

if(!process.argv.includes('--live'))throw Error('Use --live to call the configured vision provider and legacy text service with synthetic test data.');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const directory=path.join(process.env.APPDATA,'com.planaalive.next');
const config=JSON.parse(await fs.readFile(path.join(directory,'vision-provider.json'),'utf8'));
const modelOverride=process.argv.find(arg=>arg.startsWith('--model='))?.slice(8);
if(modelOverride)config.model=modelOverride;
if(config.channel!=='custom'||!config.model||!config.url)throw Error('Configure the independent vision provider first.');
const cloudSource=await fs.readFile(path.join(root,'src-tauri/src/main.rs'),'utf8');
const cloud=cloudSource.match(/const CLOUD: &str = "([^"]+)";/)?.[1];
if(!cloud)throw Error('Cannot determine the text service endpoint.');
let key=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  "Add-Type -AssemblyName System.Security; $c=Get-Content -Raw -LiteralPath (Join-Path $env:APPDATA 'com.planaalive.next\\vision-provider.json')|ConvertFrom-Json; $b=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($c.encryptedKey),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Text.Encoding]::UTF8.GetString($b)); [Array]::Clear($b,0,$b.Length)"
],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']});

function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(type,data){const label=Buffer.from(type);const result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);label.copy(result,4);data.copy(result,8);result.writeUInt32BE(crc32(Buffer.concat([label,data])),data.length+8);return result;}
const header=Buffer.alloc(13);header.writeUInt32BE(256);header.writeUInt32BE(128,4);header[8]=8;header[9]=2;
const pixels=Buffer.alloc((256*3+1)*128);
for(let y=0;y<128;y++)for(let x=0;x<256;x++)pixels[y*769+1+x*3+(x<128?0:2)]=255;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
const sample={app:'plana-synthetic-test',title:'Red and blue test graphic',at:Date.now(),fullscreen:false,idleSeconds:0};
const frame={image:'data:image/png;base64,'+png.toString('base64'),at:Date.now(),digest:'synthetic-red-blue',window:sample};
const report={startedAt:new Date().toISOString(),syntheticImage:true,visionModel:config.model,events:[]};
const prompt=(await fs.readFile(path.join(root,'../prompts/plana.system.md'),'utf8')).trim();
let endpoint=new URL(config.url);const base=endpoint.pathname.replace(/\/$/,'');
if(!base.endsWith('/chat/completions'))endpoint.pathname=(base||'/v1')+'/chat/completions';

globalThis.visionSmoke={
 providerGenerate:async(parameters,signal,vision)=>{
  if(!vision)throw Error('Smoke test text channel must remain cloud.');
  const started=performance.now();
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(parameters),signal:AbortSignal.any([signal,AbortSignal.timeout(90000)]),redirect:'error'});
  report.visionHttpStatus=response.status;report.visionSeconds=+( (performance.now()-started)/1000 ).toFixed(2);
  if(!response.ok)throw Error('Vision HTTP '+response.status);
  const data=await response.json();const content=data.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim())throw Error('Vision returned no content.');
  return content;
 },
 desktopContext:async()=>({...sample,at:Date.now()}),captureWindow:async()=>({...frame,at:Date.now()}),
 request:async(route,body,signal)=>{
  if(route!=='/api/chat')throw Error('Unexpected smoke-test route.');
  const visual=body.desktop?.results.find(r=>r.ok&&r.data?.source==='vision-model')?.data.visual;
  visualProtocol.validateVisualEvidence(visual);report.visualSummary=visual.summary;
  const built=chatProtocol.buildChatContext(body,prompt);
  const {parameters}=chatProtocol.chatParameters(built,{model:'smoke-text',promptMode:'system'});
  report.summaryEmbeddedInLocalPrompt=parameters.messages[0].content.includes(JSON.stringify(visual.summary));
  report.textRequestContainsImage=JSON.stringify(body).includes('data:image');
  const started=performance.now();
  const response=await fetch(cloud+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(65000)]),redirect:'error'});
  report.textHttpStatus=response.status;report.textSeconds=+((performance.now()-started)/1000).toFixed(2);
  if(!response.ok){
   const error=await response.json().catch(()=>({}));
   const header=response.headers.get('x-plana-error-code');
   const code=typeof error.code==='string'?error.code:header;
   if(typeof code==='string'&&/^[a-z0-9_]{1,64}$/.test(code))report.textErrorCode=code;
   throw Error('Text HTTP '+response.status);
  }
  return response.json();
 }
};
const names=['request','speechConfig','speechGenerate','providerConfig','providerGenerate','desktopContext','desktopPresence','desktopTool','liveCommand','emit','on','visionConfig','captureWindow'];
const bridge='data:text/javascript,'+encodeURIComponent(names.map(n=>`export const ${n}=(...a)=>globalThis.visionSmoke.${n}(...a);`).join('\n'));
const source=await fs.readFile(path.join(root,'src/companion.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("'./native'",JSON.stringify(bridge));
const {Companion}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const engine={settings:{agentEnabled:true,awarenessEnabled:true,visionEnabled:true,visionInterval:30,windowTextEnabled:false,timeAwareness:false},
 read:()=>({ready:true}),update:()=>{},modules:async name=>({'desktop-agent':desktopProtocol,'visual-context':visualProtocol}[name]),
 diagnostic:(event,details)=>{const {error,...safe}=details;report.events.push({event,...safe,...(error?{failed:true}:{})});}};
const companion=new Companion(engine);companion.provider={channel:'cloud'};companion.vision={...config,ready:true};
try{
 const reply=await companion.chat({text:'请根据当前测试画面，简短说明左右两边各是什么颜色。不要调用其他工具。',character:'plana',history:[]},new AbortController().signal);
 report.reply=reply.reply;
 report.passed=report.summaryEmbeddedInLocalPrompt&&!report.textRequestContainsImage&&/红/.test(reply.reply)&&/蓝/.test(reply.reply);
}catch(error){report.passed=false;report.failure=error.name==='TimeoutError'?'timeout':'pipeline_failed';}
finally{key=undefined;delete globalThis.visionSmoke;}
const output=path.resolve(process.argv.find(arg=>arg.startsWith('--report='))?.slice(9)||path.join(root,'../output/vision-repair-20261203/live-pipeline.json'));
await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({report:output,...report},null,2));
if(!report.passed)process.exitCode=1;
