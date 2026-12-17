import {useCallback,useEffect,useState} from 'react';
import {Captions, CaptionsOff, Mic, MicOff, Minus, PhoneCall, PhoneOff, RotateCcw, Square, X} from 'lucide-react';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {onSurfaceState,sendToPanel,type SurfaceAction,type SurfaceState} from './VoiceCallSurface';

import {CallModelPortrait} from './CallModelPortrait';
const labels:Record<SurfaceState['phase'],string>={
  idle:'正在连接', opening:'正在连接麦克风', listening:'正在聆听', speaking:'正在聆听',
  recognizing:'正在识别', replying:'正在思考', playing:'正在说话', muted:'麦克风已静音', error:'通话已暂停',
};

function timecode(start:number,now:number){
  const all=start?Math.max(0,Math.floor((now-start)/1000)):0;
  return [Math.floor(all/60),all%60].map(n=>String(n).padStart(2,'0')).join(':');
}

const resizeEdges=['North','NorthEast','East','SouthEast','South','SouthWest','West','NorthWest'] as const;

export function CallWindow({session}:{session:string}){
  const [state,setState]=useState<SurfaceState>();
  const [captions,setCaptions]=useState(true);
  const [now,setNow]=useState(Date.now);
  const act=useCallback((action:SurfaceAction)=>{
    void sendToPanel({session,action}).catch(()=>{if(action==='hangup')void getCurrentWindow().close();});
  },[session]);
  useEffect(()=>{
    let alive=true,timer:ReturnType<typeof setInterval>|undefined;
    const registration=onSurfaceState(next=>{
      if(alive&&next.session===session)setState(next);
    });
    const heartbeat=()=>{setNow(Date.now());act('ready');};
    void registration.then(off=>{
      if(!alive)return;
      heartbeat(); timer=setInterval(heartbeat,1000);
    }).catch(()=>act('hangup'));
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();act('hangup');}};
    window.addEventListener('keydown',key);
    return ()=>{alive=false;clearInterval(timer);void registration.then(off=>off()).catch(()=>{});window.removeEventListener('keydown',key);};
  },[session,act]);

  const phase=state?.phase??'opening', muted=!!state?.muted;
  const failed=phase==='error';
  const canStop=!state?.pending&&['speaking','recognizing','replying','playing'].includes(phase);
  const waiting=phase==='recognizing'&&!!state?.transcript;
  const status=state?.pending?'请在主窗口确认':waiting?'等待提醒播完':phase==='opening'&&state?.since?'正在恢复聆听':labels[phase];
  const message=state?.error||(state?.pending?'麦克风已暂停，确认后继续。':captions&&state?.reply?'普拉娜：'+state.reply:
    captions&&state?.transcript?'老师：'+state.transcript:muted?'取消静音后可以继续说话':phase==='opening'&&!state?.since?'请允许使用麦克风':waiting?'提醒播完后将发送这句话。':phase==='recognizing'?'正在将语音转成文字…':'直接说话，停顿后自动发送');
  const level=Math.max(0,Math.min(1,state?.level??0));
  const stopLabel=failed?'重试':phase==='speaking'?'重新说':waiting?'取消发送':phase==='recognizing'?'取消识别':'打断';

  return <main className="call-surface" data-phase={phase} aria-label="和普拉娜通话">
    <header className="call-title">
      <div data-tauri-drag-region><PhoneCall size={14} aria-hidden="true"/> 语音通话</div>
      <button aria-label={captions?'关闭字幕':'开启字幕'} aria-pressed={captions} title={captions?'关闭字幕':'开启字幕'} onClick={()=>setCaptions(c=>!c)}>
        {captions?<Captions size={18}/>:<CaptionsOff size={18}/>}
      </button>
      <button aria-label="最小化通话窗口" title="最小化，通话继续" onClick={()=>{
        void getCurrentWindow().minimize().catch(()=>{});
      }}><Minus size={18}/></button>
      <button aria-label="挂断并关闭" title="挂断并关闭 (Esc)" onClick={()=>act('hangup')}><X size={18}/></button>
    </header>
    <div className="call-art" data-tauri-drag-region>
      <div className="call-orbit" style={{transform:'scale('+(1+level*.085)+')'}}/>
      <CallModelPortrait playing={phase==='playing'}/>
    </div>
    <section className="call-info" aria-label="通话状态和控制">
    <h1>普拉娜</h1>
    <div className="call-meta">
      <span role="status">{status}</span><i aria-hidden="true"/><time>{timecode(state?.since??0,now)}</time>
    </div>
    <div className="call-meter" aria-hidden="true">
      {[.24,.55,.35,.83,.61,1,.48,.86,.35,.68,.25].map((n,i)=><i key={i} style={{height:(3+n*(phase==='playing'?15:4+level*16))+'px',animationDelay:(-i*.18)+'s'}}/>)}
    </div>
    <p className="call-caption" title={message}>{message}</p>
    <footer className="call-actions">
      <button disabled={!state||failed} aria-pressed={muted} aria-label={muted?'取消静音':'静音'} onClick={()=>act('toggleMute')}>
        <span>{muted?<MicOff/>:<Mic/>}</span>{muted?'取消静音':'静音'}
      </button>
      <button className="end-call" aria-label="挂断" onClick={()=>act('hangup')}><span><PhoneOff/></span>挂断</button>
      <button disabled={!failed&&!canStop} aria-label={stopLabel} onClick={()=>act(failed?'retry':'interrupt')}>
        <span>{failed?<RotateCcw/>:<Square/>}</span>{stopLabel}
      </button>
    </footer>
    </section>
    {resizeEdges.map(edge=><div key={edge} className="call-resize-zone" data-resize-edge={edge} aria-hidden="true" onPointerDown={event=>{
      if(event.button!==0||!event.isPrimary)return;
      event.preventDefault();event.stopPropagation();
      void getCurrentWindow().startResizeDragging(edge).catch(()=>{});
    }}/>)}
  </main>;
}
