import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..');
const output=path.resolve(root,'../output/developer-animation-preview');
fs.mkdirSync(output,{recursive:true});
const server=await createServer({root,server:{host:'127.0.0.1',port:0}});
await server.listen();
// Warm the real entry before serving the fixture entry's optimized imports.
await server.transformRequest('/src/main.tsx');
await server.environments.client.depsOptimizer?.scanProcessing;
const browser=await chromium.launch({headless:true,executablePath:process.env.PLANA_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:420,height:640},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 await page.route('**/shared/**',route=>{const name=new URL(route.request().url()).pathname.split('/').pop();return route.fulfill({path:path.join(root,'public/shared',name),contentType:name.endsWith('.js')?'application/javascript':'application/json'});});
 await page.exposeFunction('fixtureResize',async active=>page.setViewportSize(active?{width:320,height:320}:{width:420,height:640}));
 const source=fs.readFileSync(path.join(root,'src/native.ts'),'utf8');
 const settings=source.match(/export const defaultSettings:Settings=(.*);/)[1];
 await page.route('**/src/main.tsx*',route=>route.fulfill({contentType:'application/javascript',body:`import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {DeveloperPanel} from '/src/DeveloperPanel.tsx';import '/src/style.css';document.documentElement.dataset.surface='panel';window.previewActions=[];ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(DeveloperPanel,{settings:{developerMode:true,developerOverrides:false,developerTemperature:.8,developerMaxTokens:4096,developerPrompt:''},update:async()=>{},notify:()=>{},previewAnimation:async action=>{window.previewActions.push(action);await new Promise(r=>setTimeout(r,200));}}));`}));
 await page.route('**/src/native.ts*',route=>route.fulfill({contentType:'application/javascript',body:`
 export const exportWorkflow=async()=>'';export const native=false;export const characterPointer=async()=>({x:0,y:0,down:false});
 export const defaultSettings=${settings};Object.assign(defaultSettings,{developerMode:true,zoom:1,x:.1,y:-.05});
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
 await page.getByRole('heading',{name:'动画预览',exact:true}).waitFor();
 for(const name of ['进入 Q 版待机','唤醒普通形态','完整往返预览']){
  await page.getByRole('button',{name,exact:true}).click();
  assert(await page.getByRole('button',{name:'正在播放…',exact:true}).isDisabled());
  await page.getByRole('button',{name:'完整往返预览',exact:true}).waitFor();
 }
 assert.deepEqual(await page.evaluate(()=>window.previewActions),['enter','wake','cycle']);
 await page.screenshot({path:path.join(output,'panel.png')});assert.deepEqual(errors,[]);console.log('Developer animation buttons passed');
}finally{await browser.close();await server.close();}
