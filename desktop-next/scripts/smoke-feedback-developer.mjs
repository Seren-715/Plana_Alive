import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..'),output=path.resolve(root,'../output/feedback-developer');fs.mkdirSync(output,{recursive:true});
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
const nativeSource=fs.readFileSync(path.join(root,'src/native.ts'),'utf8');
const settings=vm.runInNewContext('('+nativeSource.match(/defaultSettings:Settings=(\{[^\n]+\});/)[1]+')');
const ticket={id:'smoke-feedback-ticket-123',code:'PLANA-smoke-feedback-ticket-123',title:'合成工单：字幕停留',content:'完整原文\n第二行不应被截断',created_at:new Date().toISOString(),review_status:'accepted',review_note:'已确认',review_revision:2,implementation_status:'done',implementation_version:'0.4.0-alpha.13',hasDiagnostics:true,history:[{revision:2,created_at:new Date().toISOString(),kind:'implementation',status:'done',version:'0.4.0-alpha.13',note:'已修复并验证字幕停留'}]};
const server=http.createServer((req,res)=>{const relative=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\//,'')||'index.html';let file=path.resolve(root,'dist',relative);if(!file.startsWith(path.join(root,'dist')+path.sep)){res.writeHead(403).end();return;}if(!fs.existsSync(file))file=path.resolve(root,'public',relative);if(!file.startsWith(path.join(root,'public')+path.sep)&&!file.startsWith(path.join(root,'dist')+path.sep)){res.writeHead(403).end();return;}if(!fs.existsSync(file)){res.writeHead(404).end();return;}const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.ogg':'audio/ogg'};res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1200,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(({settings,ticket,version})=>{
  let seen=false;window.wireCallbacks={};window.fixtureFunctions={};window.isTauri=true;window.fixtureCalls=[];window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:fn=>{const id=Object.keys(window.fixtureFunctions).length+1;window.fixtureFunctions[id]=fn;return id;},invoke:async(command,args={})=>{
   window.fixtureCalls.push({command,args});if(command==='plugin:event|listen'){window.wireCallbacks[args.event]=args.handler;return args.handler;}
   if(command==='initialize')return {settings,version,sessionAutoApprove:false};
   if(command==='save_settings'){Object.assign(settings,args.patch);return {...settings};}
   if(command==='provider_config')return {channel:'custom',model:'fixture',url:'https://fixture.invalid/v1',ready:true};
   if(command==='vision_config'||command==='speech_config')return {channel:'cloud',ready:false};
   if(command==='recent_diagnostics')return {formatVersion:2,events:[{event:'error',source:'native',status:503}]};
   if(command==='cloud_request'){
    if(args.route==='/api/feedback/mine')return {identity:'PLANA-FIXTURE',rows:[ticket],unread:seen?[]:[ticket],total:1,limit:25,page:1};
    if(args.route==='/api/feedback/seen'){seen=true;return {ok:true};}
    if(args.route==='/api/feedback')return {received:true,id:args.body.requestId,code:'PLANA-'+args.body.requestId};
    if(args.route==='/api/state')return {character:'plana',revision:1};
    if(args.route==='/api/control')return {...args.body,revision:2};
    return {};
   }
   if(command==='provider_generate')return JSON.stringify({reply:'老师，我在这里。',speech:'先生、ここにいます。',control:{emotion:'neutral'}});
   if(command==='check_releases')return {available:false};
   if(command==='desktop_presence')return {available:false};
   return null;
  }};
 },{settings:{...settings,idleEnabled:false,chatVoice:false},ticket,version});
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByRole('dialog',{name:'反馈有新结果'}).waitFor();await page.screenshot({path:path.join(output,'startup-popup.png'),fullPage:true});await page.getByRole('button',{name:'我已查看'}).click();await page.getByRole('dialog',{name:'反馈有新结果'}).waitFor({state:'hidden'});
 await page.getByRole('button',{name:'反馈与建议'}).click();await page.getByText(ticket.content,{exact:true}).waitFor({state:'attached'});
 const form=page.locator('form.feedback-form');await form.locator('input:not([type=checkbox])').fill('合成提交');await form.locator('textarea').fill('用户原文完整保留');await form.getByRole('button',{name:'提交工单'}).click();
 await page.waitForFunction(()=>window.fixtureCalls.some(c=>c.args?.route==='/api/feedback'));
 const submitted=await page.evaluate(()=>window.fixtureCalls.find(c=>c.args?.route==='/api/feedback').args.body);assert.equal(submitted.content,'用户原文完整保留');assert.equal(submitted.diagnostics.events[0].status,503);assert.equal(submitted.evidence,undefined);
 await form.locator('input:not([type=checkbox])').fill('授权附件测试');await form.locator('textarea').fill('复现后上传');
 await form.getByRole('checkbox',{name:'附带当前对话记录'}).check();await form.getByRole('checkbox',{name:'临时记录模型请求与响应'}).check();
 await page.getByRole('button',{name:'与普拉娜对话'}).click();await page.getByRole('textbox',{name:'给普拉娜的消息'}).fill('附件测试');await page.getByRole('button',{name:'发送消息',exact:true}).click();
 await page.waitForFunction(()=>window.fixtureCalls.some(c=>c.command==='provider_generate'));
 await page.locator('.messages').getByText('附件测试',{exact:true}).waitFor({timeout:5000}).catch(async e=>{console.log(await page.locator('.error-banner').allTextContents());console.log(await page.evaluate(()=>window.fixtureCalls.filter(c=>['provider_generate','record_diagnostic'].includes(c.command))));throw e;});
 await page.evaluate(()=>{const id=window.wireCallbacks['feedback-wire'];window.fixtureFunctions[id]({payload:{requestId:'fixture-empty',stage:'model_response',data:{choices:[{message:{content:null,refusal:'fixture'},finish_reason:'content_filter'}],apiKey:'never-upload-secret'}}});});
 await page.getByRole('button',{name:'反馈与建议'}).click();await form.getByRole('button',{name:'提交工单'}).click();assert.equal(await page.evaluate(()=>window.fixtureCalls.filter(c=>c.args?.route==='/api/feedback').length),1);
 await form.getByRole('button',{name:'预览将上传的附件'}).click();const preview=await form.locator('pre').textContent();assert(preview.includes('content_filter'));assert(!preview.includes('never-upload-secret'));
 await page.screenshot({path:path.join(output,'evidence-preview.png'),fullPage:true});
 await form.getByRole('button',{name:'提交工单'}).click();await page.waitForFunction(()=>window.fixtureCalls.filter(c=>c.args?.route==='/api/feedback').length===2);
 const withEvidence=await page.evaluate(()=>window.fixtureCalls.filter(c=>c.args?.route==='/api/feedback')[1].args.body);assert(withEvidence.evidence.conversation.some(m=>m.text==='附件测试'));assert(withEvidence.evidence.requests.some(r=>r.stage==='model_response'));assert.equal(await form.getByRole('checkbox',{name:'临时记录模型请求与响应'}).isChecked(),false);
 await page.getByRole('heading',{name:'我的反馈工单'}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'feedback.png'),fullPage:true});
 await page.getByRole('button',{name:'开发者模式',exact:true}).click();await page.getByRole('checkbox',{name:'启用开发者模式'}).check();await page.getByRole('heading',{name:'工作链',exact:true}).waitFor();
 await page.getByRole('checkbox',{name:'启用参数覆盖'}).check();await page.getByRole('button',{name:'与普拉娜对话'}).click();await page.getByRole('textbox',{name:'给普拉娜的消息'}).fill('合成开发者测试');await page.getByRole('button',{name:'发送消息',exact:true}).click();
 await page.waitForFunction(()=>window.fixtureCalls.some(c=>c.command==='provider_generate'));
 await page.getByRole('button',{name:'开发者模式',exact:true}).click();await page.getByText(/provider_generate/).first().waitFor();await page.getByText(/provider_generate/).first().scrollIntoViewIfNeeded();await page.locator('.trace-entry').filter({hasText:'provider_generate'}).first().locator('summary').click();await page.screenshot({path:path.join(output,'developer.png'),fullPage:true});
 assert.equal(await page.getByRole('dialog',{name:'反馈有新结果'}).count(),0);assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(output,'ui-smoke.json'),JSON.stringify({ok:true,startupPopup:true,acknowledged:true,originalContent:true,automaticLogs:true,developerToggle:true,modelChain:true,pageErrors:errors},null,2));
 console.log('Feedback/developer UI smoke passed');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
