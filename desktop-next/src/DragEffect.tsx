import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {readPanelTheme} from './PanelAppearance';
import {bridgeFramePointers} from './frame-pointer';
import {readPointerEffects,subscribePointerEffects,usePointerEffects} from './pointer-effects';

type Trail={width:number;lifetime:number;begin:(x:number,y:number,id:number)=>void;move:(x:number,y:number,id:number,time?:number)=>void;end:(id:number)=>void;setTheme:(theme:string)=>void;clear:()=>void;destroy:()=>void};

export function DragEffect(){
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const {trailEnabled}=usePointerEffects();
  useEffect(()=>bridgeFramePointers(),[]);
  useEffect(()=>{
    if(!trailEnabled)return;
    const canvas=canvasRef.current!;
    let disposed=false,trail:Trail|undefined;
    const pointers=new Set<number>();
    const lastMove=new Map<number,number>();
    const palette=()=> (document.documentElement.dataset.theme||readPanelTheme().mode)==='light'?'original':'plana';
    const theme=()=>trail?.setTheme(palette());
    const point=(event:PointerEvent)=>{const bounds=canvas.getBoundingClientRect();return [event.clientX-bounds.left,event.clientY-bounds.top] as const;};
    const down=(event:PointerEvent)=>{
      if(event.type==='pointerdown'&&event.button!==0||!trail)return;
      if(!pointers.has(event.pointerId)){pointers.add(event.pointerId);trail.begin(...point(event),event.pointerId);}
      lastMove.set(event.pointerId,performance.now());
    };
    const end=(event:PointerEvent)=>{pointers.delete(event.pointerId);lastMove.delete(event.pointerId);trail?.end(event.pointerId);};
    const move=(event:PointerEvent)=>{
      if(!trail)return;
      if(event.pointerType==='touch'&&!pointers.has(event.pointerId))return;
      const now=performance.now();
      if(now-(lastMove.get(event.pointerId)??0)>trail.lifetime)end(event);
      if(!pointers.has(event.pointerId))down(event);
      lastMove.set(event.pointerId,now);
      const samples=event.getCoalescedEvents?.();
      for(const sample of samples?.length?samples:[event])trail.move(...point(sample),event.pointerId,sample.timeStamp);
    };
    const clear=()=>{pointers.clear();lastMove.clear();trail?.clear();};
    const leave=(event:PointerEvent)=>{if(!event.relatedTarget)clear();};
    const configure=()=>{if(trail){const settings=readPointerEffects();trail.width=settings.trailWidth;trail.lifetime=settings.trailLifetime;}};
    const unsubscribe=subscribePointerEffects(configure);
    const visibility=()=>{if(document.hidden)clear();};
    const observer=new MutationObserver(theme);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    window.addEventListener('storage',theme);
    window.addEventListener('pointerdown',down,{capture:true,passive:true});
    window.addEventListener('pointermove',move,{capture:true,passive:true});
    window.addEventListener('pointerout',leave,{capture:true,passive:true});
    for(const name of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(name,end as EventListener,{capture:true,passive:true});
    window.addEventListener('blur',clear);
    document.addEventListener('visibilitychange',visibility);
    const moduleUrl='/assets/drag-effect/drag-effect.js';
    void import(/* @vite-ignore */ moduleUrl).then(async module=>{
      if(disposed)return;
      const created:Trail=await module.BlueArchiveDragEffect.create(canvas,{theme:palette()});
      if(disposed){created.destroy();return;}
      trail=created;configure();theme();
    }).catch(error=>console.warn('拖动特效初始化失败',error));
    return()=>{
      disposed=true;observer.disconnect();unsubscribe();
      window.removeEventListener('storage',theme);
      window.removeEventListener('pointerdown',down,true);
      window.removeEventListener('pointermove',move,true);
      window.removeEventListener('pointerout',leave,true);
      for(const name of ['pointerup','pointercancel','lostpointercapture'])window.removeEventListener(name,end as EventListener,true);
      window.removeEventListener('blur',clear);
      document.removeEventListener('visibilitychange',visibility);
      pointers.clear();trail?.destroy();
    };
  },[trailEnabled]);
  // Reuse the full-window passive layer, separately from the click glow canvas.
  return createPortal(<div className="global-click-effect global-drag-effect" aria-hidden="true"><canvas ref={canvasRef}/></div>,document.body);
}
