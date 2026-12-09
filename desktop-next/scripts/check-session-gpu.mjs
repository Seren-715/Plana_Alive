import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'../..'),output=path.join(root,'output/session-gpu');fs.mkdirSync(output,{recursive:true});
const roots={before:path.join(root,'output/session-gpu-baseline'),after:path.join(root,'desktop-next/public/session-connection')};
const server=http.createServer((req,res)=>{
  const parts=new URL(req.url,'http://local').pathname.split('/').filter(Boolean),base=roots[parts.shift()];
  if(!base){res.writeHead(404).end();return;}
  const file=path.resolve(base,parts.join('/')||'index.html');
  if(!file.startsWith(base+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.webp':'image/webp','.png':'image/png','.wav':'audio/wav'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--autoplay-policy=no-user-gesture-required','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={};
try{
 for(const variant of ['before','after']){
  const page=await browser.newPage({viewport:{width:920,height:526},deviceScaleFactor:2});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.stats={draws:0,vertices:0,shadows:0};
    for(const name of ['drawArrays','drawElements']){const original=WebGLRenderingContext.prototype[name];WebGLRenderingContext.prototype[name]=function(...args){window.stats.draws++;window.stats.vertices+=args[name==='drawArrays'?2:1];return original.apply(this,args);};}
    const blur=Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype,'shadowBlur');
    Object.defineProperty(CanvasRenderingContext2D.prototype,'shadowBlur',{...blur,set(value){if(value>0)window.stats.shadows++;return blur.set.call(this,value);}});
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/${variant}/index.html?clean`);
  await page.waitForFunction(()=>window.planaUnlock?.ready).catch(async error=>{console.error(variant,errors,await page.locator('body').innerText());throw error;});await page.waitForTimeout(600);
  const stats=()=>page.evaluate(()=>({...window.stats,width:scene.width,height:scene.height,fxWidth:fx.width,fxHeight:fx.height}));
  const start=await stats();await page.waitForTimeout(2000);const end=await stats();
  report[variant]={idle:{...end,draws:end.draws-start.draws,vertices:end.vertices-start.vertices,shadows:end.shadows-start.shadows}};
  await page.evaluate(()=>Object.assign(window.planaUnlock.state,{animate:false,autoBlink:false,motionTime:0,blinkElapsed:99,gazeEnabled:false,gazeX:0,gazeY:0,gazeTargetX:0,gazeTargetY:0}));
  await page.waitForTimeout(100);await page.screenshot({path:path.join(output,variant+'-idle.png')});
  const finger=await page.locator('#finger').boundingBox();await page.mouse.move(finger.x+finger.width/2,finger.y+finger.height/2);await page.mouse.down();
  await page.waitForTimeout(1600);await page.screenshot({path:path.join(output,variant+'-scan.png')});
  const scanStart=await stats();await page.waitForTimeout(500);const scanEnd=await stats();
  report[variant].scan={draws:scanEnd.draws-scanStart.draws,shadows:scanEnd.shadows-scanStart.shadows};
  await page.mouse.up();await page.waitForTimeout(100);
  if(variant==='after'){
    assert(end.width<=1280);assert(end.fxWidth*end.fxHeight<end.width*end.height/8);
    assert(report[variant].idle.draws<=64);assert.equal(report[variant].scan.shadows,0);
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setPageVisibilityOverride',{visibilityState:'hidden'}).catch(()=>{});
    // Synthetic visibility allows a deterministic lifecycle test on headless Edge.
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
    const paused=await stats();await page.waitForTimeout(250);assert.equal((await stats()).draws,paused.draws);
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
    await page.waitForTimeout(120);assert((await stats()).draws>paused.draws);
    report.hiddenSuspends=true;
  }
  report[variant].errors=errors;assert.deepEqual(errors,[]);await page.close();
 }
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
