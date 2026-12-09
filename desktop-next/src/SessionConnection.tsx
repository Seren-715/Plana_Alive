import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Fingerprint,Radio,X} from 'lucide-react';
import {connectionMessage} from './session-connection';
import './session-connection.css';

type Props={onComplete:()=>Promise<void>;onCancel:()=>void};
export function SessionConnection({onComplete,onCancel}:Props){
  const [token]=useState(()=>crypto.randomUUID());
  const [phase,setPhase]=useState('loading');
  const [closing,setClosing]=useState(false);
  const [error,setError]=useState('');
  const frame=useRef<HTMLIFrameElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const callbacks=useRef({onComplete,onCancel});callbacks.current={onComplete,onCancel};
  const closeRef=useRef<(success:boolean)=>void>(()=>{});
  useEffect(()=>{
    let disposed=false,finishing=false,heardSpeech=false,timer:ReturnType<typeof setTimeout>|undefined;
    const previous=document.activeElement as HTMLElement|null;
    const root=document.documentElement;
    const previousConnection=root.dataset.sessionConnection;
    root.dataset.sessionConnection='active';
    const shell=document.querySelector<HTMLElement>('.app-shell');
    const wasInert=shell?.inert??false;if(shell)shell.inert=true;
    closeButton.current?.focus();
    const close=(success:boolean)=>{
      if(finishing||disposed)return;finishing=true;setClosing(true);
      // The audio has ended before a successful exit starts. Keep the
      // permission off throughout the exit animation as well.
      timer=setTimeout(async()=>{
        if(disposed)return;
        if(success)await callbacks.current.onComplete();
        else callbacks.current.onCancel();
      },matchMedia('(prefers-reduced-motion: reduce)').matches?0:340);
    };
    closeRef.current=close;
    const receive=(event:MessageEvent)=>{
      const message=connectionMessage(event,frame.current?.contentWindow??null,location.origin,token);
      if(!message||finishing||disposed)return;
      if(message.type==='ready')setPhase('idle');
      if(message.type==='phase'){
        const next=message.phase??'idle';if(next==='speaking')heardSpeech=true;setPhase(next);
      }
      if(message.type==='error'){setError('连接画面加载失败，请关闭后重试。');setPhase('error');}
      if(message.type==='cancelled')close(false);
      if(message.type==='completed'&&heardSpeech)close(true);
    };
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();close(false);}
      if(event.key==='Tab'){
        const first=closeButton.current,last=frame.current;
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    window.addEventListener('message',receive);document.addEventListener('keydown',key);
    return()=>{
      disposed=true;clearTimeout(timer);window.removeEventListener('message',receive);document.removeEventListener('keydown',key);
      if(shell)shell.inert=wasInert;
      if(previousConnection===undefined)delete root.dataset.sessionConnection;
      else root.dataset.sessionConnection=previousConnection;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[token]);
  const status=closing?'连接完成':phase==='loading'?'正在建立画面连接':phase==='holding'?'正在确认，请保持按住指尖':phase==='speaking'||phase==='success'?'身份已确认，正在聆听普拉娜':phase==='error'?'连接未完成':'长按普拉娜的指尖 3.3 秒，确认本次授权';
  return createPortal(<div className={`session-connection-overlay ${closing?'is-closing':''}`}>
    <section className="session-connection" role="dialog" aria-modal="true" aria-labelledby="session-connection-title" aria-describedby="session-connection-description">
      <header className="session-connection-header"><div><Radio size={16}/><span id="session-connection-title">正在与普拉娜连接</span><small>SHITTIM CHEST / LIVE LINK</small></div><button ref={closeButton} type="button" aria-label="取消连接授权" title="取消，本次授权保持关闭" onClick={()=>closeRef.current(false)}><X size={17}/></button></header>
      <div className="session-connection-feed">
        <iframe ref={frame} src={`/session-connection/index.html?session=${encodeURIComponent(token)}`} title="普拉娜指尖确认动画" allow="autoplay" onError={()=>setError('连接画面加载失败，请关闭后重试。')}/>
        <div className="session-feed-grid" aria-hidden="true"/><div className="session-feed-scan" aria-hidden="true"/><i className="session-feed-corner top-left" aria-hidden="true"/><i className="session-feed-corner top-right" aria-hidden="true"/><i className="session-feed-corner bottom-left" aria-hidden="true"/><i className="session-feed-corner bottom-right" aria-hidden="true"/>
        {phase==='loading'&&<div className="session-feed-loading"><Radio size={24}/><span>正在同步画面</span><i/></div>}
        <span className="session-feed-label" aria-hidden="true">PLANA · SECURE CONNECTION</span>
      </div>
      <footer className="session-connection-footer"><Fingerprint size={20}/><div><p role="status" aria-live="polite">{error||status}</p><small id="session-connection-description">语音播放完毕后开启本次运行授权；关闭窗口或按 Esc 可取消。</small></div><span aria-hidden="true">{phase==='speaking'?'VOICE / ON':'LINK / 01'}</span></footer>
    </section>
  </div>,document.body);
}
