import {TacticalSelect} from './TacticalSelect';
import {useState} from 'react';
import type {Settings,LiveUserRule} from './native';
import {validateLiveUserRules} from '../../public/live-identity.js';
const empty=():LiveUserRule=>({id:crypto.randomUUID(),enabled:true,matchType:'uid',target:'',identity:'',address:''});
export function LiveUserRules({settings,update,notify}:{settings:Settings;update:(s:Partial<Settings>)=>Promise<void>;notify:(s:string)=>void}){
  const rules=settings.liveUserRules||[];
  const [draft,setDraft]=useState<LiveUserRule>(empty),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false);
  async function save(next:LiveUserRule[]){setBusy(true);try{validateLiveUserRules(next);await update({liveUserRules:next});return true;}catch(e){notify(String(e));return false;}finally{setBusy(false);}}
  return <div className="feature-form">
    <p className="feature-status">优先按 UID 精确匹配，昵称匹配可能重名。规则仅对当前发言者生效，不改变弹幕抽取概率；身份和称呼随该条弹幕发送给回复模型。</p>
    {rules.map(rule=><div key={rule.id} className="live-user-rule">
      <div><strong>{rule.matchType==='uid'?'UID':'昵称'}：{rule.target}</strong><span>{rule.enabled?'已启用':'已停用'}</span></div>
      <p>{rule.identity}{rule.address?` · 称呼：${rule.address}`:''}</p>
      <div className="feature-actions"><button className="button" disabled={busy} onClick={()=>{setDraft({...rule});setEditing(true);}}>编辑</button><button className="button" disabled={busy} onClick={()=>void save(rules.map(r=>r.id===rule.id?{...r,enabled:!r.enabled}:r))}>{rule.enabled?'停用':'启用'}</button><button className="button" disabled={busy} onClick={()=>void save(rules.filter(r=>r.id!==rule.id)).then(ok=>{if(ok&&draft.id===rule.id){setDraft(empty());setEditing(false);}})}>删除</button></div>
    </div>)}
    <form className="feature-form" onSubmit={e=>{e.preventDefault();const rule={...draft,target:draft.target.trim(),identity:draft.identity.trim(),address:draft.address.trim()};void save(editing?rules.map(r=>r.id===draft.id?rule:r):[...rules,rule]).then(ok=>{if(ok){setDraft(empty());setEditing(false);notify('弹幕身份规则已保存，下一次回复生效');}});}}>
      <label>匹配方式<TacticalSelect value={draft.matchType} onChange={e=>setDraft({...draft,matchType:e.target.value as 'uid'|'name'})}><option value="uid">B站 UID（推荐）</option><option value="name">昵称完全一致</option></TacticalSelect></label>
      <label>{draft.matchType==='uid'?'B站 UID':'B站昵称'}<input required maxLength={draft.matchType==='uid'?20:80} inputMode={draft.matchType==='uid'?'numeric':'text'} value={draft.target} onChange={e=>setDraft({...draft,target:e.target.value})} placeholder={draft.matchType==='uid'?'个人空间网址中的数字 UID':'输入完整昵称'}/></label>
      <label>身份说明<input required maxLength={200} value={draft.identity} onChange={e=>setDraft({...draft,identity:e.target.value})} placeholder="例如：这位是主播本人，是普拉娜熟悉的老师"/></label>
      <label>专用称呼（可选）<input maxLength={40} value={draft.address} onChange={e=>setDraft({...draft,address:e.target.value})} placeholder="例如：老师、某某同学"/></label>
      <div className="feature-actions"><button type="submit" className="button primary" disabled={busy||(!editing&&rules.length>=50)}>{busy?'保存中…':editing?'保存修改':'添加身份规则'}</button>{editing&&<button type="button" className="button" onClick={()=>{setDraft(empty());setEditing(false);}}>取消编辑</button>}</div>
    </form>
  </div>;
}
