import {useRef,type PointerEvent} from 'react';

export type PanelTheme={h:number;s:number;v:number;alpha:number;scale:number;glass:boolean;startupAnimation:boolean;mode:'dark'|'light'};
export const defaultPanelTheme:PanelTheme={h:324,s:70,v:78,alpha:1,scale:1,glass:true,startupAnimation:true,mode:'dark'};
export function readPanelTheme():PanelTheme{
  try{const saved=JSON.parse(localStorage.getItem('plana-panel-theme')||'null');if(saved&&[saved.h,saved.s,saved.v,saved.alpha,saved.scale].every(Number.isFinite))return {h:Math.max(0,Math.min(360,saved.h)),s:Math.max(0,Math.min(100,saved.s)),v:Math.max(20,Math.min(100,saved.v)),alpha:Math.max(.4,Math.min(1,saved.alpha)),scale:[.9,1,1.1].includes(saved.scale)?saved.scale:1,glass:saved.glass!==false,startupAnimation:saved.startupAnimation!==false,mode:saved.mode==='light'?'light':'dark'};}catch{/* Invalid preferences use the original Plana palette. */}return defaultPanelTheme;
}
export function themeColor(theme:PanelTheme){
  const c=theme.v/100*theme.s/100,x=c*(1-Math.abs(theme.h/60%2-1)),m=theme.v/100-c;
  const rgb=theme.h<60?[c,x,0]:theme.h<120?[x,c,0]:theme.h<180?[0,c,x]:theme.h<240?[0,x,c]:theme.h<300?[x,0,c]:[c,0,x];
  return '#'+rgb.map(value=>Math.round((value+m)*255).toString(16).padStart(2,'0')).join('');
}
export function PanelAppearance({theme,change}:{theme:PanelTheme;change:(value:PanelTheme)=>void}){
  const area=useRef<HTMLDivElement>(null),color=themeColor(theme);
  const pick=(event:PointerEvent<HTMLDivElement>)=>{const rect=area.current!.getBoundingClientRect();change({...theme,s:Math.round(Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*100),v:Math.round(Math.max(.2,Math.min(1,1-(event.clientY-rect.top)/rect.height))*100)});};
  return <section className="card palette-card"><div className="card-heading"><h2>主题强调色</h2><details className="card-help"><summary aria-label="主题强调色说明">说明</summary><p>默认沿用普拉娜洋红色。选择会同步应用到所有选中态和控件，自动保存在本机。</p></details></div>
    <div className="color-picker-main"><div className="color-sv" ref={area} style={{backgroundColor:`hsl(${theme.h} 100% 50%)`}} onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);pick(event);}} onPointerMove={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))pick(event);}}><i style={{left:`${theme.s}%`,top:`${100-theme.v}%`}}/></div><div className="color-numbers">{(['s','v'] as const).map(key=><label key={key}>{key==='s'?'饱和度':'明度'}<input aria-label={key==='s'?'主题饱和度':'主题明度'} type="number" min={key==='v'?20:0} max={100} value={theme[key]} onChange={event=>change({...theme,[key]:Math.max(key==='v'?20:0,Math.min(100,Number(event.target.value)))})}/></label>)}</div></div>
    <label className="color-slider">色相<input aria-label="主题色相" type="range" min={0} max={360} value={theme.h} onChange={event=>change({...theme,h:Number(event.target.value)})}/></label>
    <label className="color-slider alpha-slider">透明度<input aria-label="强调色透明度" type="range" min={40} max={100} value={theme.alpha*100} onChange={event=>change({...theme,alpha:Number(event.target.value)/100})}/></label>
    <div className="color-values"><span className="color-preview" style={{background:color,opacity:theme.alpha}}/><code>{color.toUpperCase()}</code><span>{Math.round(theme.alpha*100)}%</span><button className="text-button" onClick={()=>change({...defaultPanelTheme,scale:theme.scale,glass:theme.glass,mode:theme.mode})}>恢复洋红</button></div>
  </section>;
}
