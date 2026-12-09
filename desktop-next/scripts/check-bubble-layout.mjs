import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createServer} from 'vite';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..'),out=path.resolve(root,'../output/bubble-layout');
fs.mkdirSync(out,{recursive:true});
// Compile the production placement code itself; no JavaScript copy of the algorithm.
const source=fs.readFileSync(path.join(root,'src-tauri/src/bubble.rs'),'utf8')
 .replace('use serde::{Deserialize, Serialize};','')
 .replace('#[derive(Clone, Copy, Deserialize)]','#[derive(Clone, Copy)]')
 .replace('#[derive(Serialize)]','');
const probe=path.join(out,'placement.exe');
fs.writeFileSync(path.join(out,'placement.rs'),source+`
fn main(){
 let a:Vec<f64>=std::env::args().skip(1).map(|s|s.parse().unwrap()).collect();
 let b=place(Rect{x:a[0],y:a[1],width:a[2],height:a[3]},Rect{x:0.,y:0.,width:1200.,height:720.},a[4],a[5],1.,a[6],0.);
 println!("{{\\"x\\":{},\\"y\\":{},\\"width\\":{},\\"height\\":{},\\"side\\":\\"{}\\"}}",b.x,b.y,b.width,b.height,b.side);
}`);
execFileSync('rustc',['--edition','2021',path.join(out,'placement.rs'),'-o',probe]);
const server=await createServer({root,server:{host:'127.0.0.1',port:0}});
await server.listen();await server.transformRequest('/src/main.tsx');await server.environments.client.depsOptimizer?.scanProcessing;
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report=[];
try{
 const page=await browser.newPage({viewport:{width:1200,height:720}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/shared/**',route=>{
  const name=new URL(route.request().url()).pathname.split('/').pop();
  return route.fulfill({body:fs.readFileSync(path.join(root,'public/shared',name)),contentType:name.endsWith('.js')?'application/javascript':'application/json'});
 });
 const settings=fs.readFileSync(path.join(root,'src/native.ts'),'utf8').match(/export const defaultSettings:Settings=(.*);/)[1];
 await page.route('**/src/main.tsx*',route=>route.fulfill({contentType:'application/javascript',body:`
 import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
 import {Character} from '/src/Character.tsx';import '/src/style.css';
 document.documentElement.dataset.surface='character';
 ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Character));`}));
 await page.route('**/src/native.ts*',route=>route.fulfill({contentType:'application/javascript',body:`
 export const native=false;export const defaultSettings=${settings};Object.assign(defaultSettings,{hoverDialog:false,idleEnabled:false,transitionsEnabled:false});
 const listeners={};window.fire=(name,data)=>listeners[name]?.forEach(f=>f(data));
 export const initialize=async()=>({settings:defaultSettings});
 export const on=async(name,fn)=>{(listeners[name]??=[]).push(fn);return()=>{};};
 export const emit=async(name)=>{if(name==='character-status-request')window.fire('character-chat-status',{ready:true,busy:false,status:'ready',error:''});};
 export const request=async route=>route==='/api/catalog'?fetch('/shared/catalog.json').then(r=>r.json()):({character:'plana',expression:'00',emotion:'neutral',mouthMode:'auto',mouth:0,zoom:1,x:0,y:0,subtitle:'',revision:0});
 export const characterViewport=async()=>({x:0,y:0,width:420,height:640});export const characterBubble=async()=>{};
 export const characterStandbyLayout=async()=>null;export const characterPointer=async()=>({x:-100,y:-100,down:false});
 export const characterChat=async()=>{};export const showPanel=async()=>{};export const quitApp=async()=>{};export const characterShortcut=async()=>defaultSettings;
 export const getCurrentWindow=()=>({startDragging:async()=>{},close:async()=>{}});`}));
 await page.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
 await page.addStyleTag({content:`body{background:linear-gradient(140deg,#bde3f5,#a7c6ec)}#root{position:absolute;left:50px;top:40px;width:420px;height:640px}.character-chat-status{display:none}#bubble-window{position:absolute;pointer-events:none}`});
 await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.headRect,{timeout:45000});
 for(const fontSize of [16,28])for(const spacing of [0,20])for(const side of ['right','left']){
  const origin={x:side==='right'?50:730,y:40};
  const head=await page.evaluate(({origin,fontSize})=>{
   Object.assign(document.getElementById('root').style,{left:origin.x+'px',top:origin.y+'px'});
   document.getElementById('bubble-window')?.remove();
   const win=document.createElement('div');win.id='bubble-window';win.style.width='280px';
   win.innerHTML='<div class="floating-bubble legacy-bubble"><span style="-webkit-line-clamp:3">老师，我会陪着您。这个气泡会跟随头部，在桌面两侧保持相同距离。</span></div>';
   document.body.append(win);win.firstChild.style.fontSize=fontSize+'px';
   const r=JSON.parse(document.querySelector('canvas').dataset.headRect);
   return {...r,x:r.x+origin.x,y:r.y+origin.y,heightOfBubble:Math.ceil(win.firstChild.getBoundingClientRect().height+24)};
  },{origin,fontSize});
  const placement=JSON.parse(execFileSync(probe,[head.x,head.y,head.width,head.height,280,head.heightOfBubble,spacing].map(String),{encoding:'utf8'}));
  assert.equal(placement.side,side);
  const distance=side==='right'?placement.x-head.x-head.width:head.x-placement.x-placement.width;
  assert(Math.abs(distance-(12+head.width*spacing/100))<.001);
  const arrow=await page.evaluate(({placement,head})=>{
   const win=document.getElementById('bubble-window');Object.assign(win.style,{left:placement.x+'px',top:placement.y+'px',height:placement.height+'px'});
   win.firstChild.classList.add('side-'+placement.side);
   const r=win.firstChild.getBoundingClientRect(),css=getComputedStyle(win.firstChild,'::after');
   return {center:r.y+parseFloat(css.top)+7,headCenter:head.y+head.height/2};
  },{placement,head});
  // Account for the card's 1px border and fractional CSS-pixel rounding.
  assert(Math.abs(arrow.center-arrow.headCenter)<=1.5,JSON.stringify(arrow));
  if(spacing===0)await page.screenshot({path:path.join(out,`${side}-${fontSize}px.png`)});
  report.push({fontSize,spacing,side,distance,head,placement,arrow});
 }
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 console.log(`Passed ${report.length} real-character layout cases, using production Rust placement and bubble CSS.`);
}finally{await browser.close();await server.close();}
