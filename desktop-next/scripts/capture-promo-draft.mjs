import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..');
const out=path.resolve(root,'../output/promo-draft-v1');fs.mkdirSync(out,{recursive:true});
const server=await createServer({root,server:{host:'127.0.0.1',port:0}});await server.listen();
await server.transformRequest('/src/main.tsx');await server.environments.client.depsOptimizer?.scanProcessing;
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const url=server.resolvedUrls.local[0],errors=[];
const defaults=fs.readFileSync(path.join(root,'src/native.ts'),'utf8').match(/export const defaultSettings:Settings=(.*);/)[1];
async function entry(page,body){await page.route('**/src/main.tsx*',r=>r.fulfill({contentType:'application/javascript',body}));}
const imports=`import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';`;
try{
 if(!fs.existsSync(path.join(out,'normal.webm'))){
 const char=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});char.on('pageerror',e=>errors.push(e.message));
 await char.route('**/shared/**',r=>{const name=new URL(r.request().url()).pathname.split('/').pop();return r.fulfill({path:path.join(root,'public/shared',name),contentType:name.endsWith('.js')?'application/javascript':'application/json'});});
 await entry(char,`${imports}import {Character} from '/src/Character.tsx';import '/src/style.css';document.documentElement.dataset.surface='character';ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Character));`);
 await char.route('**/src/native.ts*',r=>r.fulfill({contentType:'application/javascript',body:`
 export const native=false,defaultSettings=${defaults};Object.assign(defaultSettings,{width:680,height:980,zoom:1,hoverDialog:false,windowLocked:true,touchVoice:false});
 const listeners={};window.fire=(n,v)=>listeners[n]?.forEach(f=>f(v));
 export const initialize=async()=>({settings:defaultSettings});export const on=async(n,f)=>{(listeners[n]??=[]).push(f);return()=>{}};
 export const emit=async()=>{};export const characterPointer=async()=>({x:0,y:0,down:false});
 export const request=async r=>r==='/api/catalog'?fetch('/shared/catalog.json').then(r=>r.json()):({character:'plana',expression:'00',emotion:'neutral',mouthMode:'auto',mouth:0,zoom:1,x:0,y:0,subtitle:'',revision:0});
 export const characterStandbyLayout=async active=>{const el=document.querySelector('.character-surface');Object.assign(el.style,{width:(active?640:680)+'px',height:(active?640:980)+'px'});return active?{size:580,left:640-18-580*984/1024,top:640-580*936/1024,width:640,height:640}:null;};
 export const characterViewport=async()=>({x:0,y:0,width:innerWidth,height:innerHeight});export const characterBubble=async()=>{};
 export const getCurrentWindow=()=>({startDragging:async()=>{},close:async()=>{}});export const characterChat=async()=>{};export const showPanel=async()=>{};export const quitApp=async()=>{};export const characterShortcut=async()=>defaultSettings;
 `}));
 await char.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await char.waitForFunction(()=>document.querySelector('canvas')?.dataset.modelRect,{timeout:60000});
 await char.addStyleTag({content:`html[data-surface=character],html[data-surface=character] body{background:transparent!important}.character-surface{position:absolute;right:230px;bottom:45px;width:680px;height:980px}.character-composer,.character-rest-hint,.character-loading{display:none!important}`});
 async function start(){await char.evaluate(()=>{const c=document.createElement('canvas');c.width=1920;c.height=1080;const ctx=c.getContext('2d');window.chunks=[];window.done=false;const s=c.captureStream(60);window.rec=new MediaRecorder(s,{mimeType:'video/webm;codecs=vp9',videoBitsPerSecond:15000000});window.rec.ondataavailable=e=>{if(e.data.size)window.chunks.push(e.data)};window.rec.onstop=()=>{window.done=true;s.getTracks().forEach(t=>t.stop())};const draw=()=>{ctx.fillStyle='#151320';ctx.fillRect(0,0,1920,1080);const grad=ctx.createRadialGradient(1350,500,50,1350,500,950);grad.addColorStop(0,'#343047');grad.addColorStop(1,'#151320');ctx.fillStyle=grad;ctx.fillRect(0,0,1920,1080);for(const el of document.querySelectorAll('.character-surface canvas')){const st=getComputedStyle(el);if(st.visibility==='hidden'||+st.opacity===0)continue;const r=el.getBoundingClientRect();ctx.globalAlpha=+st.opacity;ctx.drawImage(el,r.x,r.y,r.width,r.height)}ctx.globalAlpha=1;if(!window.done)requestAnimationFrame(draw)};draw();window.rec.start();});}
 async function stop(name){await char.evaluate(()=>window.rec.stop());await char.waitForFunction(()=>window.done);const data=await char.evaluate(async()=>{const b=new Blob(window.chunks);return Array.from(new Uint8Array(await b.arrayBuffer()))});fs.writeFileSync(path.join(out,name+'.webm'),Buffer.from(data));console.log('captured '+name);}
 await char.evaluate(()=>window.fire('character-standby',{active:true}));await char.waitForTimeout(3400);
 await start();await char.waitForTimeout(1300);
 const restPoint=await char.locator('.character-rest').evaluate(c=>{const r=c.getBoundingClientRect();return {x:r.x+r.width*.65,y:r.y+r.height*.63}});
 for(let i=0;i<5;i++){await char.mouse.click(restPoint.x,restPoint.y,{delay:30});await char.waitForTimeout(105)}
 await char.waitForTimeout(3700);await stop('wake');
 await start();await char.waitForTimeout(900);await char.evaluate(()=>window.fire('character-standby',{active:true}));await char.waitForTimeout(5100);await stop('sleep');
 await char.evaluate(()=>window.fire('character-standby',{active:false}));await char.waitForTimeout(3300);
 await start();const head=await char.locator('.character-original').evaluate(c=>JSON.parse(c.dataset.headRect));
 await char.mouse.move(head.x+head.width*.5,head.y+head.height*.5);await char.mouse.down();await char.waitForTimeout(2200);await char.mouse.move(head.x+head.width*.65,head.y+head.height*.5,{steps:30});await char.mouse.up();await char.waitForTimeout(2600);await stop('touch');
 await start();await char.waitForTimeout(6100);await stop('normal');await char.close();
 }
 // The startup is the actual component in its explicitly named preview state.
 const startup=await browser.newPage({viewport:{width:1440,height:900},recordVideo:{dir:out,size:{width:1440,height:900}}});
 await entry(startup,`${imports}import {StartupSequence} from '/src/StartupSequence.tsx';import '/src/style.css';document.documentElement.dataset.theme='dark';const r=ReactDOM.createRoot(document.getElementById('root'));r.render(React.createElement(StartupSequence,{outcome:'preview',detail:'PLANA ALIVE / STARTUP PREVIEW',motion:true,onDone:()=>{}}));`);
 await startup.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await startup.waitForTimeout(5700);const startVideo=startup.video();await startup.close();await startVideo.saveAs(path.join(out,'startup.webm'));console.log('captured startup');
 // No native bridge or simulated AI responses: these are genuine browser previews.
 const ui=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1,recordVideo:{dir:out,size:{width:1440,height:1000}}});
 await ui.addInitScript(()=>localStorage.setItem('plana-panel-theme',JSON.stringify({h:324,s:70,v:78,alpha:1,scale:1,glass:true,mode:'light',startupAnimation:false})));
 await ui.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await ui.waitForTimeout(1000);
 await ui.getByRole('button',{name:'桌面与角色',exact:true}).click();await ui.waitForTimeout(700);await ui.screenshot({path:path.join(out,'character-ui.png')});
 await ui.waitForTimeout(2400);await ui.getByRole('button',{name:'与普拉娜对话',exact:true}).click();await ui.waitForTimeout(700);
 await ui.getByRole('textbox',{name:'给普拉娜的消息'}).pressSequentially('普拉娜，陪我学习一会儿吧。',{delay:95});await ui.waitForTimeout(1400);await ui.screenshot({path:path.join(out,'chat-ui.png')});
 await ui.getByRole('button',{name:'语音与字幕',exact:true}).click();await ui.waitForTimeout(700);await ui.screenshot({path:path.join(out,'voice-ui.png')});await ui.waitForTimeout(2500);
 await ui.getByRole('button',{name:'感知与主动陪伴',exact:true}).click();await ui.waitForTimeout(700);await ui.screenshot({path:path.join(out,'agent-ui.png')});await ui.waitForTimeout(2500);
 await ui.getByRole('button',{name:'外观与感受',exact:true}).click();await ui.waitForTimeout(700);await ui.screenshot({path:path.join(out,'appearance-ui.png')});
 const uiVideo=ui.video();await ui.close();await uiVideo.saveAs(path.join(out,'ui-navigation.webm'));
 fs.writeFileSync(path.join(out,'capture-report.json'),JSON.stringify({source:'Actual Character and StartupSequence components; local rendering preview. UI captured without native bridge. No AI or authorization success simulated.',errors},null,2));console.log('capture complete');
}finally{await browser.close();await server.close();}

