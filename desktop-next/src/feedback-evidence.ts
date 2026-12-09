import {redactEvidence,evidenceBytes} from '../../public/feedback-evidence.js';
export type EvidenceRow={stage:string;time:string;data:unknown};
let enabled=false,epoch=0,expiresAt=0;let rows:EvidenceRow[]=[];
const listeners=new Set<()=>void>();
export const subscribeEvidence=(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};};
export const readEvidence=()=>rows;
const publish=()=>listeners.forEach(fn=>fn());
export function setEvidenceRecording(value:boolean){enabled=value;epoch++;expiresAt=value?Date.now()+15*60*1000:0;rows=[];publish();}
export function evidenceRecording(){if(enabled&&Date.now()>=expiresAt){setEvidenceRecording(false);}return enabled;}
export function recordEvidence(stage:string,data:unknown){
 if(!evidenceRecording())return;
 let safe=redactEvidence(data);
 if(evidenceBytes(safe)>60000)safe={truncated:true,excerpt:JSON.stringify(safe).slice(0,18000)};
 rows=[...rows,{stage:stage.slice(0,80),time:new Date().toISOString(),data:safe}];
 while(rows.length>60||evidenceBytes(rows)>320000)rows=rows.slice(1);
 publish();
}
export async function evidenceCall<T>(stage:string,request:unknown,run:()=>Promise<T>):Promise<T>{
 if(!evidenceRecording())return run();
 const current=epoch;recordEvidence(stage+'_request',request);
 try{const result=await run();if(current===epoch)recordEvidence(stage+'_response',result);return result;}
 catch(error){if(current===epoch)recordEvidence(stage+'_error',error instanceof Error?{message:error.message}:error);throw error;}
}
export function buildEvidence(consent:{conversation:boolean;requests:boolean},messages:Array<{role:'user'|'assistant';text:string}>){
 const conversation=consent.conversation?redactEvidence(messages.slice(-60).map(({role,text})=>({role,text}))):[];
 const requests=consent.requests?[...rows]:[];
 const value={formatVersion:1,consent:{...consent},createdAt:new Date().toISOString(),conversation,requests};
 while(evidenceBytes(value)>450000&&(conversation.length||requests.length)){if(conversation.length)conversation.shift();else requests.shift();}
 return value;
}
