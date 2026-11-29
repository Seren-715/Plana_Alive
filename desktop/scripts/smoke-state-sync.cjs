// Hidden display with the production protocol, IPC preload and native request
// function. The fixture intentionally drops all SSE control broadcasts.
const {app,BrowserWindow,session,protocol,net,ipcMain}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
protocol.registerSchemesAsPrivileged([{scheme:'plana',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'plana-sync-')));
app.whenReady().then(async()=>{
  let server,display;
  const streams=new Set();
  try{
    const desktop=process.env.PLANA_SYNC_DESKTOP || path.resolve(__dirname,'..');
    const {catalogFor}=await import(pathToFileURL(path.resolve(__dirname,'../../model-data.mjs')));
    const catalog=catalogFor(path.join(desktop,'display'));
    let state={character:'plana',revision:50,expression:'00',mouthMode:'manual',mouth:0,
      closedMouth:catalog.plana.closed,openMouth:catalog.plana.open,gazeX:0,gazeY:0,
      zoom:1,x:0,y:0,subtitle:'',emotion:'custom',intensity:.7,halo:'auto',headTilt:0,
      bodyLean:0,haloLift:0,haloRotation:0,blush:-1,sweat:-1,tears:-1};
    let connections=0;
    server=http.createServer(async(req,res)=>{
      res.setHeader('Content-Type','application/json');
      if(req.url==='/api/catalog')return res.end(JSON.stringify(catalog));
      if(req.url==='/api/state')return res.end(JSON.stringify(state));
      if(req.url==='/api/events'){
        connections++;streams.add(res);res.on('close',()=>streams.delete(res));
        res.writeHead(200,{'Content-Type':'text/event-stream'});
        return res.write('event: state\ndata: '+JSON.stringify(state)+'\n\n');
      }
      if(req.url==='/api/control'){
        let body='';for await(const chunk of req)body+=chunk;
        state={...state,...JSON.parse(body),revision:state.revision+1};
        return res.end(JSON.stringify(state));
      }
      res.writeHead(404).end();
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const CLOUD=`http://127.0.0.1:${server.address().port}`;
    const cloudSession=session.fromPartition('state-sync');
    const source=fs.readFileSync(path.join(desktop,'main.cjs'),'utf8');
    const protocolSource=source.slice(source.indexOf('function installDisplayProtocol()'),source.indexOf('async function reconnect()'));
    new Function('path','__dirname','cloudSession','CLOUD','net','pathToFileURL','log',protocolSource+';installDisplayProtocol();')
      (path,desktop,cloudSession,CLOUD,net,pathToFileURL,()=>{});
    display=new BrowserWindow({show:false,width:420,height:640,webPreferences:{session:cloudSession,
      preload:path.join(desktop,'preload-display.cjs'),offscreen:true,backgroundThrottling:false,contextIsolation:true,sandbox:true}});
    const subtitles=[];ipcMain.on('display:subtitle',(event,value)=>{if(event.sender===display.webContents)subtitles.push(value);});
    const cloudRequest=new Function('cloudSession','CLOUD','display',
      'let controlTail=Promise.resolve();'+source.slice(source.indexOf('async function cloudRequest('),source.indexOf('function createPanel()'))+';return cloudRequest;')(cloudSession,CLOUD,display);
    const run=code=>display.webContents.executeJavaScript(code);
    const until=async predicate=>{const start=Date.now();while(!await predicate()){if(Date.now()-start>20000)throw new Error('Display assertion timed out');await new Promise(r=>setTimeout(r,50));}};
    await display.loadURL('plana://desktop/display');
    await until(()=>run("Number(document.getElementById('canvas').dataset.frameCount)>15"));
    const closed=await run("document.getElementById('canvas').dataset.mouth");
    await cloudRequest('/api/control',{subtitle:'老师，我在这里。',mouth:1,expression:'12',halo:'angry'});
    await until(()=>run("document.getElementById('subtitle').textContent==='老师，我在这里。' && document.getElementById('canvas').dataset.expression==='12'"));
    await until(()=>subtitles.some(v=>v.visible&&v.text==='老师，我在这里。'));
    const opened=await run("document.getElementById('canvas').dataset.mouth");
    assert.notEqual(opened,closed);
    assert.equal(connections,1);
    console.log('PASS: confirmed native state drives subtitles, mouth and expression with stale SSE');
    state.revision=0;
    await cloudRequest('/api/control',{subtitle:'重新连接后也能显示。',mouth:0,expression:'00'});
    await until(()=>run("document.getElementById('subtitle').textContent==='重新连接后也能显示。' && document.getElementById('canvas').dataset.expression==='00'"));
    await cloudRequest('/api/control',{subtitle:''});
    await until(()=>subtitles.at(-1)?.visible===false);
    console.log('PASS: server revision reset recovers and native bubble clears');
    for(const stream of streams)stream.destroy();
    await until(()=>connections>=2);
    console.log('PASS: real EventSource reconnects after transport interruption');
    display.destroy();server.closeAllConnections();server.close();app.exit(0);
  }catch(e){console.error(e.stack);display?.destroy();for(const stream of streams)stream.destroy();server?.closeAllConnections();server?.close();app.exit(1);}
});
