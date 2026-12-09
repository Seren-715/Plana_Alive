import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLANA_PLAYWRIGHT||'C:/Users/Kjscm/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=path.resolve(import.meta.dirname,'..'),out=path.resolve(root,'../output/session-layout');fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://local');
 if(url.pathname==='/'){
  res.setHeader('Content-Type','text/html');res.end(`<style>body{margin:0}iframe{display:block;width:100vw;aspect-ratio:1892/1080;border:0}</style><iframe src="/session-connection/index.html?session=layout-test"></iframe>`);return;
 }
 const file=path.resolve(root,'public','.'+url.pathname);
 if(!file.startsWith(path.join(root,'public')+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
 res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webp':'image/webp','.wav':'audio/wav'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report=[];
try{
 for(const dpr of [1,1.25,2]){
  const page=await browser.newPage({viewport:{width:918,height:600},deviceScaleFactor:dpr});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const frame=page.frames().find(f=>f.url().includes('session=layout-test'));await frame.waitForFunction(()=>window.planaUnlock?.ready);
  for(const width of [918,543,320,1100,918]){
   await page.setViewportSize({width,height:Math.ceil(width*1080/1892)+30});await page.waitForTimeout(200);
   const size=await frame.evaluate(()=>{
    const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    return {viewport:{width:innerWidth,height:innerHeight},scene:rect('scene'),stage:rect('stage'),finger:rect('finger'),buffer:{width:scene.width,height:scene.height}};
   });
   report.push({dpr,width,...size});
   assert(Math.abs(size.scene.width-size.viewport.width)<=1,JSON.stringify(report.at(-1)));
   assert(Math.abs(size.scene.height-size.viewport.height)<=2,JSON.stringify(report.at(-1)));
   assert(Math.abs(size.scene.x)<=1&&Math.abs(size.scene.y)<=1,JSON.stringify(report.at(-1)));
   assert(Math.abs((size.finger.x+size.finger.width/2)/size.scene.width-.5957)<.002);
   assert(size.buffer.width<=1280&&size.buffer.width>=Math.min(width,1280)-2);
  }
  if(dpr===1)await page.screenshot({path:path.join(out,'embedded-918.png')});
  assert.deepEqual(errors,[]);await page.close();
 }
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(`Passed ${report.length} embedded size/DPI cases.`);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
