import {Children,isValidElement,useEffect,useId,useRef,useState,type SelectHTMLAttributes} from 'react';
import {createPortal} from 'react-dom';
import {Check,ChevronDown} from 'lucide-react';

/** Keep a native select for form semantics; render its menu above scrolling cards. */
export function TacticalSelect(props:SelectHTMLAttributes<HTMLSelectElement>){
  const id=useId(),select=useRef<HTMLSelectElement>(null),trigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false),[label,setLabel]=useState(''),[active,setActive]=useState(0),[position,setPosition]=useState({left:0,top:0,width:160,maxHeight:280});
  const options=Children.toArray(props.children).filter(isValidElement).map(child=>child.props as {value:string|number;children:string;disabled?:boolean});
  const index=options.findIndex(option=>String(option.value)===String(props.value)),selected=options[index];
  useEffect(()=>{setLabel(select.current?.closest('label')?.firstChild?.textContent||'选择选项');},[]);
  useEffect(()=>{
    if(!open)return;
    const rect=trigger.current!.getBoundingClientRect(),height=Math.min(280,options.length*32+12),below=window.innerHeight-rect.bottom-10;
    const width=Math.min(Math.max(rect.width,190),window.innerWidth-20);
    setPosition({left:Math.max(10,Math.min(rect.left,window.innerWidth-width-10)),top:below>=height?rect.bottom+6:Math.max(10,rect.top-height-6),width,maxHeight:Math.min(280,Math.max(below,rect.top-16))});
    const dismiss=(event:PointerEvent)=>{if(!menu.current?.contains(event.target as Node)&&!trigger.current?.contains(event.target as Node))setOpen(false);};
    const close=(event:Event)=>{if(!menu.current?.contains(event.target as Node))setOpen(false);};
    document.addEventListener('pointerdown',dismiss);window.addEventListener('resize',close);document.addEventListener('scroll',close,true);
    return()=>{document.removeEventListener('pointerdown',dismiss);window.removeEventListener('resize',close);document.removeEventListener('scroll',close,true);};
  },[open,options.length]);
  useEffect(()=>{if(open)menu.current?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'});},[open,active]);
  const choose=(next:number)=>{
    if(!options[next]||options[next].disabled)return;
    const element=select.current!;element.value=String(options[next].value);element.dispatchEvent(new Event('change',{bubbles:true}));setOpen(false);trigger.current?.focus();
  };
  return <span className="tactical-select">
    <select {...props} ref={select} className="select-native" tabIndex={-1} aria-hidden="true"/>
    <button ref={trigger} type="button" className="select-trigger" role="combobox" aria-label={props['aria-label']||label} aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open?`${id}-${active}`:undefined} disabled={props.disabled} onClick={()=>{setActive(Math.max(0,index));setOpen(!open);}} onKeyDown={event=>{
      if(event.key==='Escape'){setOpen(false);return;}
      if(event.key==='Tab'){setOpen(false);return;}
      if(['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key)){
        event.preventDefault();
        if(!open){setActive(Math.max(0,index));setOpen(true);return;}
        if(event.key==='Enter'||event.key===' '){choose(active);return;}
        const enabled=options.map((option,i)=>option.disabled?-1:i).filter(i=>i>=0);
        const current=enabled.indexOf(active);setActive(event.key==='Home'?enabled[0]:event.key==='End'?enabled[enabled.length-1]:enabled[(current+(event.key==='ArrowDown'?1:-1)+enabled.length)%enabled.length]);
      }else if(event.key.length===1){const next=options.findIndex(option=>!option.disabled&&String(option.children).toLowerCase().startsWith(event.key.toLowerCase()));if(next>=0){setActive(next);setOpen(true);}}
    }}><span>{selected?.children||'选择…'}</span><ChevronDown size={12}/></button>
    {open&&createPortal(<div ref={menu} id={id} className="tactical-options" role="listbox" aria-label={props['aria-label']||label} style={position}>{options.map((option,i)=><div key={String(option.value)} id={`${id}-${i}`} role="option" aria-selected={i===index} aria-disabled={option.disabled||undefined} data-active={i===active} onPointerMove={()=>!option.disabled&&setActive(i)} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(i)}><span>{option.children}</span>{i===index&&<Check size={13}/>}</div>)}</div>,document.body)}
  </span>;
}
