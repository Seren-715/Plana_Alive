import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..');
const output=path.resolve(root,'../output/gaze-standby-alpha29/browser');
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
 await page.route('**/shared/**',route=>{const name=new URL(route.request().url()).pathname.split('/').pop();const resource=path.join(root,'public/shared',name);const extra=name==='renderer.js'?';const originalUpdate=PresenterRenderer.prototype.update;PresenterRenderer.prototype.update=function(...args){window.fixtureRenderer=this;return originalUpdate.apply(this,args);};':'';return route.fulfill({body:fs.readFileSync(resource,'utf8')+extra,contentType:name.endsWith('.js')?'application/javascript':'application/json'});});
 await page.exposeFunction('fixtureResize',async active=>page.setViewportSize(active?{width:320,height:320}:{width:420,height:640}));
 const source=fs.readFileSync(path.join(root,'src/native.ts'),'utf8');
 const settings=source.match(/export const defaultSettings:Settings=(.*);/)[1];
 await page.route('**/src/main.tsx*',route=>route.fulfill({contentType:'application/javascript',body:`import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {Character} from '/src/Character.tsx';import '/src/style.css';document.documentElement.dataset.surface='character';ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Character));`}));
 await page.route('**/src/native.ts*',route=>route.fulfill({contentType:'application/javascript',body:`
 export const native=true;
 window.cursor={x:-100,y:-100,down:false};window.interactive=null;
 window.addEventListener('pointermove',e=>{window.cursor.x=e.clientX;window.cursor.y=e.clientY;},true);
 window.addEventListener('pointerdown',e=>{window.cursor={x:e.clientX,y:e.clientY,down:true};},true);
 window.addEventListener('pointerup',()=>{window.cursor.down=false;},true);
 export const characterPointer=async interactive=>{if(interactive!==undefined)window.interactive=interactive;return {...window.cursor};};
 export const defaultSettings=${settings};Object.assign(defaultSettings,{zoom:2.5,x:85,y:-45});
 const listeners={};window.events=[];window.fire=(name,value)=>listeners[name]?.forEach(f=>f(value));
 export const initialize=async()=>({settings:defaultSettings});
 export const on=async(name,fn)=>{(listeners[name]??=[]).push(fn);return()=>{};};
 export const emit=async(name,value)=>{window.events.push({name,value});if(name==='character-status-request')window.fire('character-chat-status',{ready:true,busy:false,status:'ready',error:''});};
 export const request=async route=>route==='/api/catalog'?fetch('/shared/catalog.json').then(r=>r.json()):({character:'plana',expression:'00',emotion:'neutral',mouthMode:'auto',mouth:0,zoom:1,x:0,y:0,subtitle:'',revision:0});
 export const characterStandbyLayout=async active=>{window.events.push({name:'dock',active});await window.fixtureResize(active);return active?{size:280,left:320-12-280*984/1024,top:320-280*936/1024,width:320,height:320}:null;};
 export const characterViewport=async()=>({x:0,y:0,width:innerWidth,height:innerHeight});export const characterBubble=async()=>{};
 export const getCurrentWindow=()=>({startDragging:async()=>{window.events.push({name:'drag'});},close:async()=>{}});
 export const characterChat=async()=>{};export const showPanel=async()=>{};export const quitApp=async()=>{};export const characterShortcut=async()=>defaultSettings;
 `}));
 await page.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.modelRect,{timeout:45000});
 const rest=async()=>{await page.evaluate(()=>window.fire('character-standby',{active:true}));await page.waitForSelector('.character-rest.active');await page.waitForTimeout(600);};
 await rest();
 const geometry=await page.locator('.character-rest').evaluate(c=>{const r=c.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,top:r.top,bottom:r.top+r.height*936/1024,right:r.left+r.width*984/1024,opacity:getComputedStyle(c).opacity,original:getComputedStyle(document.querySelector('.character-original')).opacity,view:[innerWidth,innerHeight]};});
 assert.equal(geometry.width,280);assert.equal(geometry.height,280);assert.equal(geometry.bottom,320);assert.equal(geometry.right,308);assert.equal(geometry.opacity,'1');assert.equal(geometry.original,'0');assert.deepEqual(geometry.view,[320,320]);
 assert.equal(await page.locator('.character-composer').count(),0);
 // Read the actual WebGL frame in the same animation frame: sleeves reach the
 // native window's lower edge, while transparent asset padding is below it.
 const pixels=await page.locator('.character-rest').evaluate(c=>new Promise(resolve=>requestAnimationFrame(()=>{const copy=document.createElement('canvas');copy.width=copy.height=280;const ctx=copy.getContext('2d');ctx.drawImage(c,0,0,280,280);const p=ctx.getImageData(0,0,280,280).data;let bottom=-1,count=0;for(let y=0;y<280;y++)for(let x=0;x<280;x++)if(p[(y*280+x)*4+3]>40){bottom=Math.max(bottom,y);count++;}resolve({bottom,count});})));
 assert(pixels.count>12000,JSON.stringify(pixels));assert(Math.abs(geometry.top+pixels.bottom-320)<=2,JSON.stringify(pixels));
 await page.screenshot({path:path.join(output,'rest.png')});
 const point={x:geometry.left+280*665/1024,y:geometry.top+280*640/1024};
 await page.mouse.move(5,310);await page.waitForFunction(()=>window.interactive===false);
 await page.mouse.move(point.x,point.y);await page.waitForFunction(()=>window.interactive===true);
 await page.mouse.click(point.x,point.y,{delay:25});
 assert.match(await page.locator('.character-rest-hint').textContent(),/1\/5/);
 await page.waitForTimeout(1600);
 assert.doesNotMatch(await page.locator('.character-rest-hint').textContent(),/[1-4]\/5/);
 for(let i=0;i<4;i++)await page.mouse.click(point.x,point.y,{delay:25});
 assert.equal(await page.locator('.character-rest.active').count(),1);
 await page.mouse.click(point.x,point.y,{delay:25});await page.waitForTimeout(650);
 assert.equal(await page.locator('.character-rest.active').count(),0);assert.deepEqual(page.viewportSize(),{width:420,height:640});
 assert(await page.evaluate(()=>window.events.some(e=>e.name==='dock'&&!e.active)&&window.events.some(e=>e.name==='character-wake')));
 await rest();
 for(let i=0;i<5;i++)await page.mouse.click(5,5);
 assert.equal(await page.locator('.character-rest.active').count(),1);
 await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+25,point.y+20);await page.mouse.up();
 assert(await page.evaluate(()=>window.events.some(e=>e.name==='drag')));
 for(let i=0;i<2;i++)await page.mouse.click(point.x,point.y,{delay:25});
 await page.waitForTimeout(1600);
 for(let i=0;i<3;i++)await page.mouse.click(point.x,point.y,{delay:25});
 assert.equal(await page.locator('.character-rest.active').count(),1);
 for(let i=0;i<2;i++)await page.mouse.click(point.x,point.y,{delay:25});await page.waitForTimeout(650);
 assert.equal(await page.locator('.character-rest.active').count(),0);
 // A quick wake/standby sequence must settle in the most recent state.
 await page.evaluate(()=>{window.fire('character-standby',{active:true});window.fire('character-standby',{active:false});});
 await page.waitForTimeout(650);assert.equal(await page.locator('.character-rest.active').count(),0);assert.deepEqual(page.viewportSize(),{width:420,height:640});
 await page.evaluate(async()=>{const {defaultSettings}=await import('/src/native.ts');window.fixtureSettings={...defaultSettings,zoom:1,x:0,y:0,headpat:false,hoverDialog:false};window.fire('settings-changed',window.fixtureSettings);});
 await page.waitForTimeout(500);
 const hitPoints=await page.locator('.character-original').evaluate(c=>new Promise(resolve=>requestAnimationFrame(()=>{
   const copy=document.createElement('canvas');copy.width=c.clientWidth;copy.height=c.clientHeight;
   const ctx=copy.getContext('2d');ctx.drawImage(c,0,0,copy.width,copy.height);const pixels=ctx.getImageData(0,0,copy.width,copy.height).data;
   const r=JSON.parse(c.dataset.modelRect);let solid,blank;
   for(let y=Math.max(30,Math.ceil(r.y));y<Math.min(copy.height-70,r.y+r.height);y+=5)for(let x=Math.max(15,Math.ceil(r.x));x<Math.min(copy.width-15,r.x+r.width);x+=5){
     const alpha=pixels[(y*copy.width+x)*4+3];if(alpha>200&&y>copy.height/2&&!solid)solid={x,y};
     let clear=true;for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++)if(pixels[((y+dy)*copy.width+x+dx)*4+3]>0)clear=false;
     if(clear&&!blank)blank={x,y};
   }resolve({solid,blank});
 })));
 assert(hitPoints.solid&&hitPoints.blank,JSON.stringify(hitPoints));
 await page.mouse.move(hitPoints.blank.x,hitPoints.blank.y);await page.waitForFunction(()=>window.interactive===false);
 await page.mouse.move(hitPoints.solid.x,hitPoints.solid.y);await page.waitForFunction(()=>window.interactive===true);
 const beforeDrag=await page.evaluate(()=>window.events.filter(e=>e.name==='drag').length);
 await page.mouse.down();await page.mouse.move(5,5);await page.waitForTimeout(80);
 assert.equal(await page.evaluate(()=>window.interactive),true);
 await page.mouse.up();await page.waitForFunction(()=>window.interactive===false);
 assert((await page.evaluate(()=>window.events.filter(e=>e.name==='drag').length))>beforeDrag);
 await page.mouse.move(hitPoints.solid.x,hitPoints.solid.y);await page.waitForFunction(()=>window.interactive===true);
 await page.evaluate(()=>window.fire('settings-changed',{...window.fixtureSettings,clickThrough:true}));
 await page.waitForFunction(()=>window.interactive===false);
 await page.evaluate(()=>window.fire('settings-changed',window.fixtureSettings));
 await page.waitForFunction(()=>window.interactive===true);

 // These coordinates arrive through native polling only: there are no DOM
 // pointermove events, including while the cursor is outside the window.
 await page.evaluate(()=>{
   const r=window.fixtureRenderer;r.nextBlink=Infinity;
   window.lookClips=[];const set=r.active.animation.setAnimation;
   r.active.animation.setAnimation=function(track,name,...args){if(name.startsWith('Look'))window.lookClips.push(name);return set.call(this,track,name,...args);};
 });
 const gaze=[];
 for(const clickThrough of [false,true]){
   await page.evaluate(value=>window.fire('settings-changed',{...window.fixtureSettings,clickThrough:value}),clickThrough);
   const positions=[];
   for(const side of [-1,1]){
     await page.evaluate(side=>{window.cursor={x:side<0?-700:1100,y:200,down:false};window.dispatchEvent(new Event('blur'));document.documentElement.dispatchEvent(new Event('pointerleave'));},side);
     await page.waitForFunction(side=>Number(document.querySelector('.character-original').dataset.gazeX)*side>.99,side);
     await page.waitForTimeout(250);
     const result=await page.evaluate(()=>({gazeX:Number(document.querySelector('.character-original').dataset.gazeX),looking:window.fixtureRenderer.active.looking,pupils:['L','R'].map(side=>window.fixtureRenderer.active.skeleton.findBone(side+'_Eye_01_pupil').worldX)}));
     assert.equal(result.looking,true);positions.push(result);
     if(!clickThrough)await page.screenshot({path:path.join(output,side<0?'gaze-left.png':'gaze-right.png')});
   }
   for(let eye=0;eye<2;eye++)assert(positions[1].pupils[eye]>positions[0].pupils[eye]+1,JSON.stringify(positions));
   gaze.push({clickThrough,positions});
 }
 assert.equal(await page.evaluate(()=>window.lookClips.filter(name=>name.startsWith('LookEnd')).length),0,'crossing transparent gaps must not start eyelid return animations');
 assert.deepEqual(errors,[]);
 const report={geometry,pixels,fiveTapsWake:true,idleClearsVisibleCount:true,transparentPixelsPassThrough:true,characterPixelsInteractive:true,blankClicksIgnored:true,dragResetsTaps:true,restoredViewport:true,rapidTransition:true,normalModelHitPoints:hitPoints,normalModelDrag:true,transparentGapPassThrough:true,dragCapturePreserved:true,explicitClickThrough:true,nativeGaze:gaze,noLookEndOnCursorLeave:true,errors};
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
}finally{await browser.close();await server.close();}
