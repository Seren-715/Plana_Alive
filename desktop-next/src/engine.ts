import {beginChain,endChain,traceEvent} from './developer-trace';
import {recordDiagnostic,recordError,errorMetadata} from './diagnostics';
import {Companion,type Approval} from './companion';
import {request,emit,on,setSessionConsent,type Settings,defaultSettings} from './native';
export type Message={id:number;role:'user'|'assistant';text:string};
export type Snapshot={updating?:boolean;updateStatus?:string;sessionAutoApprove?:boolean;ready:boolean;busy:boolean;status:string;messages:Message[];error:string;model:string;awareness?:any;live?:any;approval?:Approval;mode?:string;visionStatus?:string;release?:any};
export class ChatEngine{
  snapshot:Snapshot={ready:false,busy:false,status:'正在准备本地角色…',messages:[],error:'',model:''};
  settings:Settings=defaultSettings;
  services=new Companion(this);
  mode="chat";
  private events:any[]=[];private offs:Array<()=>void>=[];private voiceIndex=0;
  private subscribers=new Set<()=>void>();private conversation:any;private audio:any;private lifetime:any;private mouth:any;
  private state:any;private objectURL?:string;private player=new Audio();private id=0;private loading?:Promise<void>;
  subscribe=(callback:()=>void)=>{this.subscribers.add(callback);return()=>{this.subscribers.delete(callback);};};
  read=()=>this.snapshot;
  update(patch:Partial<Snapshot>){if(patch.error&&patch.error!==this.snapshot.error)recordError('engine',patch.error);this.snapshot={...this.snapshot,...patch};this.subscribers.forEach(fn=>fn());}
  modules(name:string){return import(/* @vite-ignore */ `/shared/${name}.js`);}
  start(){return this.loading??=this.boot().catch(error=>{this.update({error:String(error instanceof Error?error.message:error),ready:false,status:'连接未完成'});}).finally(()=>{this.loading=undefined;});}
  async boot(){
    this.update({status:'正在准备本地角色…',error:''});
    if(!this.conversation){
      const [{Conversation,startPlayback},{AudioDriver},{ReplyLifetime},{SpeechMouth}]=await Promise.all(['conversation','audio','reply-lifetime','speech-performance'].map(name=>this.modules(name)));
      this.mouth=new SpeechMouth();
      this.lifetime=new ReplyLifetime({readState:()=>this.state,pose:(value:any,signal:AbortSignal)=>this.pose(value,signal),timing:()=>({silentMaxMs:this.settings.subtitleSilentSeconds*1000,audioTailMs:this.settings.subtitleTailSeconds*1000}),onError:(error:Error)=>this.update({error:error.message})});
      this.audio=new AudioDriver({mouth:(amount:number,features:any)=>{if(this.state?.mouthMode==='auto')void emit('character-mouth',this.mouth.sample(this.state,amount,features,performance.now())).catch(()=>{});},meter:()=>{},status:()=>{}});
      this.conversation=new Conversation({request:(route:string,body:any,signal:AbortSignal)=>route==='/api/chat'?this.services.chat(body,signal):route==='/api/tts'?this.services.speech(body.text,signal):request(route,body,signal),prepare:()=>this.audio.ensureContext(),stop:()=>this.stop(),
        begin:(voice:boolean)=>{if(voice)this.lifetime.expectAudio();},failed:()=>this.lifetime.audioEnded(),
        status:(status:string)=>this.update({status,...(/失败|无法|超时/.test(status)?{error:status}:{})}),
        reply:(user:string,text:string)=>{const additions:Message[]=[{id:++this.id,role:'user',text:user},{id:++this.id,role:'assistant',text}];this.update({messages:[...this.snapshot.messages,...additions].slice(-60)});},
        pose:(value:any,signal:AbortSignal)=>this.pose(value,signal),
        play:async(value:{audio:string},signal:AbortSignal,onStarted:()=>Promise<void>,waitForEnd:boolean)=>{
          if(this.objectURL)URL.revokeObjectURL(this.objectURL);
          this.objectURL=URL.createObjectURL(new Blob([Uint8Array.from(atob(value.audio),c=>c.charCodeAt(0))],{type:'audio/wav'}));
          this.player.src=this.objectURL;await this.audio.file(this.player);signal.throwIfAborted();
          await startPlayback(this.player,signal,async()=>{this.lifetime.audioStarted();await onStarted();},waitForEnd);
          this.audio.stop();this.lifetime.audioEnded();
        }});
      this.offs.push(await on<any>('character-state',state=>this.observe(state)),await on('character-touch',()=>void this.touchVoice()));
      this.offs.push(await on<Settings>('settings-changed',settings=>{const previous=this.settings;this.settings=settings;this.services.settingsChanged(previous);}));
    }
    await this.services.start();
    // Native local state also lets the character start while the server is unavailable.
    this.observe(await request('/api/state'));
    // Character state and actions are local; no cloud event polling.
    await this.refreshChannel();
    this.diagnostic('session_ready',{});
  }
  async refreshChannel(){
    const custom=this.services.provider?.channel==='custom';
    const config=custom?{}:await request('/api/inference/config');
    const ready=custom?this.services.provider?.ready:config.chatReady;
    this.update({ready:!!ready,status:ready?'我在这里，老师。':'请检查回复通道设置',model:custom?this.services.provider?.model||'':config.chat?.model||'服务端自动路由',error:''});
  }
  history(){return this.conversation?.histories?.plana?.slice(-20)||[];}
  diagnostic(event:string,details:any){
    traceEvent(event,details);
    const metadata:Record<string,unknown>={...(typeof details.ok==='boolean'?{status:details.ok?200:500}:{}),...(details.error!==undefined||details.message?errorMetadata(details.error??details.message):{})};
    for(const key of ['traceId','service','channel','route','status','captureMethod','responseChars','summaryChars','visualCount','visualIncluded','promptVerified','promptChars'])if(details[key]!==undefined)metadata[key]=details[key];
    recordDiagnostic('engine',event,metadata);this.events.push({time:Date.now(),event,details:metadata});this.events=this.events.slice(-120);
  }
  diagnostics(){return JSON.stringify({events:this.events});}
  sessionConsentChanged(enabled:boolean){
    const previous=!!this.snapshot.sessionAutoApprove;
    if(previous===enabled)return;
    this.update({sessionAutoApprove:enabled});
    this.services.permissionsChanged(enabled);
    if(enabled)this.snapshot.approval?.resolve(true);
  }
  async setSessionAutoApprove(enabled:boolean){this.sessionConsentChanged(await setSessionConsent(enabled));}
  approve(title:string,target:string,signal:AbortSignal):Promise<boolean>{
    if(signal.aborted)return Promise.resolve(false);
    if(this.snapshot.sessionAutoApprove)return Promise.resolve(true);
    return new Promise(resolve=>{const abort=()=>finish(false);const finish=(allowed:boolean)=>{signal.removeEventListener('abort',abort);this.update({approval:undefined});resolve(allowed);};signal.addEventListener('abort',abort,{once:true});if(signal.aborted){finish(false);return;}this.update({approval:{title,target,resolve:finish}});void emit('panel-attention',{});});
  }

  observe(state:any){if(this.state&&state.revision<this.state.revision)return;this.lifetime?.observe(this.state,state);this.state=state;}
  async pose(value:any,signal?:AbortSignal){if(value.expression&&!value.emotion)value={...value,emotion:'custom'};if(value.emotion&&value.emotion!=='custom'){const {emotionPatch}=await this.modules('emotions');value={...emotionPatch('plana',value.emotion,value.intensity??.5),...value};}this.observe(await request('/api/control',value,signal));if(value.subtitle)this.lifetime.refreshSubtitle();}
  async perform(text:string,chat=true,voice=this.settings.chatVoice,options:any={}){
    const chain=beginChain('开始处理',{text,chat,voice});try{await this.conversation.run(text,'plana',chat,voice,options);}finally{traceEvent('处理结束');endChain(chain);}
  }
  async send(text:string){
    if(!text.trim()||this.snapshot.busy||!this.snapshot.ready)return;
    this.services.cancel();this.services.userMessage(text.trim());
    this.update({busy:true,error:''});
    try{if(this.mode==='subtitle'){this.stop();await this.pose({subtitle:text.trim(),mouthMode:'auto',mouth:0});this.update({status:'字幕已显示'});}else await this.perform(text.trim(),this.mode==='chat',this.mode==='voice'||this.settings.chatVoice);}
    catch(error){this.update({error:String(error)});}
    finally{this.update({busy:false});}
  }
  async touchVoice(){
    if(!this.settings.touchVoice||this.snapshot.busy||!this.conversation)return;
    const lines=[['老师可以在这里处理各种各样的工作。','03'],['老师，请选择您需要执行的工作。','03'],['这些是需要解决的工作。那就拜托您了。','03'],['混乱，该行动无法理解。请不要戳我，会出现故障。','13'],['我明白了。老师现在无事可做，很无聊。','12']];
    const index=this.voiceIndex++%lines.length;this.stop();this.update({busy:true,error:''});
    try{const controller=new AbortController();this.conversation.controller=controller;await this.audio.ensureContext();this.lifetime.expectAudio();this.player.src=`/voices/np0035_work_talk_${index+1}.ogg`;await this.audio.file(this.player);const {startPlayback}=await this.modules('conversation');await startPlayback(this.player,controller.signal,async()=>{this.lifetime.audioStarted();await this.pose({mouthMode:'auto',expression:lines[index][1],subtitle:lines[index][0]},controller.signal);},true);this.lifetime.audioEnded();this.update({status:'播放结束'});}catch(e){this.lifetime.audioEnded();if(!(e instanceof DOMException&&e.name==='AbortError'))this.update({error:String(e)});}finally{this.audio.stop();this.conversation.controller=null;this.update({busy:false});}
  }
  stop(){this.conversation?.cancel();this.lifetime?.cancel();this.lifetime?.audioEnded();this.mouth?.reset();this.player.pause();this.audio?.stop();}
  async stopAndReset(){this.services.cancel();this.stop();try{await request('/api/action',{action:'stop'});}catch(error){this.update({error:String(error)});}}
  clear(){this.services.cancel();this.stop();this.conversation?.clear();this.update({messages:[],busy:false,status:'老师，想聊点什么？'});}
  dispose(){this.services.dispose();this.offs.forEach(fn=>fn());this.stop();this.audio?.dispose();if(this.objectURL)URL.revokeObjectURL(this.objectURL);}
}
