import {defaultPointerEffects,savePointerEffects,usePointerEffects} from './pointer-effects';

export function PointerEffectsSettings(){
  const settings=usePointerEffects();
  return <section className="card palette-card"><div className="card-heading"><h2>鼠标特效</h2></div>
    <p className="feature-status">移动鼠标即可留下光带，无需按住。配色跟随浅色与深色模式，设置自动保存并同步到角色窗口。</p>
    <label className="setting-row"><span>点击光环</span><input type="checkbox" checked={settings.clickEnabled} onChange={e=>savePointerEffects({clickEnabled:e.target.checked})}/></label>
    <label className="color-slider">点击光环大小 · {settings.clickRadius*2} px<input aria-label="点击光环大小" type="range" min={20} max={110} step={2} value={settings.clickRadius} disabled={!settings.clickEnabled} onChange={e=>savePointerEffects({clickRadius:Number(e.target.value)})}/></label>
    <label className="setting-row"><span>鼠标移动拖痕</span><input type="checkbox" checked={settings.trailEnabled} onChange={e=>savePointerEffects({trailEnabled:e.target.checked})}/></label>
    <label className="color-slider">拖痕粗细 · {settings.trailWidth.toFixed(1)} px<input aria-label="拖痕粗细" type="range" min={1} max={8} step={.1} value={settings.trailWidth} disabled={!settings.trailEnabled} onChange={e=>savePointerEffects({trailWidth:Number(e.target.value)})}/></label>
    <label className="color-slider">拖痕停留 · {settings.trailLifetime} ms<input aria-label="拖痕停留" type="range" min={100} max={800} step={25} value={settings.trailLifetime} disabled={!settings.trailEnabled} onChange={e=>savePointerEffects({trailLifetime:Number(e.target.value)})}/></label>
    <button className="text-button" onClick={()=>savePointerEffects(defaultPointerEffects)}>恢复特效默认设置</button>
  </section>;
}
