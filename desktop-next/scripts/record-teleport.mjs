import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..');
const output=path.resolve(root,'../output/teleport-video-reference');
fs.mkdirSync(output,{recursive:true});
const server=await createServer({root,server:{host:'127.0.0.1',port:0}});
await server.listen();
// Warm the real entry before serving the fixture entry's optimized imports.
await server.transformRequest('/src/main.tsx');
await server.environments.client.depsOptimizer?.scanProcessing;
const browser=await chromium.launch({headless:true,executablePath:process.env.PLANA_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:800,height:720},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 await page.route('**/shared/**',route=>{const name=new URL(route.request().url()).pathname.split('/').pop();return route.fulfill({path:path.join(root,'public/shared',name),contentType:name.endsWith('.js')?'application/javascript':'application/json'});});
 await page.exposeFunction('fixtureResize',async active=>page.evaluate(active=>{Object.assign(document.querySelector('.character-surface').style,{width:(active?320:420)+'px',height:(active?320:640)+'px'});},active));
 const source=fs.readFileSync(path.join(root,'src/native.ts'),'utf8');
 const settings=source.match(/export const defaultSettings:Settings=(.*);/)[1];
 await page.route('**/src/main.tsx*',route=>route.fulfill({contentType:'application/javascript',body:`import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {Character} from '/src/Character.tsx';import '/src/style.css';document.documentElement.dataset.surface='character';ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Character));`}));
 await page.route('**/src/native.ts*',route=>route.fulfill({contentType:'application/javascript',body:`
 export const native=false;export const characterPointer=async()=>({x:0,y:0,down:false});
 export const defaultSettings=${settings};Object.assign(defaultSettings,{zoom:1,x:.1,y:-.05});
 const listeners={};window.events=[];window.fire=(name,value)=>listeners[name]?.forEach(f=>f(value));
 export const initialize=async()=>({settings:defaultSettings});
 export const on=async(name,fn)=>{(listeners[name]??=[]).push(fn);return()=>{};};
 export const emit=async(name,value)=>{window.events.push({name,value});if(name==='character-status-request')window.fire('character-chat-status',{ready:true,busy:false,status:'ready',error:''});};
 export const request=async route=>route==='/api/catalog'?fetch('/shared/catalog.json').then(r=>r.json()):({character:'plana',expression:'00',emotion:'neutral',mouthMode:'auto',mouth:0,zoom:1,x:0,y:0,subtitle:'',revision:0});
 export const characterStandbyLayout=async active=>{window.events.push({name:'dock',active,at:performance.now(),hidden:document.querySelector('.character-original').style.visibility==='hidden'});await window.fixtureResize(active);return active?{size:280,left:320-12-280*984/1024,top:320-280*936/1024,width:320,height:320}:null;};
 export const characterViewport=async()=>({x:0,y:0,width:innerWidth,height:innerHeight});export const characterBubble=async()=>{};
 export const getCurrentWindow=()=>({startDragging:async()=>{window.events.push({name:'drag'});},close:async()=>{}});
 export const characterChat=async()=>{};export const showPanel=async()=>{};export const quitApp=async()=>{};export const characterShortcut=async()=>defaultSettings;
 `}));
 await page.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.modelRect,{timeout:45000});

 await page.addStyleTag({content:`html[data-surface=character],html[data-surface=character] body{background:#202a3d!important}.character-surface{position:absolute;right:32px;bottom:32px;width:420px;height:640px}.character-composer,.character-rest-hint,.character-loading{display:none!important}`});
 await page.waitForTimeout(800);
 await page.evaluate(()=>{
  const output=document.createElement('canvas');output.width=800;output.height=720;
  const ctx=output.getContext('2d');window.recordingChunks=[];
  const stream=output.captureStream(60);window.recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp9',videoBitsPerSecond:8000000});
  window.recorder.ondataavailable=e=>{if(e.data.size)window.recordingChunks.push(e.data);};
  window.recorder.onstop=()=>{window.finishedRecording=true;stream.getTracks().forEach(t=>t.stop());};
  const frame=()=>{
   const bg=ctx.createLinearGradient(0,0,800,720);bg.addColorStop(0,'#172237');bg.addColorStop(1,'#35405a');ctx.fillStyle=bg;ctx.fillRect(0,0,800,720);
   ctx.fillStyle='#f8eaff';ctx.font='28px "Microsoft YaHei"';ctx.fillText('普拉娜 · 形态切换',38,57);
   ctx.fillStyle='#bcb8d4';ctx.font='16px "Microsoft YaHei"';ctx.fillText('普通形态 ⇄ Q 版待机',40,90);
   ctx.fillStyle='#bcb8d4';ctx.font='14px "Microsoft YaHei"';ctx.fillText(window.videoLabel||'普通形态',40,677);
   for(const c of document.querySelectorAll('.character-surface canvas')){const style=getComputedStyle(c);if(style.visibility==='hidden'||+style.opacity===0)continue;const r=c.getBoundingClientRect();ctx.globalAlpha=+style.opacity;ctx.drawImage(c,r.x,r.y,r.width,r.height);}
   ctx.globalAlpha=1;if(!window.finishedRecording)requestAnimationFrame(frame);
  };frame();window.recorder.start();
 });
 await page.waitForTimeout(1200);
 await page.evaluate(()=>{window.videoLabel='进入 Q 版待机';window.fire('character-standby',{active:true});});
 await page.waitForFunction(()=>!document.querySelector('.is-teleporting'));
 await page.waitForTimeout(1800);
 await page.evaluate(()=>{window.videoLabel='唤醒 · 恢复普通形态';window.fire('character-standby',{active:false});});
 await page.waitForFunction(()=>!document.querySelector('.is-teleporting'));
 await page.waitForTimeout(1800);
 await page.evaluate(()=>window.recorder.stop());await page.waitForFunction(()=>window.finishedRecording);
 const base64=await page.evaluate(async()=>{const blob=new Blob(window.recordingChunks,{type:'video/webm'});return await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob);});});
 fs.writeFileSync(path.join(output,'plana-teleport.webm'),Buffer.from(base64,'base64'));
 assert.deepEqual(errors,[]);console.log(path.join(output,'plana-teleport.webm'));
}finally{await browser.close();await server.close();}
