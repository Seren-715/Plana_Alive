const roomId = value => {
  const input=String(value||'').trim();
  const match=input.match(/^(?:https:\/\/live\.bilibili\.com\/)?([1-9]\d{0,11})(?:\/?(?:\?[^#]*)?)?$/);
  if(!match)throw Error('请输入哔哩哔哩房间号或 https://live.bilibili.com/房间号');
  return match[1];
};
// Runs only inside the isolated Bilibili window; no app bridge is exposed there.
const readScript=`(()=>{
 if(!window.__planaLive){
  const state={queue:[],seen:new WeakMap(),received:0};window.__planaLive=state;
  const scan=(initial=false)=>{
   for(const node of document.querySelectorAll('.danmaku-item')){
    const text=(node.getAttribute('data-danmaku')||node.querySelector('.danmaku-content')?.textContent||'').trim().slice(0,240);
    if(!text||state.seen.get(node)===text)continue;state.seen.set(node,text);
    if(!initial){state.received++;state.queue.push({text,at:Date.now()});}
   }
   state.queue=state.queue.slice(-100);
  };
  scan(true);new MutationObserver(()=>scan()).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-danmaku']});
 }
 const s=window.__planaLive,video=document.querySelector('video'),r=video?.getBoundingClientRect();
 const x=r?Math.max(0,Math.ceil(r.x)):0,y=r?Math.max(0,Math.ceil(r.y)):0,width=r?Math.floor(Math.min(innerWidth,r.right))-x:0,height=r?Math.floor(Math.min(innerHeight,r.bottom))-y:0;
 return {messages:s.queue.splice(0),received:s.received,title:document.title.slice(0,120),video:width>20&&height>20?{x,y,width,height}:null,chatFound:!!document.querySelector('.danmaku-item,.chat-history-list,.chat-history-panel')};
})()`;
function createLiveRoom({BrowserWindow,now=Date.now}){
  let window=null,room=null,vision=false,generation=0,error='',reading=false;
  return {
    get running(){return Boolean(window&&!window.isDestroyed());},
    async start(value,allowVision=false){
      const id=roomId(value);this.stop();const epoch=++generation;room=id;vision=allowVision===true;
      const browser=new BrowserWindow({width:1080,height:760,show:true,title:'普拉娜 · 直播间',webPreferences:{partition:'persist:plana-live-room',nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
      window=browser;browser.setMenu(null);browser.webContents.setAudioMuted(true);
      browser.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
      browser.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      browser.webContents.on('will-navigate',(event,url)=>{try{if(!['live.bilibili.com','passport.bilibili.com'].includes(new URL(url).hostname))event.preventDefault();}catch{event.preventDefault();}});
      browser.on('closed',()=>{if(window===browser){window=null;room=null;generation++;}});
      try{await browser.loadURL('https://live.bilibili.com/'+id);if(epoch!==generation)return {running:false};error='';return {running:true,room:id};}
      catch{error='直播间加载失败，请检查网络或在直播间窗口完成登录';throw Error(error);}
    },
    stop(){generation++;const old=window;window=null;room=null;error='';if(old&&!old.isDestroyed())old.destroy();},
    show(){if(window&&!window.isDestroyed()){window.show();window.focus();}},
    async poll(){
      const browser=window,epoch=generation;
      if(!browser||browser.isDestroyed())return {running:false,error};
      if(reading)return {running:true,messages:[]};reading=true;
      try{const data=await browser.webContents.executeJavaScript(readScript);if(epoch!==generation)return {running:false};return {running:true,room,...data};}
      catch{return {running:true,messages:[],error:'暂时无法读取弹幕，请检查直播间是否加载完成'};}
      finally{reading=false;}
    },
    async frame(){
      if(!vision)return null;const browser=window,epoch=generation;
      if(!browser||browser.isDestroyed())return null;
      const data=await browser.webContents.executeJavaScript(readScript.replace('s.queue.splice(0)','[]'));
      if(!data.video)return null;
      const image=await browser.webContents.capturePage(data.video,{stayHidden:true});
      if(epoch!==generation||image.isEmpty())return null;
      const size=image.getSize(),width=Math.min(480,size.width);
      const jpeg=image.resize({width,height:Math.round(size.height*width/size.width)}).toJPEG(55);
      if(jpeg.length>45000)return null;
      return {image:'data:image/jpeg;base64,'+jpeg.toString('base64'),at:now()};
    }
  };
}
module.exports={roomId,readScript,createLiveRoom};
