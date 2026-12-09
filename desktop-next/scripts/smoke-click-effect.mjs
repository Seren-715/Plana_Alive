import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..');
const output=path.resolve(root,'../output/click-effect');
fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.PLANA_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1080,height:840},deviceScaleFactor:1.5});
 page.setDefaultTimeout(20000);
 const errors=[];page.on('pageerror',error=>{errors.push(error.message);console.log(error.message);});page.on('console',message=>{if(message.type()==='warning'||message.type()==='error')console.log(message.text());});
 const module=fs.readFileSync(path.join(root,'assets/click-effect/click-effect.js'),'utf8');
 const fixture=`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {ClickEffect} from '${path.join(root,'src/ClickEffect.tsx').replaceAll('\\','/')}';
 import {createPortal} from 'react-dom';
 window.fixtureRoot=createRoot(document.getElementById('root'));window.count=0;
 document.body.style.cssText='margin:0;background:#172536;color:white';
 window.fixtureRoot.render(React.createElement(React.Fragment,null,
 React.createElement('button',{id:'action',style:{position:'absolute',left:350,top:300},onPointerDown:e=>e.stopPropagation(),onClick:()=>window.count++},'操作'),
 React.createElement('input',{id:'input',style:{position:'absolute',left:40,top:100}}),
 createPortal(React.createElement('button',{id:'portal',style:{position:'fixed',left:500,top:350,zIndex:500},onPointerDown:e=>e.stopPropagation(),onClick:()=>window.count++},'弹窗操作'),document.body),
 React.createElement(ClickEffect)));`;
 const result=await build({root,configFile:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture',resolveId:id=>id.endsWith('fixture')?'\0fixture':undefined,load:id=>id==='\0fixture'?fixture:undefined}],build:{write:false,lib:{entry:'fixture',name:'Fixture',formats:['iife']}}});
 const bundle=(Array.isArray(result)?result[0]:result).output.find(item=>item.type==='chunk').code;
 await page.route('http://click.test/**',async route=>{
  const pathname=new URL(route.request().url()).pathname;
  if(pathname==='/fixture.js')return route.fulfill({contentType:'application/javascript',body:bundle});
  if(pathname==='/')return route.fulfill({contentType:'text/html',body:`<html><head><meta charset="utf-8"><style>${fs.readFileSync(path.join(root,'src/click-effect.css'),'utf8')}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`});
  const file=path.join(root,'public',pathname);
  return route.fulfill({path:file,contentType:pathname.endsWith('.js')?'application/javascript':pathname.endsWith('.json')?'application/json':'image/png'});
 });
 // More specific route wins over the static asset handler.
 await page.route('**/assets/click-effect/click-effect.js*',route=>route.fulfill({contentType:'application/javascript',body:module+`\nconst create=BlueArchiveClickEffect.create;BlueArchiveClickEffect.create=async function(...args){return window.clickEffect=await create.apply(this,args);};`}));
 await page.goto('http://click.test/');await page.waitForFunction(()=>window.clickEffect);
 await page.locator('#action').click();assert.equal(await page.evaluate(()=>window.count),1);
 assert.equal(await page.evaluate(()=>window.clickEffect.instances.length),1);
 assert.equal(await page.evaluate(()=>window.clickEffect.palette.disk),'#c5b5e7');
 await page.locator('#portal').click();assert.equal(await page.evaluate(()=>window.count),2);
 assert.equal(await page.evaluate(()=>window.clickEffect.sequence),2);
 await page.evaluate(()=>window.clickEffect.seek(.18,{x:530,y:365}));
 await page.screenshot({path:path.join(output,'modal-click.png')});
 await page.evaluate(()=>window.clickEffect.clear());
 await page.locator('#input').fill('输入不会被特效拦截');
 assert.equal(await page.locator('#input').inputValue(),'输入不会被特效拦截');
 const before=await page.evaluate(()=>window.clickEffect.sequence);
 await page.mouse.click(200,200,{button:'right'});
 assert.equal(await page.evaluate(()=>window.clickEffect.sequence),before);
 await page.evaluate(()=>{for(let n=0;n<30;n++)window.dispatchEvent(new PointerEvent('pointerdown',{button:0,clientX:320,clientY:240}));});
 assert.equal(await page.evaluate(()=>window.clickEffect.instances.length),12);
 await page.setViewportSize({width:720,height:600});
 await page.waitForFunction(()=>window.clickEffect.width===720);
 assert.equal(await page.evaluate(()=>window.clickEffect.canvas.width),1080);
 await page.waitForTimeout(850);
 assert.deepEqual(await page.evaluate(()=>[window.clickEffect.instances.length,window.clickEffect.frame]),[0,0]);
 assert.equal(await page.evaluate(()=>document.elementFromPoint(510,355).id),'portal');
 assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.global-click-effect')).pointerEvents),'none');
 await page.evaluate(()=>window.fixtureRoot.unmount());
 assert.equal(await page.locator('.global-click-effect').count(),0);
 assert.equal(await page.evaluate(()=>window.clickEffect.gl.isTexture(window.clickEffect.texture)),false);
 assert.deepEqual(errors,[]);
 console.log('Click effect passed: stopped propagation, portal, input, right button, burst cap, DPI/resize, idle cleanup and unmount.');
}finally{await browser.close();}

