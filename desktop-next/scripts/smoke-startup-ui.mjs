import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
// Waiting for every system font can miss the short animation phase on a cold
// Windows font cache. Capture the current phase without that unrelated wait.
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1';
const root=path.resolve(import.meta.dirname,'..'),output=path.resolve(root,'../output/startup-connection');fs.mkdirSync(output,{recursive:true});
const source=fs.readFileSync(path.join(root,'src/native.ts'),'utf8');
const settings=vm.runInNewContext('('+source.match(/defaultSettings:Settings=(\{[^\n]+\});/)[1]+')');
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');const file=path.resolve(root,'dist','.'+url.pathname+(url.pathname==='/'?'index.html':''));if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.png':'image/png'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const errors=[],report={};
async function fixture({mode='dark',status='connected',enabled=true,motion=true,reducedMotion='no-preference',viewport={width:1080,height:840},record=false}={}){
 const page=await browser.newPage({viewport,reducedMotion,...(record?{recordVideo:{dir:output,size:viewport}}:{})});page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install();
 await page.addInitScript(({settings,mode,status,enabled,motion})=>{
  localStorage.setItem('plana-panel-theme',JSON.stringify({h:324,s:70,v:78,alpha:1,scale:1,glass:true,mode,startupAnimation:enabled}));
  window.calls=[];window.isTauri=true;window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
  window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:()=>1,invoke:async(command,args={})=>{
   window.calls.push({command,args});
   if(command==='initialize'){if(status==='slow')return new Promise(()=>{});if(status==='error')throw Error('启动配置读取失败（测试）');return {settings:{...settings,autoUpdatePatches:false,idleEnabled:false,transitionsEnabled:motion},version:'startup-test',sessionAutoApprove:false};}
   if(command==='sidebar_backdrop')return new ArrayBuffer(0);
   if(command==='provider_config')return {channel:'custom',model:'fixture',ready:status==='connected'};
   if(command==='vision_config'||command==='speech_config')return {channel:'cloud',ready:false};
   if(command==='check_releases')return {available:false};
   if(command==='cloud_request'){if(args.route==='/api/state')return {character:'plana',revision:1};if(args.route==='/api/feedback/mine')return {rows:[],unread:[],total:0};return {};}
   return null;
  }};
 },{settings,mode,status,enabled,motion});
 await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
 return page;
}
async function snapshot(page,name){
 // PNG capture on Windows can outlast a short phase. Freeze app timers during
 // capture so screenshots cannot accidentally contain a later empty beat.
 await page.clock.pauseAt(new Date(Date.now()+20));
 await page.screenshot({path:path.join(output,name)});
 await page.clock.resume();
}
try{
 const page=await fixture({record:true});const previewVideo=page.video();
 await page.locator('.startup-screen[data-phase=connecting]').waitFor();await page.waitForTimeout(100);
 await page.locator('.startup-screen').evaluate(screen=>{
  window.startupPhases=[{phase:screen.dataset.phase,time:performance.now()}];
  new MutationObserver(()=>window.startupPhases.push({phase:screen.dataset.phase,time:performance.now(),coreOpacity:getComputedStyle(screen.querySelector('.startup-core')).opacity,success:screen.dataset.success})).observe(screen,{attributes:true,attributeFilter:['data-phase']});
 });
 assert(await page.locator('.app-shell').evaluate(el=>el.inert));
 assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.command==='sidebar_backdrop'&&c.args.enabled).length),0);
 await snapshot(page,'dark-connecting.png');
 await page.locator('.startup-screen[data-phase=complete]').waitFor();
 assert.equal(await page.locator('.startup-copy h1').innerText(),'Complete!');
 await page.waitForTimeout(200);await snapshot(page,'dark-complete.png');
 const arcBefore=await page.locator('.startup-ring-inner').evaluate(el=>getComputedStyle(el).transform);
 await page.waitForTimeout(160);
 assert.notEqual(await page.locator('.startup-ring-inner').evaluate(el=>getComputedStyle(el).transform),arcBefore,'The ring should scan around its perimeter');
 await page.locator('.startup-screen[data-phase=seal]').waitFor();await page.waitForTimeout(310);
 assert(await page.locator('.startup-seal image').evaluate(el=>el.href.baseVal.includes('startup-council-emblem')),'Use the supplied Council logo');
 assert(await page.locator('.startup-seal').evaluate(el=>el.getBoundingClientRect().width>=280),'The emblem should be larger than the old 216px version');
 await snapshot(page,'dark-seal.png');
 await page.locator('.startup-screen').waitFor({state:'detached'});
 const phases=await page.evaluate(()=>window.startupPhases);
 assert.deepEqual(phases.map(p=>p.phase),['connecting','acquiring','complete','handoff','seal','leaving']);
 for(const phase of ['acquiring','handoff'])assert.equal(phases.find(p=>p.phase===phase).coreOpacity,'0','The film has an empty frame between states');
 report.timeline=phases;
 assert.equal(await page.locator('.app-shell').evaluate(el=>el.inert),false);
 const calls=await page.evaluate(()=>window.calls.filter(c=>c.command==='initialize'||c.command==='provider_config').length);
 await page.getByRole('button',{name:'外观与感受',exact:true}).click();
 await page.getByRole('button',{name:'预览启动动画'}).click();
 await page.locator('.startup-screen').waitFor();await page.keyboard.press('Escape');await page.locator('.startup-screen').waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.command==='initialize'||c.command==='provider_config').length),calls);
 report.connected={realState:true,glassPaused:true,skip:true,replayDoesNotReconnect:true,scanningArcs:true,emptyHandoffs:true};await page.close();await previewVideo.saveAs(path.join(output,'startup-preview.webm'));
 const light=await fixture({mode:'light',viewport:{width:750,height:756}});await light.locator('.startup-screen[data-phase=connecting]').waitFor();await light.waitForTimeout(100);await snapshot(light,'light-connecting-750x756.png');
 assert(await light.locator('.startup-core').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=10&&r.right<=innerWidth-10&&r.top>=65&&r.bottom<=innerHeight-65;}));await light.close();
 const compact=await fixture({viewport:{width:720,height:600}});await compact.locator('.startup-screen[data-phase=seal]').waitFor();await compact.waitForTimeout(310);
 assert(await compact.locator('.startup-seal').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=10&&r.right<=innerWidth-10&&r.top>=55&&r.bottom<=innerHeight-55;}),'Emblem fits minimum window');
 await snapshot(compact,'dark-seal-720x600.png');await compact.close();report.compactWindow=true;
 for(const status of ['offline','error']){
  const page=await fixture({status});await page.locator('.startup-screen[data-phase=complete]').waitFor();
  assert.equal(await page.locator('.startup-copy h1').innerText(),'Local Mode');
  assert.equal(await page.locator('.startup-screen').getAttribute('data-success'),'false');
  await snapshot(page,status+'.png');await page.locator('.startup-screen').waitFor({state:'detached'});
  report[status]={notReportedAsConnected:true,entersWorkspace:true};await page.close();
 }
 const slow=await fixture({status:'slow'});await slow.waitForTimeout(6200);assert.match(await slow.locator('.startup-description').innerText(),/可以先进入/);
 await slow.getByRole('button',{name:'直接进入'}).click();assert.equal(await slow.locator('.startup-screen').getAttribute('data-success'),'false');assert.equal(await slow.locator('.startup-seal').evaluate(el=>getComputedStyle(el).visibility),'hidden');await slow.locator('.startup-screen').waitFor({state:'detached'});report.slowSkip=true;await slow.close();
 const timeout=await fixture({status:'slow'});await timeout.locator('.startup-screen').waitFor({state:'detached',timeout:12000});report.boundedWait=true;await timeout.close();
 const reduced=await fixture({reducedMotion:'reduce'});await reduced.locator('.startup-screen').waitFor({state:'detached',timeout:1800});report.reducedMotion=true;await reduced.close();
 const disabledMotion=await fixture({motion:false});await disabledMotion.locator('.startup-screen').waitFor({state:'detached',timeout:1800});report.transitionsSetting=true;await disabledMotion.close();
 const disabled=await fixture({enabled:false});assert.equal(await disabled.locator('.startup-screen').count(),0);report.disabledPreference=true;await disabled.close();
 assert.deepEqual(errors,[]);report.errors=errors;fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
