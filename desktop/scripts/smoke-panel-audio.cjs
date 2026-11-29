// Exercise the real isolated panel with local API fixtures and a real WAV.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'plana-panel-audio-')));
app.whenReady().then(async()=>{
  try{
    const audio=fs.readFileSync(path.resolve(__dirname,'../../test-output/tts-audio-check.wav')).toString('base64');
    let state={character:'plana',revision:0,emotion:'neutral',intensity:.5,expression:'00',subtitle:'',mouthMode:'auto',mouth:0};
    const settings={...require('../settings.cjs').defaults,shortcuts:{},cloud:'local-fixture'};
    ipcMain.handle('panel:initialize',()=>settings);
    ipcMain.handle('panel:configure',(_event,patch)=>Object.assign(settings,patch));
    let liveContext,liveBody,livePending=false,proactiveAck,livePoses=[];
    ipcMain.on('panel:proactive-accepted',(_event,value)=>{proactiveAck=value;});
    ipcMain.handle('panel:live',(_event,value)=>{
      if(value.action==='start'){livePending=true;return {running:true,room:'123'};}
      if(value.action==='poll')return {running:true,room:'123',title:'测试直播',messages:livePending?(livePending=false,[{text:'普拉娜晚上好',at:Date.now()}]):[],chatFound:true};
      if(value.action==='frame')return null;
      return {running:false};
    });
    ipcMain.handle('panel:request',(_event,{route,body})=>{
      if(route==='/api/state')return state;
      if(route==='/api/inference/config')return {chatReady:true};
      if(route==='/api/chat'){
        if(body.liveContext){
          liveContext=body.liveContext;liveBody=body;
          const segments=[{reply:'晚上好。',speech:'こんばんは。',control:{emotion:'happy',intensity:.45,halo:'happy',sweat:0,blush:0,actions:[]}},
            {reply:'今天想聊些什么？',speech:'今日は何を話しましょうか？',control:{emotion:'neutral',intensity:.4,halo:'normal',sweat:0,blush:0,actions:[]}}];
          return {reply:segments.map(p=>p.reply).join(''),speech:segments.map(p=>p.speech).join(''),segments,control:segments[0].control};
        }
        return {reply:'老师，您好。',speech:'先生、こんにちは。',control:{emotion:'neutral',intensity:.5}};
      }
      if(route==='/api/tts')return {audio};
      if(route==='/api/control'){if(liveBody&&body.subtitle&&body.emotion)livePoses.push(body);state={...state,...body,revision:state.revision+1};return state;}
      if(route==='/api/action')return {ok:true};
      throw Error('Unexpected API '+route);
    });
    const window=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,'../preload-panel.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
    window.webContents.setAudioMuted(true);
    const messages=[];
    window.webContents.on('console-message',e=>{messages.push(e.message);console.log('Console:',e.message);});
    await window.loadFile(path.resolve(__dirname,'../ui/index.html'));
    const run=code=>window.webContents.executeJavaScript(code);
    const until=async(code,timeout=12000)=>{const began=Date.now();while(!await run(code)){if(Date.now()-began>timeout)throw Error('Timed out: '+code);await new Promise(r=>setTimeout(r,60));}};
    await until("document.getElementById('online').textContent==='云端已连接'");
    await run(`window.audioObservations=[];const create=AudioContext.prototype.createAnalyser;AudioContext.prototype.createAnalyser=function(){const a=create.call(this);window.testAnalyser=a;window.testContext=this;return a;};
      document.getElementById('audio').addEventListener('playing',()=>{const interval=setInterval(()=>{const data=new Float32Array(1024);window.testAnalyser.getFloatTimeDomainData(data);window.audioObservations.push({src:document.getElementById('audio').src,rms:Math.sqrt(data.reduce((s,x)=>s+x*x,0)/data.length),context:window.testContext.state});},50);setTimeout(()=>clearInterval(interval),2400);});`);
    for(const mode of ['chat','original','chat']){
      await run('window.audioObservations=[]');
      if(mode==='original')window.webContents.send('panel:touch');
      else await run("document.getElementById('message').value='你好';document.getElementById('send').click()");
      await until("window.audioObservations.length>12");
      const observations=await run('window.audioObservations');
      console.log(mode,JSON.stringify({maximumRMS:Math.max(...observations.map(x=>x.rms)),contexts:[...new Set(observations.map(x=>x.context))],status:await run("document.getElementById('status').textContent")}));
      assert.ok(observations.some(x=>x.rms>.01),'No signal for '+mode);
      await until("document.getElementById('audio').paused");
    }
    await run(`Math.random=()=>0;window.audioObservations=[];document.getElementById('live-room').value='123';document.getElementById('live-probability').value=100;document.getElementById('live-interval').value=15;document.getElementById('live-start').click();`);
    await until('window.audioObservations.length>12');
    assert.equal(liveContext?.message,'普拉娜晚上好');
    assert.equal(liveContext?.frame,undefined);
    assert.deepEqual(liveBody.history,[],'Live replies must not inherit manual or desktop observation chat');
    assert.ok((await run('window.audioObservations')).some(x=>x.rms>.01));
    await until("document.getElementById('live-status').textContent.includes('已回复 1 次')");
    assert.deepEqual(livePoses.map(p=>[p.subtitle,p.emotion,p.halo,p.sweat]),[['晚上好。','happy','happy',0],['今天想聊些什么？','neutral','normal',0]]);
    assert.deepEqual(liveBody.liveContext.recentControls,[]);
    window.webContents.send('panel:proactive',{id:'live-quiet-test',answer:{reply:'桌面观察汇报。',speech:'テスト。'},voice:true});
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.deepEqual(proactiveAck,{id:'live-quiet-test',accepted:false},'Desktop initiative stays quiet throughout live mode');
    livePending=true;
    await until("document.getElementById('live-status').textContent.includes('已回复 2 次')",25000);
    assert.deepEqual(liveBody.liveContext.recentControls.map(c=>c.emotion),['happy','neutral'],'The next turn receives only the recent actual expression choices');
    await run(`document.getElementById('live-stop').click()`);
    assert.equal(await run(`document.getElementById('send').disabled`),false);
    console.log('PASS: original, generated and live audio; separate audience history; desktop initiative rejected during live mode; stop releases composer');
    window.destroy();app.exit(0);
  }catch(error){console.error(error.stack);app.exit(1);}
});
