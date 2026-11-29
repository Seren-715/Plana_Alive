export function createLiveController({poll,reply,blocked,frame=async()=>null,changed=()=>{},random=Math.random,now=Date.now}){
  let enabled=false,epoch=0,busy=false,next=0,queue=[],received=0,replied=0,options={probability:.25,interval:30};
  const inspect=()=>({enabled,busy,received,replied,queued:queue.length});
  return {
    start(value){epoch++;enabled=true;queue=[];next=now()+5000;received=0;replied=0;options={probability:Math.max(.05,Math.min(1,Number(value.probability)||.25)),interval:Math.max(15,Math.min(300,Number(value.interval)||30))};changed(inspect());},
    stop(){epoch++;enabled=false;queue=[];changed(inspect());},
    inspect,
    async tick(){
      if(!enabled||busy)return;busy=true;const token=epoch;
      try{
        const data=await poll();if(token!==epoch)return;
        if(!data.running){enabled=false;changed({...inspect(),error:data.error||'直播间已关闭'});return;}
        const fresh=(data.messages||[]).filter(m=>typeof m.text==='string'&&now()-m.at<60000);
        received+=fresh.length;queue.push(...fresh.filter(()=>random()<options.probability));queue=queue.filter(m=>now()-m.at<60000).slice(-50);
        changed({...inspect(),error:data.error,chatFound:data.chatFound});
        if(blocked()||now()<next||!queue.length)return;
        const selected=queue[Math.floor(random()*queue.length)];queue=[];next=now()+options.interval*1000;
        let screenshot=null;
        try{screenshot=await frame();}catch{if(token===epoch)changed({...inspect(),error:'本次画面读取失败，将仅回应弹幕'});}
        if(token!==epoch||blocked())return;
        await reply({room:data.room,message:selected.text,title:data.title,...(screenshot?{frame:screenshot}: {})});
        if(token===epoch){replied++;changed(inspect());}
      }catch(e){if(token===epoch){next=now()+60000;changed({...inspect(),error:e.message});}}
      finally{busy=false;}
    }
  };
}
