import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const catalog=JSON.parse(await fs.readFile(new URL('../src/error-catalog.json',import.meta.url),'utf8'));
const source=await fs.readFile(new URL('../src/diagnostics.ts',import.meta.url),'utf8');
async function load(invoke){
 globalThis.diagnosticFixture={invoke};globalThis.location={hash:'#character'};
 const bridge='data:text/javascript,'+encodeURIComponent('export const isTauri=()=>true;export const invoke=(...args)=>globalThis.diagnosticFixture.invoke(...args);');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("'./developer-trace'",JSON.stringify('data:text/javascript,export const traceCall=(stage,request,run)=>run();')).replace("'@tauri-apps/api/core'",JSON.stringify(bridge)).replace("'./error-catalog.json'",JSON.stringify('data:text/javascript,'+encodeURIComponent('export default '+JSON.stringify(catalog))));
 return import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64')+'#'+Math.random());
}
test('export waits for pending failure records and excludes raw errors and arguments',async()=>{
 const calls=[];let release;const gate=new Promise(resolve=>release=resolve);
 const api=await load(async(command,args)=>{calls.push({command,args});if(command==='record_diagnostic')await gate;return 'saved.json';});
 const secret='sk-private-key conversation=private text';
 api.recordError('provider_generate',new Error('HTTP 503 '+secret),123.4);
 const exported=api.exportDiagnostics();await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(calls.length,1);assert.equal(calls[0].args.entry.status,503);assert.equal(calls[0].args.entry.elapsedMs,123);
 assert.equal(calls[0].args.entry.surface,'character');assert.ok(!JSON.stringify(calls).includes(secret));
 release();assert.equal(await exported,'saved.json');assert.equal(calls[1].command,'export_diagnostics');
});
test('logging failure does not recurse or prevent offline export',async()=>{
 const calls=[];const api=await load(async command=>{calls.push(command);if(command==='record_diagnostic')throw Error('disk full');return 'saved.json';});
 api.recordError('engine',new Error('network timeout private payload'));
 assert.equal(await api.exportDiagnostics(),'saved.json');assert.deepEqual(calls,['record_diagnostic','export_diagnostics']);
 assert.deepEqual(api.errorMetadata(new DOMException('cancelled','AbortError')),{category:'cancelled'});
 assert.deepEqual(api.errorMetadata('网络连接失败'),{category:'network'});
});

test('blank model content has an actionable diagnosis distinct from HTTP and response structure errors',async()=>{
 const api=await load(async()=>{});
 const error=api.nativeError({code:'PROVIDER_CONTENT_EMPTY'});
 assert.equal(error.code,'PROVIDER_CONTENT_EMPTY');
 assert.match(error.message,/请求成功.*空白/);
 assert.match(error.message,/最多自动重试一次/);
 assert.equal(api.errorMetadata(error).stage,'provider_content');
 assert.notEqual(error.message,api.nativeError({code:'PROVIDER_CONTENT_INVALID'}).message);
});

test('structured native failures retain exact code, stage and HTTP status through UI and engine strings',async()=>{
 const calls=[];const api=await load(async(command,args)=>{calls.push({command,args});return 'saved.json';});
 const error=api.nativeError({code:'SPEECH_HTTP_AUTH_REJECTED',status:401,message:'sk-secret upstream content',hint:'private user path'});
 assert.ok(error instanceof Error);assert.match(error.message,/SPEECH_HTTP_AUTH_REJECTED/);assert.match(error.message,/HTTP 401/);
 assert.match(error.message,/Key/);assert.ok(!error.message.includes('sk-secret'));
 const details=api.errorMetadata(error);assert.equal(details.code,'SPEECH_HTTP_AUTH_REJECTED');assert.equal(details.stage,'speech_response');assert.equal(details.category,'http');assert.equal(details.status,401);
 assert.deepEqual(api.errorMetadata(String(error)),details);
 api.recordError('speech_generate',error,24,'speech');await api.exportDiagnostics();
 assert.equal(calls[0].args.entry.service,'speech');assert.equal(calls[0].args.entry.code,'SPEECH_HTTP_AUTH_REJECTED');assert.ok(!JSON.stringify(calls).includes('sk-secret'));
});
test('configuration and consent failures have distinct actionable reasons without arbitrary native metadata',async()=>{
 const api=await load(async()=>{});
 for(const code of ['SPEECH_URL_MISSING','SPEECH_MODEL_MISSING','SPEECH_VOICE_MISSING','SPEECH_KEY_DECRYPT','SPEECH_CONNECT_FAILED','SPEECH_WAV_INVALID','CAPTURE_CONSENT_DENIED','CAPTURE_BLANK','CAPTURE_TIMEOUT']){
  const error=api.nativeError({code,status:'private-status',stage:'private-stage',message:'private conversation'});
  const details=api.errorMetadata(error);assert.equal(details.code,code);assert.equal(details.stage,catalog[code].stage);assert.equal(details.hint,catalog[code].hint);assert.ok(!JSON.stringify(details).includes('private'));assert.equal(details.status,undefined);
 }
 assert.equal(api.errorMetadata(api.nativeError({code:'UNREGISTERED_SECRET',message:'private'})).code,undefined);
});

test('cloud errors keep HTTP status and an allowlisted route without logging server text',async()=>{
 const calls=[];const api=await load(async(command,args)=>{calls.push({command,args});return 'saved.json';});
 const error=api.nativeError('[CLOUD_HTTP_ERROR] 云端请求失败（HTTP 404）：private upstream text');
 assert.equal(error.status,404);assert.ok(!error.message.includes('private'));
 api.recordError('cloud_request',error,10,undefined,'/api/chat');await api.exportDiagnostics();
 const entry=calls[0].args.entry;assert.equal(entry.status,404);assert.equal(entry.route,'/api/chat');assert.equal(entry.stage,'cloud_response');assert.equal(entry.code,'CLOUD_HTTP_ERROR');
});

test('actual native bridge converts rejected IPC objects and logs the correct service',async()=>{
 const calls=[];
 globalThis.location={hash:''};
 globalThis.diagnosticFixture={invoke:async(command,args)=>{
   calls.push({command,args});
   if(command==='speech_generate')throw {code:'SPEECH_MODEL_MISSING'};
   if(command==='provider_generate')throw {code:'PROVIDER_HTTP_RATE_LIMITED',status:429};
   return 'saved.json';
 }};
 const bridge='data:text/javascript,'+encodeURIComponent('export const isTauri=()=>true;export const invoke=(...args)=>globalThis.diagnosticFixture.invoke(...args);');
 const diagCompiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("'./developer-trace'",JSON.stringify('data:text/javascript,export const traceCall=(stage,request,run)=>run();')).replace("'@tauri-apps/api/core'",JSON.stringify(bridge)).replace("'./error-catalog.json'",JSON.stringify('data:text/javascript,'+encodeURIComponent('export default '+JSON.stringify(catalog))));
 const diagUrl='data:text/javascript;base64,'+Buffer.from(diagCompiled).toString('base64')+'#bridge';
 const nativeSource=await fs.readFile(new URL('../src/native.ts',import.meta.url),'utf8');
 const nativeCompiled=ts.transpileModule(nativeSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("'./developer-trace'",JSON.stringify('data:text/javascript,export const traceCall=(stage,request,run)=>run();')).replace("'@tauri-apps/api/core'",JSON.stringify(bridge)).replace("'./feedback-evidence'",JSON.stringify('data:text/javascript,export const evidenceCall=(stage,request,run)=>run();')).replace("'./diagnostics'",JSON.stringify(diagUrl)).replace("'@tauri-apps/api/event'",JSON.stringify('data:text/javascript,export const emit=async()=>{};export const listen=async()=>()=>{};')).replace("'@tauri-apps/api/window'",JSON.stringify('data:text/javascript,export const getCurrentWindow=()=>({});'));
 const native=await import('data:text/javascript;base64,'+Buffer.from(nativeCompiled).toString('base64'));
 await assert.rejects(native.speechGenerate('private speech text',new AbortController().signal),error=>error instanceof Error&&error.code==='SPEECH_MODEL_MISSING'&&error.message.includes('未填写语音模型'));
 await assert.rejects(native.providerGenerate({model:'private-model'},new AbortController().signal,true),error=>error.status===429&&error.message.includes('HTTP 429'));
 await(await import(diagUrl)).exportDiagnostics();
 const entries=calls.filter(call=>call.command==='record_diagnostic').map(call=>call.args.entry);
 assert.equal(entries.length,2);assert.equal(entries[0].service,'speech');assert.equal(entries[0].code,'SPEECH_MODEL_MISSING');assert.equal(entries[1].service,'vision');assert.equal(entries[1].status,429);
 assert.ok(!JSON.stringify(entries).includes('private'));
});

test('cloud Retry-After survives IPC normalization without retaining upstream text',async()=>{
 const api=await load(async()=>{});const e=api.nativeError('[CLOUD_HTTP_ERROR] HTTP 429 [RETRY_AFTER_SECONDS=540] private server text');
 assert.equal(e.status,429);assert.equal(e.retryAfterSeconds,540);assert.ok(!e.message.includes('private'));assert.equal(api.nativeError(e).retryAfterSeconds,540);
 assert.equal(api.nativeError('[CLOUD_HTTP_ERROR] HTTP 429 [RETRY_AFTER_SECONDS=99999]').retryAfterSeconds,undefined);
});
