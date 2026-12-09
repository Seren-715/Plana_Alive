import {useEffect,useRef} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {native,getCurrentWindow} from './native';
import {decodeGlassFrame} from './glass-frame';

/** Paint local binary pixels directly; never encode, decode, or queue images. */
export function GlassBackdrop({enabled}:{enabled:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const root=document.documentElement,target=canvas.current!;
    const context=target.getContext('2d',{alpha:false});
    let stopped=false,busy=false,raf=0,next=0,movingUntil=0,frames=0;
    let lastX=window.screenX,lastY=window.screenY,unlisten:(()=>void)|undefined;
    root.dataset.glassEnabled=String(enabled);
    target.width=0;target.height=0;
    if(!native||!enabled||!context){root.dataset.glassRenderer=enabled?'preview':'off';return;}
    const moved=()=>{movingUntil=performance.now()+350;next=0;};
    void getCurrentWindow().onMoved(moved).then(off=>{if(stopped)off();else unlisten=off;}).catch(()=>{});
    const render=(now:number)=>{
      if(stopped)return;
      raf=requestAnimationFrame(render);
      if(window.screenX!==lastX||window.screenY!==lastY){lastX=window.screenX;lastY=window.screenY;moved();}
      if(busy||now<next||document.visibilityState==='hidden'||root.dataset.sessionConnection==='active')return;
      const sidebar=target.parentElement!;const rect=sidebar.getBoundingClientRect();
      const moving=now<movingUntil;
      next=now+(moving?1000/60:100);busy=true;
      const started=performance.now();
      void invoke<ArrayBuffer>('sidebar_backdrop',{enabled:true,bounds:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}}).then(buffer=>{
        if(stopped)return;
        const frame=decodeGlassFrame(buffer);if(!frame)return;
        if(target.width!==frame.width||target.height!==frame.height){target.width=frame.width;target.height=frame.height;}
        context.putImageData(new ImageData(frame.pixels,frame.width,frame.height),0,0);
        target.dataset.frames=String(++frames);
        target.dataset.frameMs=(performance.now()-started).toFixed(2);
        target.dataset.nativeMs=(frame.nativeMicros/1000).toFixed(2);
        target.dataset.mode=moving?'moving':'idle';
        root.dataset.glassRenderer='desktop';
      }).catch(()=>{if(!stopped){target.width=0;target.height=0;root.dataset.glassRenderer='unavailable';next=performance.now()+1000;}}).finally(()=>{busy=false;});
    };
    // Ignore the initial shell scale-in when calculating the capture rectangle.
    next=performance.now()+480;raf=requestAnimationFrame(render);
    return()=>{stopped=true;cancelAnimationFrame(raf);unlisten?.();void invoke('sidebar_backdrop',{enabled:false,bounds:null}).catch(()=>{});};
  },[enabled]);
  return <canvas ref={canvas} className="sidebar-glass" aria-hidden="true"/>;
}
