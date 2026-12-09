export type TraceEntry={id:string;chain:string;time:string;stage:string;state:'started'|'completed'|'failed'|'event';elapsedMs?:number;request?:unknown;response?:unknown};
let enabled=false,generation=0,chain='';let entries:TraceEntry[]=[];let bytes=0;
const subscribers=new Set<()=>void>();
const sensitive=/^(?:authorization|proxy-authorization|cookie|set-cookie|(?:x[-_])?api[_-]?key|encrypted[_-]?key|password|(?:client[_-])?secret|access[_-]?token|refresh[_-]?token|token|credential)$/i;
export function redact(value:unknown,depth=0):unknown{
  if(depth>24)return '[嵌套过深]';
  if(typeof value==='string')return value.replace(/data:(?:image|audio)\/[^;\s]+;base64,[a-zA-Z0-9+/=]+/g,'[二进制数据已省略]').replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,'Bearer [已隐藏]').replace(/\bsk-[A-Za-z0-9_-]{8,}/g,'[密钥已隐藏]').replace(/((?:api[_-]?key|password|secret|access[_-]?token|refresh[_-]?token)\s*[=:]\s*["']?)[^\s"',;}]+/gi,'$1[已隐藏]');
  if(Array.isArray(value))return value.map(item=>redact(item,depth+1));
  if(value&&typeof value==='object'){const result:Record<string,unknown>={};for(const [key,item]of Object.entries(value)){result[key]=sensitive.test(key)?'[已隐藏]':/^(audio|image|png|frame)$/i.test(key)&&typeof item==='string'?`[二进制数据 ${item.length} 字符]`:redact(item,depth+1);}return result;}
  return value;
}
function publish(){for(const fn of subscribers)fn();}
function add(entry:TraceEntry){if(!enabled)return;const safe=redact(entry) as TraceEntry;const size=JSON.stringify(safe).length;if(size>2*1024*1024){safe.request='[内容超过单条 2 MiB 限制]';safe.response='[内容超过单条 2 MiB 限制]';}entries=[...entries,safe];bytes+=JSON.stringify(safe).length;while(entries.length>300||bytes>8*1024*1024){bytes-=JSON.stringify(entries[0]).length;entries=entries.slice(1);}publish();}
export const subscribeTrace=(fn:()=>void)=>{subscribers.add(fn);return()=>{subscribers.delete(fn);};};
export const readTrace=()=>entries;
export function clearTrace(){generation++;entries=[];bytes=0;publish();}
export function enableTrace(value:boolean){if(enabled===value)return;enabled=value;chain='';clearTrace();}
export function beginChain(label:string,input?:unknown){const id=crypto.randomUUID();chain=id;traceEvent(label,input);return id;}
export function endChain(id:string){if(chain===id)chain='';}
export function traceEvent(stage:string,response?:unknown){add({id:crypto.randomUUID(),chain:chain||'background',time:new Date().toISOString(),stage,state:'event',response});}
export async function traceCall<T>(stage:string,request:unknown,run:()=>Promise<T>):Promise<T>{
  if(!enabled)return run();
  const id=crypto.randomUUID(),parent=chain||id,epoch=generation,start=performance.now();
  add({id,chain:parent,time:new Date().toISOString(),stage,state:'started',request});
  try{const response=await run();if(enabled&&epoch===generation)add({id,chain:parent,time:new Date().toISOString(),stage,state:'completed',elapsedMs:Math.round(performance.now()-start),response});return response;}
  catch(error){if(enabled&&epoch===generation)add({id,chain:parent,time:new Date().toISOString(),stage,state:'failed',elapsedMs:Math.round(performance.now()-start),response:error instanceof Error?error.message:String(error)});throw error;}
}
