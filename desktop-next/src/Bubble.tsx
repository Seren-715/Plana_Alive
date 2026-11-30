import {useEffect,useRef,useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {on} from './native';
type Caption={text:string;side:string;fontSize:number;maxLines:number};
export function Bubble(){
  const [caption,setCaption]=useState<Caption>();
  const card=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let disposed=false,off:(()=>void)|undefined;
    void on<Caption>('bubble-update',setCaption).then(async fn=>{
      if(disposed){fn();return;}off=fn;await invoke('bubble_ready');
    }).catch(console.error);
    return()=>{disposed=true;off?.();};
  },[]);
  useEffect(()=>{
    if(!card.current)return;
    const observer=new ResizeObserver(()=>{
      if(card.current)void invoke('bubble_height',{height:Math.ceil(card.current.getBoundingClientRect().height+24)}).catch(console.error);
    });
    observer.observe(card.current);return()=>observer.disconnect();
  },[Boolean(caption)]);
  return caption?<div ref={card} className={`floating-bubble legacy-bubble side-${caption.side}`} style={{fontSize:caption.fontSize}}>
    <span style={{WebkitLineClamp:caption.maxLines}}>{caption.text}</span>
  </div>:null;
}
