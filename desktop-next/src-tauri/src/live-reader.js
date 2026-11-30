(()=>{try{
 const data=(()=>{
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
})();
 for(const media of document.querySelectorAll('video,audio'))media.muted=true;
 if(__ALLOW_VISION__&&data.video){try{const video=document.querySelector('video');const canvas=document.createElement('canvas');canvas.width=Math.min(480,video.videoWidth);canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);const image=canvas.toDataURL('image/jpeg',.55);if(image.length<=60023)data.frame={image,at:Date.now()};}catch{}}
 location.href='https://plana-live.invalid/?data='+encodeURIComponent(JSON.stringify(data));
}catch{}})();