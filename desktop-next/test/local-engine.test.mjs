import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
import {emotionPatch} from '../../public/emotions.js';
globalThis.Audio=class{pause(){}};
const native='data:text/javascript,'+encodeURIComponent(`export const defaultSettings={subtitleSilentSeconds:6,subtitleTailSeconds:1};export const request=(...args)=>globalThis.engineFixture.request(...args);export const on=async()=>()=>{};export const emit=async()=>{};export const setSessionConsent=async enabled=>enabled;`);
const companion='data:text/javascript,'+encodeURIComponent(`export class Companion {provider={channel:'custom',ready:true,model:'local-test'};async start(){}permissionsChanged(){}}`);
const source=await fs.readFile(new URL('../src/engine.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("'./developer-trace'",JSON.stringify('data:text/javascript,export const traceEvent=()=>{};export const beginChain=()=>"fixture";export const endChain=()=>{};')).replace("'./diagnostics'",JSON.stringify('data:text/javascript,'+encodeURIComponent('export const recordDiagnostic=(...a)=>globalThis.engineFixture?.diagnostic?.(...a);export const recordError=()=>{};export const errorMetadata=()=>({category:"unknown"});'))).replace("'./native'",JSON.stringify(native)).replace("'./companion'",JSON.stringify(companion));
const {ChatEngine}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));

test('engine keeps pipeline correlation and counts without retaining model content',()=>{
 const records=[];globalThis.engineFixture={diagnostic:(...args)=>records.push(args)};
 const engine=new ChatEngine();engine.diagnostic('text_request',{traceId:'abc123',service:'text',channel:'custom',visualIncluded:true,promptVerified:true,visualCount:1,promptChars:4000,summary:'private summary',messages:['private text'],error:new Error('private upstream text')});
 assert.equal(records[0][2].traceId,'abc123');assert.equal(records[0][2].promptVerified,true);assert.equal(records[0][2].visualCount,1);
 assert.ok(!JSON.stringify(records).includes('private'));assert.ok(!engine.diagnostics().includes('private'));
});
test('configured custom channel boots and controls expressions without cloud config or SSE',async()=>{
 const requests=[];globalThis.engineFixture={request:async(route,body)=>{requests.push({route,body});if(!['/api/state','/api/control'].includes(route))throw Error('cloud unavailable');return {revision:requests.length,...body};}};
 const engine=new ChatEngine();engine.modules=async name=>({conversation:{Conversation:class{}},audio:{AudioDriver:class{}},'reply-lifetime':{ReplyLifetime:class{observe(){}}},'speech-performance':{SpeechMouth:class{}},emotions:{emotionPatch}}[name]);
 await engine.start();assert.equal(engine.read().ready,true);assert.equal(engine.read().error,'');assert.deepEqual(requests.map(r=>r.route),['/api/state']);
 await engine.pose({emotion:'happy',intensity:.3,halo:'surprised'});assert.equal(requests[1].body.expression,'15');assert.equal(requests[1].body.halo,'surprised');
});

test('session auto approval can be enabled, revoked and never revives an aborted request',async()=>{
 const engine=new ChatEngine();
 const controller=new AbortController();let pending=engine.approve('open_app','notepad',controller.signal);
 assert.ok(engine.read().approval);await engine.setSessionAutoApprove(true);assert.equal(await pending,true);assert.equal(engine.read().approval,undefined);
 assert.equal(await engine.approve('open_url','https://example.com',controller.signal),true);
 controller.abort();assert.equal(await engine.approve('open_app','notepad',controller.signal),false);
 await engine.setSessionAutoApprove(false);const next=new AbortController();pending=engine.approve('open_app','notepad',next.signal);assert.ok(engine.read().approval);next.abort();assert.equal(await pending,false);
 assert.equal(new ChatEngine().read().sessionAutoApprove,undefined);
});
