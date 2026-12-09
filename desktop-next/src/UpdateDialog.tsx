import {formatBytes} from './auto-update';
import {useEffect,useState} from 'react';
import {ArrowUpRight,Download,LoaderCircle,X} from 'lucide-react';
import {cancelUpdate,installUpdate,on} from './native';
type Progress={phase:string;received:number;total:number;percent:number};
const phases:Record<string,string>={checking:'确认最新版本…',downloading:'正在下载',verifying:'正在校验更新包…',patching:'正在合成新版程序…',launching:'正在启动新版…'};
const size=formatBytes;
export function UpdateDialog({release,onClose,busy}:{release:any;onClose:()=>void;busy:boolean}){
 const [progress,setProgress]=useState<Progress>();const [running,setRunning]=useState(false);const [error,setError]=useState('');
 useEffect(()=>{let disposed=false;let off:(()=>void)|undefined;void on<Progress>('update-progress',p=>setProgress(p)).then(fn=>{if(disposed)fn();else off=fn;});return()=>{disposed=true;off?.();};},[]);
 async function download(mode:'patch'|'full'){
  setRunning(true);setError('');setProgress({phase:'checking',received:0,total:0,percent:0});
  try{await installUpdate(release.version,mode);}catch(e){setError(String(e));setRunning(false);setProgress(undefined);}
 }
 const announcement=release.announcement;
 return <div className="modal-shade update-shade"><section className="feature-modal update-dialog" role="dialog" aria-modal="true" aria-labelledby="update-heading">
  <div className="update-heading"><div><span className="tiny-label">PLANA ALIVE · PRE-RELEASE</span><h2 id="update-heading">{release.available?'普拉娜，有新的变化。':announcement?.title||'公告与更新'}</h2></div><button className="icon-button" disabled={running} aria-label="关闭更新窗口" onClick={onClose}><X size={18}/></button></div>
  {release.available&&<><p className="update-version">{release.currentVersion}<ArrowUpRight size={16}/><strong>{release.version}</strong></p><p className="announcement-copy">{release.notes||'体验改进与问题修复。'}</p></>}
  {announcement?.body&&<div className="update-announcement">{release.available&&<h3>{announcement.title}</h3>}<p className="announcement-copy">{announcement.body}</p></div>}
  {progress&&<div className="update-progress" role="status" aria-live="polite"><div><span><LoaderCircle size={14} className="spin"/>{phases[progress.phase]||progress.phase}</span><strong>{progress.phase==='downloading'?`${progress.percent}%`:''}</strong></div><progress max={100} value={progress.percent}/>{progress.total>0&&<small>{size(progress.received)} / {size(progress.total)}</small>}</div>}
  {error&&<p className="update-error" role="alert">{error}</p>}
  {release.available&&<p className="update-footnote">大小按实际下载文件计算，单位为 MiB（1 MiB = 1,048,576 字节）。下载并校验完成后自动启动新版，同时更新开机启动项。设置与 API 通道会保留。</p>}
  {busy&&!running&&release.available&&<p className="feature-status">当前对话结束后即可更新。</p>}
  <div className="feature-actions">
   {running?<button className="button" disabled={progress?.phase==='launching'} onClick={()=>void cancelUpdate().catch(e=>setError(String(e)))}>取消下载</button>:<button className="button" autoFocus onClick={onClose}>{release.available?'稍后再说':'知道了'}</button>}
   {!running&&release.available&&<><button className={`button ${release.patchAvailable?'':'primary'}`} title={`${release.size} 字节`} disabled={busy} onClick={()=>void download('full')}><Download size={15}/>完整安装包 · {size(release.size)}</button>{release.patchAvailable&&<button className="button primary" title={`${release.patchSize} 字节`} disabled={busy} onClick={()=>void download('patch')}><Download size={15}/>增量补丁 · {size(release.patchSize)}</button>}</>}
  </div>
 </section></div>;
}
