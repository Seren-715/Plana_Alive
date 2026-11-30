import {useEffect,useRef,useState} from 'react';
import {placeComposer,type Bounds} from './composer-layout';
import {ArrowUp,LoaderCircle,Settings2,X} from 'lucide-react';
import {initialize,on,request,emit,characterChat,showPanel,quitApp,getCurrentWindow,defaultSettings,characterBubble,characterViewport,type Settings} from './native';

type ChatStatus={ready:boolean;busy:boolean;status:string;error:string};
export function Character(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const composer=useRef<HTMLFormElement>(null);
  const [layout,setLayout]=useState(()=>placeComposer({x:0,y:0,width:innerWidth,height:innerHeight},null,340,52));
  const nearRef=useRef(false);
  const receiptTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const pendingId=useRef('');
  const [settings,setSettings]=useState<Settings>(defaultSettings);
  const [error,setError]=useState('正在唤醒普拉娜…');
  const [near,setNear]=useState(false);
  const [focused,setFocused]=useState(false);
  const [collapsed,setCollapsed]=useState(false);
  const [text,setText]=useState('');
  const [pending,setPending]=useState(false);
  const [message,setMessage]=useState('');
  const [chat,setChat]=useState<ChatStatus>({ready:false,busy:false,status:'正在连接…',error:''});
  const [menu,setMenu]=useState<{x:number;y:number}|null>(null);

  useEffect(()=>{
    let disposed=false,renderer:any,state:any,catalog:any,profile:Settings,mouth:any={},idle:any={},idleAt=0,chatBusy=false;
    const off:Array<()=>void>=[];
    const refresh=()=>{
      if(!renderer||!state||!profile||!catalog)return;
      renderer.desktop.configure({...profile,fixedCharacter:'plana'});
      renderer.update({...state,...(profile.idleEnabled&&!chatBusy&&Date.now()-idleAt<6500&&state.speechPhase!=='speaking'&&!state.subtitle?idle:{}),...mouth,character:'plana',zoom:profile.zoom,x:profile.x,y:profile.y},catalog);

    };
    const run=async()=>{
      const script=document.createElement('script');script.src='/vendor/spine-webgl.js';
      await new Promise<void>((resolve,reject)=>{script.onload=()=>resolve();script.onerror=()=>reject(Error('角色运行库加载失败'));document.head.append(script);});
      const rendererModule='/shared/renderer.js';
      const {PresenterRenderer}=await import(/* @vite-ignore */ rendererModule);
      if(disposed)return;
      renderer=new PresenterRenderer(canvas.current,(value:string)=>{if(!disposed)setError(value);});
      profile=(await initialize()).settings;setSettings(profile);
      const listeners=await Promise.all([
        on<any>('character-idle',value=>{idle=value;idleAt=Date.now();refresh();}),
        on<any>('character-state',value=>{if(state&&value.revision<state.revision)return;state=value;refresh();}),
        on<any>('character-mouth',value=>{mouth=value;refresh();}),
        on<any>('character-action',value=>renderer.action(value.action)),
        on<Settings>('settings-changed',value=>{profile=value;setSettings(value);refresh();}),
        on<ChatStatus>('character-chat-status',value=>{chatBusy=value.busy;setChat(value);refresh();}),
        on<{id:string;accepted:boolean;error:string}>('character-chat-receipt',value=>{
          if(value.id!==pendingId.current)return;
          clearTimeout(receiptTimer.current);pendingId.current='';setPending(false);
          if(value.accepted){setText('');setCollapsed(true);setFocused(false);input.current?.blur();setMessage('');}
          else setMessage(value.error||'消息未发送，请重试');
        })
      ]);
      if(disposed){listeners.forEach(fn=>fn());return;}off.push(...listeners);
      await emit('character-status-request',{});
      catalog=await request('/api/catalog');state=await request('/api/state');refresh();
    };
    run().catch(e=>{if(!disposed)setError(String(e instanceof Error?e.message:e));});
    let petting=false;
    const pointer=(event:PointerEvent)=>{
      if(renderer){renderer.desktop.pointer={x:event.clientX,y:event.clientY};if(petting)renderer.desktop.pet('move',event.clientX);}
      let isNear=true;
      try{const r=JSON.parse(canvas.current?.dataset.modelRect||'null');if(r&&!(event.target as Element).closest('[data-character-ui]'))isNear=event.clientX>=r.x-35&&event.clientX<=r.x+r.width+35&&event.clientY>=r.y-35&&event.clientY<=r.y+r.height+35;}catch{}
      nearRef.current=isNear;setNear(isNear);if(!isNear)setCollapsed(false);
    };
    const leave=()=>{if(renderer)renderer.desktop.pointer=null;nearRef.current=false;setNear(false);setCollapsed(false);};
    const drag=(event:PointerEvent)=>{
      if(event.button!==0||!profile||profile.clickThrough||(event.target as Element).closest('[data-character-ui]'))return;
      setMenu(null);
      if(profile.headpat&&canvas.current?.dataset.headRect){
        try{const r=JSON.parse(canvas.current.dataset.headRect);if(event.clientX>=r.x&&event.clientX<=r.x+r.width&&event.clientY>=r.y&&event.clientY<=r.y+r.height){petting=true;canvas.current.setPointerCapture(event.pointerId);renderer.desktop.pet('start',event.clientX);return;}}catch{}
      }
      if(!profile.windowLocked)void getCurrentWindow().startDragging().catch(()=>{});
    };
    let tapStart=0,tapX=0,tapY=0;
    const tap=(event:PointerEvent)=>{tapStart=Date.now();tapX=event.clientX;tapY=event.clientY;};
    const end=(event?:Event)=>{if(petting){petting=false;renderer?.desktop.pet('end');return;}if(event instanceof PointerEvent&&event.type==='pointerup'&&Date.now()-tapStart<350&&Math.hypot(event.clientX-tapX,event.clientY-tapY)<6&&!(event.target as Element).closest('[data-character-ui]')&&profile?.touchVoice&&!profile.clickThrough)void emit('character-touch',{});};
    let syncing=false;
    const positionComposer=(view:Bounds)=>{
      let model=null;try{model=JSON.parse(canvas.current?.dataset.modelRect||'null');}catch{}
      const next=placeComposer(view,model,profile?.dialogWidth??340,composer.current?.offsetHeight||52,profile?.dialogX??0,profile?.dialogY??12);
      if(!disposed)setLayout(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
    };
    const resize=()=>positionComposer({x:0,y:0,width:innerWidth,height:innerHeight});
    window.addEventListener('resize',resize);
    const geometry=setInterval(async()=>{
      if(syncing||disposed)return;
      syncing=true;if(idleAt&&Date.now()-idleAt>=6500){idleAt=0;idle={};refresh();}
      try{positionComposer(await characterViewport());await characterBubble(profile?.subtitlesEnabled?state?.subtitle||'':'',JSON.parse(canvas.current?.dataset.modelRect||'null'),JSON.parse(canvas.current?.dataset.headRect||'null'));}
      catch(e){console.warn('字幕定位失败',e);}finally{syncing=false;}
    },250);
    window.addEventListener('pointermove',pointer);document.documentElement.addEventListener('pointerleave',leave);
    window.addEventListener('pointerdown',tap);window.addEventListener('pointerdown',drag);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);window.addEventListener('blur',end);window.addEventListener('blur',leave);
    return()=>{disposed=true;window.removeEventListener('resize',resize);clearInterval(geometry);clearTimeout(receiptTimer.current);off.forEach(fn=>fn());window.removeEventListener('pointermove',pointer);document.documentElement.removeEventListener('pointerleave',leave);window.removeEventListener('pointerdown',tap);window.removeEventListener('pointerdown',drag);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);window.removeEventListener('blur',end);window.removeEventListener('blur',leave);};
  },[]);

  const canCompose=settings.hoverDialog&&!settings.clickThrough;
  const visible=canCompose&&!collapsed&&!pending&&!chat.busy&&(near||focused||Boolean(text));
  const send=async()=>{
    if(!text.trim()||pending||chat.busy||!chat.ready)return;
    const id=crypto.randomUUID();pendingId.current=id;setPending(true);setMessage('');
    receiptTimer.current=setTimeout(()=>{if(pendingId.current===id){pendingId.current='';setPending(false);setMessage('发送未确认，请重试');}},10000);
    try{await characterChat(id,text);}catch(e){clearTimeout(receiptTimer.current);pendingId.current='';setPending(false);setMessage(String(e));}
  };
  return <div className={`character-surface ${settings.transitionsEnabled?'':'reduce-motion'}`} onContextMenu={event=>{event.preventDefault();setMenu({x:Math.max(8,Math.min(event.clientX,innerWidth-164)),y:Math.max(8,Math.min(event.clientY,innerHeight-142))});}}>
    <canvas ref={canvas} aria-label="普拉娜桌面角色"/>
    {error&&<div className="character-loading">{error}</div>}
    {visible&&<form className="character-composer" ref={composer} style={{...layout,fontSize:settings.dialogFontSize}} data-character-ui onSubmit={e=>{e.preventDefault();void send();}}>
      <input ref={input} aria-label="与普拉娜说话" value={text} maxLength={2000} placeholder="老师，我在听。" onChange={e=>setText(e.target.value)} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();setCollapsed(true);setFocused(false);input.current?.blur();}if(e.key==='Enter'&&e.nativeEvent.isComposing)e.preventDefault();}}/>
      <button type="submit" aria-label="发送消息" disabled={!text.trim()||!chat.ready}><ArrowUp size={17}/></button>
    </form>}
    {(pending||chat.busy||message||chat.error)&&<div className="character-chat-status" data-character-ui role="status">{pending||chat.busy?<LoaderCircle size={12} className="spin"/>:null}<span>{message||chat.error||(pending?'正在发送…':chat.status)}</span>{message||chat.error?<button aria-label="关闭状态提示" onClick={()=>{setMessage('');setChat({...chat,error:''});}}><X size={12}/></button>:null}</div>}
    {menu&&<div className="character-menu" data-character-ui role="menu" style={{left:menu.x,top:menu.y}} onMouseLeave={()=>setMenu(null)}>
      <button role="menuitem" onClick={()=>{setMenu(null);void showPanel();}}><Settings2 size={15}/>打开面板</button>
      <button role="menuitem" onClick={()=>{setMenu(null);void getCurrentWindow().close();}}>隐藏角色</button>
      <button role="menuitem" onClick={()=>void quitApp()}>退出软件</button>
    </div>}
  </div>;
}
