const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../..'),output=path.join(root,'test-output/render-quality');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'plana-render-quality-')));
app.whenReady().then(async()=>{
  let server,window;
  try{
    const {catalogFor}=await import(pathToFileURL(path.join(root,'model-data.mjs')));
    const catalog=catalogFor(path.join(root,'public'));
    server=http.createServer((req,res)=>{
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/fixture.html'){
        res.setHeader('Content-Type','text/html');
        return res.end(`<style>body{margin:0;background:${url.searchParams.get('dark')?'#202020':'#ffffff'}}canvas{width:620px;height:900px}</style><canvas id="canvas"></canvas><script src="/vendor/spine-webgl.js"></script><script type="module">
          import {PresenterRenderer} from '${url.searchParams.has('before')?'/renderer-before.js':'/renderer.js'}';
          window.renderer=new PresenterRenderer(document.getElementById('canvas'),message=>{window.message=message;});
          renderer.update({character:'plana',expression:'00',mouthMode:'original',mouth:0,gazeX:0,gazeY:0,zoom:1,x:0,y:0,halo:'auto',emotion:'custom',intensity:.5},${JSON.stringify(catalog)});
        </script>`);
      }
      const file=url.pathname==='/renderer-before.js'?path.join(output,'renderer-before.js'):path.join(root,'public',url.pathname.slice(1));
      if(!fs.existsSync(file)){res.writeHead(404).end();return;}
      res.setHeader('Content-Type',({'.js':'text/javascript','.html':'text/html','.png':'image/png'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    window=new BrowserWindow({show:false,width:620,height:900,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false,sandbox:true}});
    const run=code=>window.webContents.executeJavaScript(code);
    const until=async check=>{const started=Date.now();while(!await check()){if(Date.now()-started>20000)throw Error('Render fixture timed out');await new Promise(r=>setTimeout(r,50));}};
    for(const variant of ['before','after'])for(const dark of [false,true]){
      await window.loadURL(`http://127.0.0.1:${server.address().port}/fixture.html?${variant==='before'?'before=1&':''}${dark?'dark=1':''}`);
      await until(()=>run('window.renderer?.active?.frameCount>2'));
      const stats=await run(`(()=>{const r=renderer,a=r.active,gl=r.gl;const alphas=[];for(let i=0;i<80;i++){a.animation.update(1/12);a.animation.apply(a.skeleton);${variant==='after'?"for(const n of ['Skirt_Pattern_01','Skirt_Pattern_02'])a.skeleton.findSlot(n).color.a=0;":''}alphas.push(a.skeleton.findSlot('Skirt_Pattern_01').color.a);}return {range:[Math.min(...alphas),Math.max(...alphas)],blend:[gl.getParameter(gl.BLEND_SRC_RGB),gl.getParameter(gl.BLEND_DST_RGB),gl.getParameter(gl.BLEND_SRC_ALPHA)],error:gl.getError()};})()`);
      if(variant==='after'){assert.deepEqual(stats.range,[0,0]);assert.equal(stats.blend[0],1);assert.equal(stats.blend[2],1);assert.equal(stats.error,0);}
      else assert.ok(stats.range[1]-stats.range[0]>.9);
      await new Promise(resolve=>setTimeout(resolve,150));
      fs.writeFileSync(path.join(output,`${variant}-${dark?'dark':'white'}.png`),(await window.webContents.capturePage()).toPNG());
      console.log(variant,dark?'dark':'white',JSON.stringify(stats));
    }
    console.log('PASS: real model skirt overlays stabilized and premultiplied blend active on light/dark backgrounds');
    window.destroy();server.closeAllConnections();server.close();app.exit(0);
  }catch(error){console.error(error.stack);window?.destroy();server?.closeAllConnections();server?.close();app.exit(1);}
});
