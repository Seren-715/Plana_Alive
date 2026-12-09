import {invoke, isTauri} from '@tauri-apps/api/core';
import catalog from './error-catalog.json';
type Description={stage:string;category:string;message:string;hint:string};
const errors:Record<string,Description>=catalog;
function knownCode(error:unknown):string|undefined{
  const value=error&&typeof error==='object'?(error as {code?:unknown}).code:undefined;
  const code=typeof value==='string'?value:(error instanceof Error?error.message:String(error)).match(/\[([A-Z][A-Z0-9_]{1,63})\]/)?.[1];
  return code&&Object.hasOwn(errors,code)?code:undefined;
}
function retryDelay(error:unknown):number|undefined{
  const raw=error&&typeof error==='object'?(error as {retryAfterSeconds?:unknown}).retryAfterSeconds:undefined;
  const tag=(error instanceof Error?error.message:String(error)).match(/\[RETRY_AFTER_SECONDS=(\d{1,5})\]/)?.[1];
  const value=typeof raw==='number'?raw:tag?Number(tag):undefined;
  return typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=86400?value:undefined;
}
export function nativeError(error:unknown):Error{
  const code=knownCode(error);
  if(!code)return error instanceof Error?error:new Error(String(error));
  const description=errors[code];
  const rawStatus=error&&typeof error==='object'?(error as {status?:unknown}).status:undefined;
  const parsedStatus=(error instanceof Error?error.message:String(error)).match(/HTTP\s+(\d{3})/)?.[1];
  const candidate=typeof rawStatus==='number'?rawStatus:parsedStatus?Number(parsedStatus):undefined;
  const status=typeof candidate==='number'&&Number.isInteger(candidate)&&candidate>=100&&candidate<=599?candidate:undefined;
  return Object.assign(new Error('['+code+'] '+description.message+(status?'（HTTP '+status+'）':'')+'。'+description.hint),{code,...(status?{status}:{}),...(retryDelay(error)?{retryAfterSeconds:retryDelay(error)}:{})});
}

// Descriptions come from the local catalog; never log upstream messages or arguments.
export function errorMetadata(error:unknown){
  const code=knownCode(error);
  if(code){
    const candidate=error&&typeof error==='object'?(error as {status?:unknown}).status:undefined;
    const parsed=(error instanceof Error?error.message:String(error)).match(/HTTP\s+(\d{3})/)?.[1];
    const status=typeof candidate==='number'?candidate:parsed?Number(parsed):undefined;
    return {code,...errors[code],...(typeof status==='number'&&Number.isInteger(status)&&status>=100&&status<=599?{status}:{})};
  }
  const message=error instanceof Error?error.message:String(error);
  const category=/abort|cancel|取消/i.test(message)?'cancelled':/timeout|timed out|超时/i.test(message)?'timeout':/fetch|network|connect|连接|网络/i.test(message)?'network':/json|parse|解析|格式/i.test(message)?'format':/audio|play|音频|播放/i.test(message)?'audio':'unknown';
  const status=message.match(/(?:HTTP(?:\s+status)?|status(?:\s+code)?)\s*[:=]?\s*([45]\d{2})\b/i)?.[1];
  return {category,...(status?{status:Number(status)}:{})};
}
let pending=Promise.resolve();let queued=0;
export function recordDiagnostic(event:string,source:string,details:Record<string,unknown>={}){
  if(!isTauri()||queued>=100)return;
  queued++;
  pending=pending.then(()=>invoke('record_diagnostic',{entry:{event,source,surface:location.hash==='#character'?'character':location.hash==='#bubble'?'bubble':'panel',...details}})).then(()=>{},()=>{}).finally(()=>{queued--;});
}
export function recordError(source:string,error:unknown,elapsedMs?:number,service?:string,route?:unknown){recordDiagnostic('error',source,{...errorMetadata(error),...(service?{service}:{}),...(typeof route==='string'?{route}:{}),...(elapsedMs===undefined?{}:{elapsedMs:Math.round(elapsedMs)})});}
export async function exportDiagnostics(evidence?:unknown){await pending;return invoke<string>('export_diagnostics',evidence?{evidence}:undefined);}
export function installDiagnostics(){
  window.addEventListener('error',event=>recordDiagnostic('error','window',{...errorMetadata(event.error??event.message),line:event.lineno,column:event.colno}));
  window.addEventListener('unhandledrejection',event=>recordError('promise',event.reason));
  recordDiagnostic('ready','window');
}

export async function recentDiagnostics(){await pending;return invoke('recent_diagnostics');}
