import {useEffect,useRef,useState} from 'react';
import {ChevronRight,Minus,X} from 'lucide-react';
import {getCurrentWindow,native} from './native';
import './startup.css';
const connectingPortrait=new URL('./assets/startup-plana-connecting-hd.png',import.meta.url).href;
const completePortrait=new URL('./assets/startup-plana-complete-hd.png',import.meta.url).href;
const councilEmblem=new URL('./assets/startup-council-emblem.png',import.meta.url).href;

type Outcome='pending'|'connected'|'offline'|'error'|'preview';
type Props={outcome:Outcome;detail:string;motion:boolean;onDone:()=>void};
type Phase='connecting'|'acquiring'|'complete'|'handoff'|'seal'|'leaving';
const settlingPhases=new Set<Phase>(['complete','handoff','seal','leaving']);

function ScanRings(){
  return <svg className="startup-rings" viewBox="0 0 600 600" fill="none" aria-hidden="true">
    <circle className="startup-ring-guide" cx="300" cy="300" r="255"/>
    <g className="startup-ring-inner"><circle cx="300" cy="300" r="255" pathLength="100" strokeDasharray="69 8 17 6"/><path d="M45 300h7m496 0h7M300 45v7m0 496v7"/></g>
    <g className="startup-ring-outer"><circle cx="300" cy="300" r="268" pathLength="100" strokeDasharray="28 12 42 18"/><circle cx="300" cy="300" r="282" pathLength="100" strokeDasharray="9 91"/></g>
  </svg>;
}

function CouncilSeal(){
  // The original General Student Council mark is a tower and city skyline,
  // not a laurel wreath. Extracted from the user-provided logo gallery.
  return <svg viewBox="0 0 180 220" fill="none">
    <g className="startup-seal-outline"><path pathLength="100" d="M90 10C70 18 36 22 10 23L18 127C21 158 48 181 90 208C132 181 159 158 162 127L170 23C144 22 110 18 90 10Z"/></g>
    <image className="startup-seal-mark" href={councilEmblem} x="32" y="39" width="116" height="126"/>
  </svg>;
}

/** The visual sequence never owns, retries, or delays the actual connection. */
export function StartupSequence({outcome,detail,motion,onDone}:Props){
  const [phase,setPhase]=useState<Phase>('connecting');
  const [result,setResult]=useState<Outcome>('pending');
  const [slow,setSlow]=useState(false);
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  const started=useRef(performance.now());
  const done=useRef(onDone);done.current=onDone;
  const skip=useRef<HTMLButtonElement>(null);
  const leaving=useRef(false);
  const finished=useRef(false);
  const finish=()=>{if(!finished.current){finished.current=true;done.current();}};
  const animate=motion&&!reduced;
  useEffect(()=>{
    const query=matchMedia('(prefers-reduced-motion: reduce)');
    const changed=()=>setReduced(query.matches);query.addEventListener('change',changed);
    skip.current?.focus({preventScroll:true});
    return()=>{query.removeEventListener('change',changed);requestAnimationFrame(()=>{(document.querySelector('.nav-item.active') as HTMLButtonElement|null)?.focus({preventScroll:true});});};
  },[]);
  useEffect(()=>{
    const slowTimer=setTimeout(()=>setSlow(true),6000);
    // An unavailable service must never trap the user behind this visual layer.
    const deadline=setTimeout(finish,10000);
    return()=>{clearTimeout(slowTimer);clearTimeout(deadline);};
  },[]);
  useEffect(()=>{
    if(outcome==='pending'||phase!=='connecting')return;
    const timer=setTimeout(()=>{if(leaving.current||finished.current)return;setResult(outcome);setPhase(animate?'acquiring':'complete');},Math.max(0,(animate?1500:0)-(performance.now()-started.current)));
    return()=>clearTimeout(timer);
  },[outcome,animate,phase]);
  useEffect(()=>{
    // The PV has two short empty beats, not a continuous crossfade.
    const next:Partial<Record<Phase,[Phase,number]>>={acquiring:['complete',120],complete:['handoff',animate?1300:250],handoff:['seal',120],seal:['leaving',850]};
    if(phase==='leaving'){const timer=setTimeout(finish,animate?280:0);return()=>clearTimeout(timer);}
    const step=next[phase];if(!step)return;
    const timer=setTimeout(()=>{if(!leaving.current&&!finished.current)setPhase(animate?step[0]:'leaving');},step[1]);
    return()=>clearTimeout(timer);
  },[phase,animate]);
  const leave=()=>{if(!leaving.current){leaving.current=true;setPhase('leaving');}};
  const complete=settlingPhases.has(phase)&&result!=='pending';
  const success=result==='connected'||result==='preview';
  const heading=!complete?'CONNECTING...':success?'Complete!': 'Local Mode';
  const description=!complete?(slow?'连接时间较长，您可以先进入设置。':'正在连接什亭之匣，请稍候。'):
    result==='connected'?'本机工作区已就绪！':result==='preview'?'启动演出预览':result==='error'?'连接暂未完成，可进入设置检查。':'本机工作区已就绪，回复通道待配置。';
  return <section className={`startup-screen ${animate?'':'startup-still'}`} data-phase={phase} data-outcome={outcome} data-success={success} data-skipped={leaving.current} role="dialog" aria-modal="true" aria-label="什亭之匣启动连接" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();leave();}if(event.key==='Tab'){const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));const first=buttons[0],last=buttons[buttons.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}}>
    <div className="startup-sky" aria-hidden="true"/>
    <svg className="startup-grid" aria-hidden="true" width="100%" height="100%">
      <defs><pattern id="startup-grid-cells" width="92" height="92" patternUnits="userSpaceOnUse"><path className="startup-grid-cell" d="M92 0H0V92"/><path className="startup-grid-cross" d="M-4 0H4M0 -4V4M88 0H96M92 -4V4M-4 92H4M0 88V96"/></pattern></defs>
      <rect width="100%" height="100%" fill="url(#startup-grid-cells)"/>
    </svg>
    <svg className="startup-circuits" viewBox="0 0 1080 840" preserveAspectRatio="none" fill="none" aria-hidden="true">
      {Array.from({length:26},(_,i)=>{const x=270+i*21;return <path key={i} d={`M${x} 840V${660-(i%5)*20}l${i<13?28:-28} -28V${580-(i%4)*22}l${i<13?18:-18} -18V${505-(i%6)*14}`}/>;})}
      <path d="M50 540H260l45-45h88m-380 160h241l40-40h78m-210 161h227l36-36h73M1030 550H829l-40-40h-83m361 161H844l-30-30h-87m278 121H789l-30-30h-62"/>
    </svg>
    <div className="startup-triangles" aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i} style={{'--tile':i} as React.CSSProperties}/>)}</div>
    <div className="startup-coordinates" aria-hidden="true">{Array.from({length:18},(_,i)=><span key={i} style={{left:`${12+(i%6)*15}%`,top:`${19+Math.floor(i/6)*29}%`}}>{['00.03','H:01','LINK','08.16','02.00','S.C.'][i%6]}</span>)}</div>
    <div className="startup-header" data-tauri-drag-region><div className="startup-window-controls"><button aria-label="最小化" onClick={()=>{if(native)void getCurrentWindow().minimize();}}><Minus size={16}/></button><button aria-label="收起窗口" onClick={()=>{if(native)void getCurrentWindow().hide();}}><X size={16}/></button></div></div>
    <div className="startup-ring-field"><ScanRings/></div>
    <div className="startup-core" aria-hidden={phase==='acquiring'||phase==='handoff'||phase==='seal'||phase==='leaving'}>
      <div className="startup-portrait-wrap" aria-hidden="true">
        <svg className="startup-halo" viewBox="0 0 100 40" fill="none"><ellipse className="startup-halo-orbit" cx="50" cy="20" rx="35" ry="9" pathLength="100" strokeDasharray="30 3 16 3 30 3 12 3" transform="rotate(17 50 20)"/><g className="startup-halo-complete"><path className="startup-halo-ticks" d="M9 13l-4-2m12 20-4 2m72-4 4 2m-6-20 4-2"/></g></svg>
        <img className="startup-face startup-face-waiting" src={connectingPortrait} alt=""/>
        <img className="startup-face startup-face-ready" src={completePortrait} alt=""/>
      </div>
      <div className="startup-copy" role="status" aria-live="polite"><h1>{heading}</h1><p className="startup-description">{description}</p></div>
    </div>
    <div className="startup-seal" aria-hidden="true"><CouncilSeal/><span>什亭之匣</span><small>SHITTIM CHEST</small></div>
    <div className="startup-transfer-flash" aria-hidden="true"/>
    <footer className="startup-footer"><span className="startup-detail">{complete&&result==='connected'?'PLANA ALIVE / READY':detail}</span><button ref={skip} onClick={leave}>{phase==='connecting'?'直接进入':'进入工作区'}<ChevronRight size={14}/></button></footer>
  </section>;
}
