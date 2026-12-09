import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {readPointerEffects,usePointerEffects} from './pointer-effects';

type Effect={trigger:(x:number,y:number,options?:{radius:number})=>void;clear:()=>void;destroy:()=>void};

// One overlay per native webview, outside the page's clipping/stacking contexts.
// Capture sees clicks even when a menu handles propagation; it never consumes them.
export function ClickEffect(){
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const {clickEnabled}=usePointerEffects();
  useEffect(()=>{
    if(!clickEnabled)return;
    const canvas=canvasRef.current!;
    let disposed=false,effect:Effect|undefined;
    const pointer=(event:PointerEvent)=>{
      if(event.button!==0||!effect)return;
      const bounds=canvas.getBoundingClientRect();
      effect.trigger(event.clientX-bounds.left,event.clientY-bounds.top,{radius:readPointerEffects().clickRadius});
    };
    const clear=()=>effect?.clear();
    const visibility=()=>{if(document.hidden)clear();};
    window.addEventListener('pointerdown',pointer,{capture:true,passive:true});
    window.addEventListener('blur',clear);
    document.addEventListener('visibilitychange',visibility);
    const moduleUrl='/assets/click-effect/plana-click-effect.js';
    void import(/* @vite-ignore */ moduleUrl).then(async module=>{
      if(disposed)return;
      const created:Effect=await module.PlanaClickEffect.create(canvas);
      if(disposed){created.destroy();return;}
      effect=created;
    }).catch(error=>{
      // A decorative effect failing must never stop the application.
      canvas.parentElement?.querySelectorAll('canvas:not(.global-click-canvas)').forEach(node=>node.remove());
      console.warn('点击特效初始化失败',error);
    });
    return()=>{
      disposed=true;
      window.removeEventListener('pointerdown',pointer,true);
      window.removeEventListener('blur',clear);
      document.removeEventListener('visibilitychange',visibility);
      effect?.destroy();
    };
  },[clickEnabled]);
  return createPortal(<div className="global-click-effect" aria-hidden="true"><canvas className="global-click-canvas" ref={canvasRef}/></div>,document.body);
}
