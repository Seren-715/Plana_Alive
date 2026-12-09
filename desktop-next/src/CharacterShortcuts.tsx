import {TacticalSelect} from './TacticalSelect';
import {useState} from 'react';
import {ArrowUp,ArrowDown,X} from 'lucide-react';
import catalog from './character-shortcuts.json';
import type {Settings} from './native';

export function CharacterShortcuts({settings,update,notify}:{settings:Settings;update:(patch:Partial<Settings>)=>Promise<void>;notify:(text:string)=>void}){
  const [busy,setBusy]=useState(false);
  const selected=settings.characterShortcuts;
  const [choice,setChoice]=useState('');
  async function save(next:string[]){setBusy(true);try{await update({characterShortcuts:next});}catch(e){notify(String(e));}finally{setBusy(false);}}
  function move(index:number,offset:number){const next=[...selected];[next[index],next[index+offset]]=[next[index+offset],next[index]];void save(next);}
  return <section className="card"><div className="card-heading"><h2>角色右键快捷设置</h2><details className="card-help"><summary aria-label="角色右键快捷设置说明">说明</summary><p>选择常用设置并调整顺序，右键角色即可使用。打开面板、隐藏角色和退出软件始终保留。开启点击穿透后，可从面板关闭穿透以恢复角色鼠标操作。</p></details></div>
    {selected.length===0&&<p className="feature-status">还未添加快捷设置。</p>}
    <div className="shortcut-list">{selected.map((id,index)=><div className="shortcut-row" key={id}><span>{catalog.find(item=>item.id===id)?.label||id}</span><button className="button" disabled={busy||index===0} aria-label={`上移${catalog.find(item=>item.id===id)?.label}`} onClick={()=>move(index,-1)}><ArrowUp size={15}/></button><button className="button" disabled={busy||index===selected.length-1} aria-label={`下移${catalog.find(item=>item.id===id)?.label}`} onClick={()=>move(index,1)}><ArrowDown size={15}/></button><button className="button" disabled={busy} aria-label={`移除${catalog.find(item=>item.id===id)?.label}`} onClick={()=>void save(selected.filter(key=>key!==id))}><X size={15}/></button></div>)}</div>
    <div className="feature-actions"><TacticalSelect aria-label="添加角色快捷设置" value={choice} disabled={busy||selected.length===catalog.length} onChange={e=>setChoice(e.target.value)}><option value="">选择快捷设置…</option>{catalog.filter(item=>!selected.includes(item.id)).map(item=><option value={item.id} key={item.id}>{item.label}</option>)}</TacticalSelect><button className="button" disabled={busy||!choice||selected.includes(choice)} onClick={()=>{void save([...selected,choice]);setChoice('');}}>添加</button></div>
  </section>;
}
