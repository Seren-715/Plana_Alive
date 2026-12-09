import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1';
const root=path.resolve(import.meta.dirname,'..'),output=path.resolve(root,'../output/session-connection');fs.mkdirSync(output,{recursive:true});
const settings=vm.runInNewContext('('+fs.readFileSync(path.join(root,'src/native.ts'),'utf8').match(/defaultSettings:Settings=(\{[^\n]+\});/)[1]+')');
const csp=JSON.parse(fs.readFileSync(path.join(root,'src-tauri/tauri.conf.json'),'utf8')).app.security.csp;
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');const file=path.resolve(root,'dist','.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
  if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
  res.setHeader('Content-Security-Policy',csp);
  res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.png':'image/png','.webp':'image/webp','.wav':'audio/wav'})[path.extname(file)]||'application/octet-stream');
  res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[],report={};
try{
  const page=await browser.newPage({viewport:{width:1080,height:840}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error'&&/Content Security Policy/.test(msg.text()))errors.push(msg.text());});
  await page.addInitScript(({settings})=>{
    localStorage.setItem('plana-panel-theme',JSON.stringify({h:324,s:70,v:78,alpha:1,scale:1,glass:false,mode:'dark',startupAnimation:false}));
    window.calls=[];window.sceneCompletions=[];window.sessionEnabled=false;window.isTauri=true;window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
    window.addEventListener('message',event=>{
      if(event.origin!==location.origin||event.source!==document.querySelector('iframe')?.contentWindow||event.data?.type!=='completed')return;
      const state=event.source.planaUnlock.state;
      window.sceneCompletions.push({audioPlaying:state.audioPlaying,voiceEndedAt:state.voiceEndedAt,mouthShape:state.mouthShape,at:Date.now()});
    });
    window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:()=>1,invoke:async(command,args={})=>{
      window.calls.push({command,args,at:Date.now()});
      if(command==='initialize')return {settings:{...settings,autoUpdatePatches:false,idleEnabled:false},version:'connection-test',sessionAutoApprove:false};
      if(command==='set_session_consent'){if(window.rejectConsent)throw Error('test permission failure');window.sessionEnabled=args.enabled;return args.enabled;}
      if(command==='provider_config')return {channel:'custom',model:'fixture',ready:true};
      if(command==='vision_config'||command==='speech_config')return {channel:'cloud',ready:false};
      if(command==='check_releases')return {available:false};
      if(command==='cloud_request'){if(args.route==='/api/state')return {character:'plana',revision:1};if(args.route==='/api/feedback/mine')return {rows:[],unread:[],total:0};return {};}
      return null;
    }};
  },{settings});
  await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'感知与主动陪伴',exact:true}).click();
  const toggle=page.getByRole('checkbox',{name:'本次运行自动允许普拉娜的一切请求'});
  const active=()=>page.evaluate(()=>window.sessionEnabled);
  const open=async()=>{
    await toggle.click();await page.getByRole('dialog',{name:'正在与普拉娜连接'}).waitFor();
    const frame=page.frameLocator('iframe[title="普拉娜指尖确认动画"]');
    await frame.locator('#loading').waitFor({state:'hidden'});await page.waitForTimeout(950);assert.equal(await active(),false);
    const layout=await frame.locator('#scene').evaluate(canvas=>{const r=canvas.getBoundingClientRect();return {width:r.width,height:r.height,x:r.x,y:r.y,viewportWidth:innerWidth,viewportHeight:innerHeight};});
    assert(Math.abs(layout.width-layout.viewportWidth)<=1&&Math.abs(layout.height-layout.viewportHeight)<=2,JSON.stringify(layout));
    assert(Math.abs(layout.x)<=1&&Math.abs(layout.y)<=1,JSON.stringify(layout));
    return frame;
  };
  let frame=await open();
  await page.screenshot({path:path.join(output,'desktop-idle.png')});
  await frame.locator('#scene').evaluate(()=>window.parent.postMessage({channel:'plana-session-connection',token:new URLSearchParams(location.search).get('session'),type:'completed'},location.origin));
  assert.equal(await active(),false);
  // No authorization on opening, load, forged completion or a partial hold.
  await page.evaluate(()=>window.postMessage({channel:'plana-session-connection',token:new URL(document.querySelector('iframe').src).searchParams.get('session'),type:'completed'},location.origin));
  assert.equal(await active(),false);
  let finger=frame.locator('#finger');let rect=await finger.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();await page.waitForTimeout(450);await page.mouse.up();
  assert.equal(await active(),false);
  await page.getByRole('button',{name:'取消连接授权'}).click();await page.getByRole('dialog',{name:'正在与普拉娜连接'}).waitFor({state:'hidden'});assert.equal(await active(),false);report.partialHoldCancelled=true;
  // A completed 3.3-second hold is still not authorization; actual voice end is.
  frame=await open();finger=frame.locator('#finger');rect=await finger.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();
  await page.waitForTimeout(1600);await page.screenshot({path:path.join(output,'desktop-scanning.png')});
  await frame.locator('#scene').evaluate(async()=>{const deadline=Date.now()+15000;while(!window.planaUnlock.state.audioPlaying){if(Date.now()>deadline)throw Error(JSON.stringify({phase:window.planaUnlock.state.phase,retry:!document.querySelector('#retryAudio').hidden,history:window.planaUnlock.state.history,ready:window.planaUnlock.state.audioReady}));await new Promise(r=>setTimeout(r,30));}});
  await page.mouse.up();assert.equal(await active(),false);await page.waitForTimeout(650);assert.equal(await active(),false);
  await page.screenshot({path:path.join(output,'desktop-speaking.png')});
  await page.waitForFunction(()=>window.sessionEnabled===true,{timeout:15000});
  await page.getByRole('dialog',{name:'正在与普拉娜连接'}).waitFor({state:'hidden'});await toggle.waitFor();assert.equal(await toggle.isChecked(),true);
  assert.match(await page.locator('.toast').textContent(),/老师，我会陪您工作的。/);
  await page.screenshot({path:path.join(output,'desktop-completed.png')});report.actualAudioEndEnables=true;
  const completion=await page.evaluate(()=>window.sceneCompletions.at(-1));
  assert.equal(completion.audioPlaying,false);assert.equal(typeof completion.voiceEndedAt,'number');assert.equal(completion.mouthShape,0);
  report.mouthSettledAfterAudio=true;
  // Disabling is immediate and never starts the scene again.
  await toggle.click();await page.waitForFunction(()=>window.sessionEnabled===false);assert.equal(await page.locator('.session-connection').count(),0);report.immediateDisable=true;
  await page.setViewportSize({width:567,height:638});frame=await open();
  const bounds=await page.locator('.session-connection').boundingBox();assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=568&&bounds.y+bounds.height<=639);
  await page.screenshot({path:path.join(output,'narrow-idle.png')});await frame.locator('#finger').press('Escape');await page.getByRole('dialog',{name:'正在与普拉娜连接'}).waitFor({state:'hidden'});assert.equal(await active(),false);report.escapeInFrameCancels=true;
  // A native failure never reports a successful grant.
  await page.evaluate(()=>{window.rejectConsent=true;});frame=await open();rect=await frame.locator('#finger').boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();
  await frame.locator('#scene').evaluate(async()=>{const deadline=Date.now()+15000;while(!window.planaUnlock.state.audioPlaying){if(Date.now()>deadline)throw Error(JSON.stringify({phase:window.planaUnlock.state.phase,retry:!document.querySelector('#retryAudio').hidden,history:window.planaUnlock.state.history,ready:window.planaUnlock.state.audioReady}));await new Promise(r=>setTimeout(r,30));}});await page.mouse.up();
  await page.getByRole('dialog',{name:'正在与普拉娜连接'}).waitFor({state:'hidden',timeout:15000});
  assert.equal(await active(),false);assert.match(await page.locator('.toast').textContent(),/本次授权未开启/);report.nativeFailureStaysOff=true;
  // A blocked/missing audio file cannot grant via the animation timer. Retry
  // must load a fresh file and still wait for its real audio-ended callback.
  await page.evaluate(()=>{window.rejectConsent=false;});
  let blockVoice=true;
  await page.route('**/session-connection/voice.wav',route=>blockVoice?route.fulfill({status:503,body:'unavailable'}):route.continue());
  frame=await open();rect=await frame.locator('#finger').boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();
  await frame.locator('#retryAudio').waitFor({state:'visible'});await page.mouse.up();
  await page.waitForTimeout(7800);assert.equal(await active(),false);assert.equal(await page.locator('.session-connection').count(),1);
  blockVoice=false;await frame.locator('#retryAudio').click();
  await frame.locator('#scene').evaluate(async()=>{const deadline=Date.now()+15000;while(!window.planaUnlock.state.audioPlaying){if(Date.now()>deadline)throw Error(JSON.stringify({phase:window.planaUnlock.state.phase,retry:!document.querySelector('#retryAudio').hidden,history:window.planaUnlock.state.history,ready:window.planaUnlock.state.audioReady}));await new Promise(r=>setTimeout(r,30));}});
  assert.equal(await active(),false);
  await page.waitForFunction(()=>window.sessionEnabled===true,{timeout:15000});
  await page.getByRole('dialog',{name:'正在与普拉娜连接'}).waitFor({state:'hidden'});report.audioFailureAndRetry=true;
  report.narrowBounds=bounds;report.errors=errors;assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
