import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..'),output=path.resolve(root,'../output/drag-effect');
fs.mkdirSync(output,{recursive:true});
const fixture=`import React from 'react';import {createRoot} from 'react-dom/client';import {DragEffect} from '${root.replaceAll('\\','/')}/src/DragEffect.tsx';import {ClickEffect} from '${root.replaceAll('\\','/')}/src/ClickEffect.tsx';import {PointerEffectsSettings} from '${root.replaceAll('\\','/')}/src/PointerEffectsSettings.tsx';
window.root=createRoot(document.getElementById('root'));window.presses=0;
window.root.render(React.createElement(React.Fragment,null,React.createElement('button',{id:'button',onPointerDown:e=>e.stopPropagation(),onClick:()=>window.presses++},'操作'),React.createElement('input',{id:'slider',type:'range',style:{width:500}}),React.createElement('div',{style:{position:'absolute',top:10,right:10,width:250}},React.createElement(PointerEffectsSettings)),React.createElement(DragEffect),React.createElement(ClickEffect)));`;
const result=await build({root,configFile:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture',resolveId:id=>id.endsWith('fixture')?'\0fixture':undefined,load:id=>id==='\0fixture'?fixture:undefined}],build:{write:false,lib:{entry:'fixture',name:'Fixture',formats:['iife']}}});
const bundle=(Array.isArray(result)?result[0]:result).output.find(item=>item.type==='chunk').code;
const browser=await chromium.launch({headless:true,executablePath:process.env.PLANA_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:800,height:600},deviceScaleFactor:1.5});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://drag.test/**',route=>{
  const name=new URL(route.request().url()).pathname;
  if(name==='/')return route.fulfill({contentType:'text/html',body:`<html data-theme="dark"><head><meta charset="utf-8"><style>${fs.readFileSync(path.join(root,'src/click-effect.css'),'utf8')}</style></head><body style="background:#172536"><div id="root"></div><script src="/fixture.js"></script></body></html>`});
  if(name==='/fixture.js')return route.fulfill({contentType:'application/javascript',body:bundle});
  return route.fulfill({path:path.join(root,'public',name),contentType:name.endsWith('.js')?'application/javascript':name.endsWith('.json')?'application/json':'image/png'});
 });
 for(const [folder,klass,variable] of [['drag-effect','BlueArchiveDragEffect','trail'],['click-effect','BlueArchiveClickEffect','clickEffect']]){
  const source=fs.readFileSync(path.join(root,'assets',folder,folder+'.js'),'utf8');
  await page.route(`**/assets/${folder}/${folder}.js*`,route=>route.fulfill({contentType:'application/javascript',body:source+`\nconst create=${klass}.create;${klass}.create=async function(...args){return window.${variable}=await create.apply(this,args);};`}));
 }
 await page.goto('http://drag.test/');await page.waitForFunction(()=>window.trail&&window.clickEffect);
 assert.equal(await page.evaluate(()=>window.trail.theme),'plana');
 await page.locator('#button').click();assert.equal(await page.evaluate(()=>window.presses),1);
 assert.equal(await page.evaluate(()=>window.clickEffect.instances.at(-1).radius),48);
 await page.evaluate(()=>{for(const x of [200,250])window.dispatchEvent(new PointerEvent("pointermove",{pointerId:99,pointerType:"mouse",clientX:x,clientY:250}));});assert.equal(await page.evaluate(()=>window.trail.active.size),1);
 assert(await page.evaluate(()=>window.trail.strokes.at(-1).travel>0));
 const sequence=await page.evaluate(()=>window.trail.sequence);
 await page.waitForTimeout(400);await page.evaluate(()=>window.dispatchEvent(new PointerEvent("pointermove",{pointerId:99,pointerType:"mouse",clientX:400,clientY:300})));
 assert.equal(await page.evaluate(()=>window.trail.sequence),sequence+1);
 await page.evaluate(()=>window.trail.clear());
 for(const theme of ['dark','light']){
  await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.body.style.background=theme==='light'?'#f2edf5':'#172536';},theme);
  await page.waitForFunction(theme=>window.trail.theme===(theme==='light'?'original':'plana'),theme);
  // Deterministic path captured before the 300 ms trail expires in software rendering.
  await page.evaluate(()=>{const t=performance.now()-210;window.trail.begin(100,400,1,t);for(let i=1;i<=70;i++)window.trail.move(100+i*8,400-Math.sin(i/15)*110,1,t+i*3);window.trail.pause();window.trail.render(window.trail.pausedAt);});
  assert(await page.evaluate(()=>{const image=window.trail.ctx.getImageData(0,0,window.trail.canvas.width,window.trail.canvas.height).data;for(let i=3;i<image.length;i+=4)if(image[i]>20)return true;return false;}),'Trail must visibly render');
  await page.screenshot({path:path.join(output,theme+'.png')});
  await page.evaluate(()=>{window.trail.clear();window.trail.resume();});
 }
 await page.mouse.move(100,250);await page.mouse.down();
 await page.mouse.move(180,280,{steps:4});
 assert.equal(await page.evaluate(()=>window.trail.active.size),1);
 await page.mouse.up();assert.equal(await page.evaluate(()=>window.trail.active.size),0);
 await page.waitForTimeout(600);assert.equal(await page.evaluate(()=>window.trail.frame),0);
 await page.mouse.move(120,300);await page.mouse.down();await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
 assert.equal(await page.evaluate(()=>window.trail.active.size),0);await page.mouse.up();
 await page.locator('#slider').focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');
 assert.equal(await page.locator('#slider').inputValue(),'1');
 await page.evaluate(()=>{const frame=document.createElement('iframe');frame.id='embedded';frame.style.cssText='position:absolute;left:30px;top:100px;width:300px;height:160px';frame.srcdoc='<button id="inside" onclick="this.textContent=\'clicked\'">inside</button>';document.body.append(frame);});
 await page.frameLocator('#embedded').locator('#inside').click();
 assert.equal(await page.frameLocator('#embedded').locator('#inside').innerText(),'clicked');
 await page.mouse.move(70,200);await page.mouse.down();await page.mouse.move(120,210);
 assert.equal(await page.evaluate(()=>window.trail.active.size),1);
 await page.mouse.up();assert.equal(await page.evaluate(()=>window.trail.active.size),0);
 await page.evaluate(()=>document.getElementById('embedded').remove());
 await page.getByLabel('点击光环', {exact:true}).uncheck();
 await page.mouse.click(300,250);assert.equal(await page.evaluate(()=>window.clickEffect.gl.isTexture(window.clickEffect.texture)),false);
 await page.getByLabel('鼠标移动拖痕',{exact:true}).uncheck();
 await page.mouse.move(200,250);assert.equal(await page.evaluate(()=>window.trail.gl.isTexture(window.trail.texture)),false);
 await page.reload();await page.waitForSelector('#button');
 assert.equal(await page.getByLabel('点击光环',{exact:true}).isChecked(),false);
 assert.equal(await page.getByLabel('鼠标移动拖痕',{exact:true}).isChecked(),false);
 await page.getByRole('button',{name:'恢复特效默认设置'}).click();await page.waitForFunction(()=>window.trail&&!window.trail.disposed);
 await page.getByLabel('点击光环大小').fill('30');
 await page.mouse.click(300,250);assert.equal(await page.evaluate(()=>window.clickEffect.instances.at(-1).radius),30);
 await page.getByLabel('拖痕粗细').fill('4');await page.getByLabel('拖痕停留').fill('500');
 assert.deepEqual(await page.evaluate(()=>[window.trail.width,window.trail.lifetime]),[4,500]);
 await page.setViewportSize({width:600,height:400});await page.waitForFunction(()=>window.trail.w===600);
 await page.evaluate(()=>window.root.unmount());assert.equal(await page.locator('.global-click-effect').count(),0);
 assert.equal(await page.evaluate(()=>window.trail.gl.isTexture(window.trail.texture)),false);
 assert.deepEqual(errors,[]);console.log('Pointer effects passed: hover trail, idle separation, both palettes, radius, toggles, persistence, controls, click coexistence, embedded page, release/blur, resize and teardown.');
}finally{await browser.close();}
