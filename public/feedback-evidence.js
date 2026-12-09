// Shared by the desktop and feedback receiver; never execute collected content.
const secretKey=/^(?:authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|.*(?:api[-_]?key|encrypted[-_]?key|password|passwd|secret|credential|access[-_]?token|refresh[-_]?token)|token|session[-_]?id|sessdata|bili_jct|dedeuserid|csrf)$/i;
export function redactEvidence(value,depth=0){
 if(depth>14)return '[嵌套内容已省略]';
 if(typeof value==='string')return value
  .replace(/((?:^|[\r\n])\s*(?:cookie|set-cookie|authorization|proxy-authorization)\s*:\s*)[^\r\n]*/gi,'$1[已隐藏]')
  .replace(/data:[^;\s]+;base64,[A-Za-z0-9+/=]+/gi,'[二进制数据已省略]')
  .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,'Bearer [已隐藏]')
  .replace(/\bsk-[A-Za-z0-9_-]{8,}/g,'[密钥已隐藏]')
  .replace(/((?:authorization|cookie|set-cookie|api[_-]?key|password|passwd|secret|access[_-]?token|refresh[_-]?token|sessdata|bili_jct|dedeuserid|csrf)\s*["']?\s*[:=]\s*["']?)[^\r\n"';&,}\s]+/gi,'$1[已隐藏]')
  .replace(/(https?:\/\/)[^/\s@]+@/gi,'$1[已隐藏]@')
  .replace(/([?&](?:key|token|auth|signature|sig|session|secret|password|api_key|access_token)=)[^&#\s]*/gi,'$1[已隐藏]')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[邮箱已隐藏]')
  .replace(/\b1[3-9]\d{9}\b/g,'[手机号已隐藏]')
  .slice(0,12000)+(value.length>12000?'[长文本已截断]':'');
 if(Array.isArray(value))return value.slice(0,60).map(item=>redactEvidence(item,depth+1));
 if(value&&typeof value==='object'){
  const result=Object.create(null);
  for(const [key,item]of Object.entries(value).slice(0,100)){
   if(secretKey.test(key))result[key]='[已隐藏]';
   else if(/^(?:image|audio|png|frame|image_url|input_audio)$/i.test(key))result[key]='[画面或音频已省略]';
   else result[key]=redactEvidence(item,depth+1);
  }
  return result;
 }
 return typeof value==='number'&&!Number.isFinite(value)?null:value;
}
export function evidenceBytes(value){return new TextEncoder().encode(JSON.stringify(value)).length;}
export function validateFeedbackEvidence(value){
 if(value===undefined||value===null)return null;
 const fail=()=>{throw Object.assign(new Error('敏感诊断附件格式、授权或大小无效'),{status:400});};
 if(!value||typeof value!=='object'||Array.isArray(value)||value.formatVersion!==1||evidenceBytes(value)>480000)fail();
 const allowed=['formatVersion','consent','createdAt','conversation','requests'];
 if(Object.keys(value).some(k=>!allowed.includes(k)))fail();
 const c=value.consent;
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['conversation','requests'].includes(k))||typeof c.conversation!=='boolean'||typeof c.requests!=='boolean'||(!c.conversation&&!c.requests))fail();
 if(typeof value.createdAt!=='string'||!Number.isFinite(Date.parse(value.createdAt)))fail();
 if(!Array.isArray(value.conversation)||value.conversation.length>60||!Array.isArray(value.requests)||value.requests.length>60)fail();
 if(!c.conversation&&value.conversation.length||!c.requests&&value.requests.length)fail();
 for(const row of value.conversation)if(!row||!['user','assistant'].includes(row.role)||typeof row.text!=='string'||Object.keys(row).some(k=>!['role','text'].includes(k)))fail();
 for(const row of value.requests)if(!row||typeof row.stage!=='string'||row.stage.length>80||typeof row.time!=='string'||!Number.isFinite(Date.parse(row.time))||Object.keys(row).some(k=>!['stage','time','data'].includes(k)))fail();
 return JSON.stringify(redactEvidence(value));
}
