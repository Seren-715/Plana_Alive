const token=new URLSearchParams(location.search).get('session');
export const embedded=Boolean(token&&window.parent!==window);
let finished=false;
export function send(type,details={}){
  if(embedded)window.parent.postMessage({channel:'plana-session-connection',token,type,...details},location.origin);
}
export function finish(){if(!finished){finished=true;send('completed');}}
export function cancel(){if(!finished){finished=true;send('cancelled');}}
