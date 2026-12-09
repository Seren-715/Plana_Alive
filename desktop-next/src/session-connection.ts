export type ConnectionMessage={type:'ready'|'phase'|'completed'|'cancelled'|'error';phase?:string;message?:string};
export function connectionMessage(event:MessageEvent,source:Window|null,origin:string,token:string):ConnectionMessage|null{
  const value=event.data;
  if(!source||event.source!==source||event.origin!==origin||!value||value.channel!=='plana-session-connection'||value.token!==token)return null;
  if(!['ready','phase','completed','cancelled','error'].includes(value.type))return null;
  return {type:value.type,phase:typeof value.phase==='string'?value.phase:undefined,message:typeof value.message==='string'?value.message:undefined};
}
export function sessionGreeting(date=new Date()){
  const hour=date.getHours();
  const greeting=hour<5?'夜深了':hour<11?'早上好':hour<13?'中午好':hour<18?'下午好':'晚上好';
  return `${greeting}，老师，我会陪您工作的。`;
}
