// Forward only pointer coordinates from our own embedded pages. No cancellation,
// capture or page content is changed; both decorative overlays share this input.
export function bridgeFramePointers(){
  const frames=new Map<HTMLIFrameElement,()=>void>();
  const bind=(frame:HTMLIFrameElement)=>{
    let detach=()=>{};
    const load=()=>{
      detach();
      try{
        const doc=frame.contentDocument;
        if(!doc)return;
        const forward=(event:PointerEvent)=>{
          const rect=frame.getBoundingClientRect();
          const sx=rect.width/(frame.offsetWidth||rect.width||1),sy=rect.height/(frame.offsetHeight||rect.height||1);
          window.dispatchEvent(new PointerEvent(event.type,{pointerId:event.pointerId,pointerType:event.pointerType,button:event.button,buttons:event.buttons,clientX:rect.left+(frame.clientLeft+event.clientX)*sx,clientY:rect.top+(frame.clientTop+event.clientY)*sy}));
        };
        const names=['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'];
        for(const name of names)doc.addEventListener(name,forward as EventListener,{capture:true,passive:true});
        detach=()=>{for(const name of names)doc.removeEventListener(name,forward as EventListener,true);};
      }catch{/* Cross-origin frames retain their own input handling. */}
    };
    frame.addEventListener('load',load);load();
    frames.set(frame,()=>{frame.removeEventListener('load',load);detach();});
  };
  const scan=()=>{
    for(const [frame,dispose] of frames)if(!frame.isConnected){dispose();frames.delete(frame);}
    for(const frame of document.querySelectorAll('iframe'))if(!frames.has(frame))bind(frame);
  };
  const observer=new MutationObserver(scan);observer.observe(document.body,{subtree:true,childList:true});scan();
  return()=>{observer.disconnect();for(const dispose of frames.values())dispose();frames.clear();};
}
