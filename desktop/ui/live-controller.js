export function createLiveController({poll,reply,blocked,frame=async()=>null,changed=()=>{},random=Math.random,now=Date.now}){
  let source='',chatFound=false;
  let enabled=false,epoch=0,busy=false,next=0,pollAfter=0,queue=[],received=0,replied=0,options={probability:.25,interval:30};
  const inspect=()=>({enabled,busy,received,replied,queued:queue.length,source,chatFound});
  return {
    start(value){epoch++;enabled=true;source='';chatFound=false;pollAfter=0;queue=[];next=now();received=0;replied=0;options={probability:Math.max(.05,Math.min(1,Number(value.probability)||.25)),interval:Math.max(1,Math.min(300,Number(value.interval)||30))};changed(inspect());},
    stop(){epoch++;enabled=false;queue=[];changed(inspect());},
    inspect,
    async tick(){
      if(!enabled||busy||now()<pollAfter)return;busy=true;const token=epoch;
      try{
        let data;try{data=await poll();}catch(e){if(token===epoch){pollAfter=now()+10000;changed({...inspect(),error:e.message});}return;}if(token!==epoch)return;
        if(!data.running){enabled=false;changed({...inspect(),error:data.error||'直播间已关闭'});return;}
        const fresh=(data.messages||[]).filter(m=>typeof m.text==='string'&&now()-m.at<60000);
        source=data.source||'';chatFound=data.chatFound===true;
        received+=fresh.length;queue.push(...fresh.filter(()=>random()<options.probability));queue=queue.filter(m=>now()-m.at<60000).slice(-50);
        changed({...inspect(),error:data.error,chatFound:data.chatFound});
        if(blocked()||now()<next||!queue.length)return;
        const selected=queue[Math.floor(random()*queue.length)];queue=[];next=now()+options.interval*1000;
        let screenshot=null;
        try{screenshot=await frame();}catch{if(token===epoch)changed({...inspect(),error:'本次画面读取失败，将仅回应弹幕'});}
        if(token!==epoch||blocked())return;
        await reply({room:data.room,message:selected.text,title:data.title,...(selected.sender?{sender:selected.sender}:{}),...(screenshot?{frame:screenshot}: {})});
        if(token===epoch){replied++;changed(inspect());}
      }catch(e){if(token===epoch){next=now()+60000;changed({...inspect(),error:e.message});}}
      finally{busy=false;}
    }
  };
}
