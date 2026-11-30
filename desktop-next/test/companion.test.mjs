import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
import * as protocol from '../../public/desktop-agent.js';
import * as visualProtocol from '../../public/visual-context.js';
import * as chatProtocol from '../../public/chat-request.js';
import {createProactiveController} from '../public/shared/proactive-controller.js';
import {createLiveController} from '../public/shared/live-controller.js';
const bridge='data:text/javascript,'+encodeURIComponent(['request','providerConfig','providerGenerate','desktopContext','desktopPresence','desktopTool','liveCommand','emit','on','visionConfig','captureWindow'].map(n=>`export const ${n}=(...a)=>globalThis.fixture.${n}(...a);`).join('\n'));
const source=await fs.readFile(new URL('../src/companion.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("'./native'",JSON.stringify(bridge));
const {Companion}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
globalThis.document={hasFocus:()=>false};
const provider={channel:'custom',model:'vision-fixture',ready:true,url:'https://vision.fixture/v1'};
const windowSample={app:'editor',title:'Example',fullscreen:false,idleSeconds:1,at:Date.now()};
const frame={image:'data:image/jpeg;base64,YWJj',digest:'frame-one',at:Date.now(),window:windowSample};
function fixture(){
 const sent=[],generated=[],listeners=new Map(),performed=[];
 const snapshot={ready:true,busy:false};
 const engine={settings:{agentEnabled:true,awarenessEnabled:true,visionEnabled:true,visionInterval:30,windowTextEnabled:false,timeAwareness:true,liveVision:true,awarenessPollSeconds:1,idleEnabled:true,idleInterval:60,proactiveQuietFullscreen:true},
 read:()=>snapshot,update:v=>Object.assign(snapshot,v),modules:async n=>({'visual-context':visualProtocol,'desktop-agent':protocol,'chat-request':chatProtocol,'proactive-controller':{createProactiveController},'live-controller':{createLiveController}}[n]),history:()=>[],diagnostic:()=>{},perform:async(...a)=>performed.push(a),refreshChannel:async()=>{},approve:async()=>true};
 globalThis.fixture={request:async(route,body)=>{sent.push(structuredClone(body));return {reply:'老师，我看到了。',tools:[]};},
 providerGenerate:async(parameters,signal,vision)=>{generated.push({parameters,vision});if(!vision)return JSON.stringify({reply:'老师，我看到了。',speech:'先生、確認しました。',control:{emotion:'neutral'},tools:[]});return JSON.stringify({scene:'文档编辑器',objects:['左侧目录树','中央编辑区'],layout:'目录在左，文档正文在右',interpretation:'根据光标和编辑工具栏，可能正在查看或编辑文档',visibleText:'示例段落',activity:'显示一份文档',uncertainties:'不能确认是否正在编辑',extra:{image:frame.image}});},
 desktopContext:async()=>({...windowSample,at:Date.now()}),captureWindow:async()=>structuredClone(frame),desktopPresence:async()=>({available:true,fullscreen:false,idleSeconds:1}),
 desktopTool:async()=>({ok:true}),providerConfig:async()=>({channel:'cloud'}),visionConfig:async()=>provider,
 on:async(n,fn)=>{listeners.set(n,fn);return()=>listeners.delete(n);},emit:async()=>{},liveCommand:async()=>({running:false})};
 const companion=new Companion(engine);companion.vision=provider;companion.characterVisible=true;
 return {companion,engine,sent,generated,listeners,performed,snapshot};
}
test('actual captured image goes only to independent vision; text receives bounded source-labelled summary',async()=>{
 const f=fixture();await f.companion.chat({text:'窗口里有什么？',character:'plana'},new AbortController().signal);
 assert.equal(f.generated.length,1);assert.equal(f.generated[0].vision,true);
 assert.equal(f.generated[0].parameters.messages[1].content[1].image_url.url,frame.image);
 assert.equal(f.sent[0].desktop.results[0].data.visual.summary.scene,'文档编辑器');
 assert.equal(f.sent[0].desktop.results[0].data.source,'vision-model');
 assert.equal(f.sent[0].desktop.results[0].data.visual.at,frame.at);
 assert.doesNotThrow(()=>chatProtocol.buildChatContext(f.sent[0],'角色设定'));
 assert.ok(!JSON.stringify(f.sent).includes('data:image'));assert.ok(!JSON.stringify(f.sent).includes('vision-fixture'));
 await f.companion.chat({text:'你觉得呢',character:'plana'},new AbortController().signal);assert.equal(f.generated.length,1);
});
test('custom text provider also receives only visual evidence and its own selected model',async()=>{
 const f=fixture();f.companion.provider={...provider,model:'text-fixture'};
 const originalFetch=globalThis.fetch;globalThis.fetch=async()=>Response.json({systemPrompt:'角色设定'});
 try{await f.companion.chat({text:'窗口里有什么？',character:'plana'},new AbortController().signal);
 assert.equal(f.generated.length,2);assert.equal(f.generated[0].vision,true);assert.equal(f.generated[1].vision,undefined);
 assert.equal(f.generated[1].parameters.model,'text-fixture');assert.ok(!JSON.stringify(f.generated[1]).includes('data:image'));assert.ok(JSON.stringify(f.generated[1]).includes('文档编辑器'));
 assert.ok(!JSON.stringify(f.sent).includes('data:image'));
 }finally{globalThis.fetch=originalFetch;}
});
test('failed or unconfigured vision does not prevent text reply; never sends a stale summary for unknown window',async()=>{
 const f=fixture();globalThis.fixture.providerGenerate=async()=>{throw Error('HTTP 401');};
 await f.companion.chat({text:'你好',character:'plana'},new AbortController().signal);assert.equal(f.sent[0].desktop.results[0].data.status,'failed');assert.equal(f.sent[0].desktop.results[0].ok,false);
 f.companion.vision={...provider,ready:false};await f.companion.chat({text:'你好',character:'plana'},new AbortController().signal);assert.equal(f.sent.length,2);
 const g=fixture();await g.companion.chat({text:'看窗口',character:'plana'},new AbortController().signal);
 globalThis.fixture.desktopContext=async()=>null;await g.companion.chat({text:'现在呢',character:'plana'},new AbortController().signal);assert.equal(g.sent[1].desktop.results.length,0);
});
test('window switched during capture is never mislabelled as the previous window',async()=>{
 const f=fixture();globalThis.fixture.captureWindow=async()=>({...frame,window:{...windowSample,title:'Another window'}});
 await f.companion.chat({text:'看窗口',character:'plana'},new AbortController().signal);assert.equal(f.generated.length,0);assert.equal(f.sent[0].desktop.results.length,0);
});
test('cancelled or changed vision provider cannot publish a delayed summary',async()=>{
 const f=fixture();await f.companion.start();let finish;
 globalThis.fixture.providerGenerate=()=>new Promise(resolve=>{finish=resolve;});
 try{const pending=f.companion.describe(frame,new AbortController().signal,'editor\nExample');
 f.listeners.get('vision-provider-changed')({...provider,model:'new-vision'});finish('{"scene":"old"}');await assert.rejects(pending,{name:'AbortError'});assert.equal(f.companion.visionCache,undefined);
 }finally{f.companion.dispose();}
 const g=fixture();let resolve;globalThis.fixture.providerGenerate=()=>new Promise(r=>resolve=r);const c=new AbortController();const pending=g.companion.chat({text:'你好',character:'plana'},c.signal);while(!resolve)await new Promise(r=>setImmediate(r));c.abort();resolve('{"scene":"late"}');await assert.rejects(pending,{name:'AbortError'});assert.equal(g.sent.length,0);
});
test('live frames use same independent vision pipeline and are removed even if vision fails',async()=>{
 const f=fixture();await f.companion.rawChat({text:'回答观众',character:'plana',liveContext:{frame,message:'你好'}},new AbortController().signal);
 assert.equal(f.generated[0].vision,true);assert.ok(!JSON.stringify(f.sent[0]).includes('data:image'));assert.equal(f.sent[0].liveContext.visual.summary.scene,'文档编辑器');assert.equal(f.sent[0].liveContext.visual.summary.layout,'目录在左，文档正文在右');
 globalThis.fixture.providerGenerate=async()=>{throw Error('offline');};await f.companion.rawChat({text:'回答观众',character:'plana',liveContext:{frame:{...frame,digest:'new'},message:'你好'}},new AbortController().signal);assert.equal(f.sent.length,2);assert.ok(!JSON.stringify(f.sent[1]).includes('data:image'));
});
test('idle has no tool loop, respects fullscreen/busy, and stops after two combined unsolicited replies',async()=>{
 const f=fixture();f.companion.presence={available:true,fullscreen:true};f.companion.idleAt=0;await f.companion.idle();assert.equal(f.sent.length,0);
 f.companion.presence={available:true,fullscreen:false,idleSeconds:0};f.snapshot.busy=true;await f.companion.idle();assert.equal(f.sent.length,0);f.snapshot.busy=false;
 f.companion.unansweredIdle=1;await f.companion.idle();assert.equal(f.sent.length,1);assert.equal(f.sent[0].desktop,undefined);assert.ok(f.performed[0][3].answer);f.companion.idleAt=0;await f.companion.idle();assert.equal(f.sent.length,1);
 f.companion.userMessage('你好');f.companion.idleAt=0;await f.companion.idle();assert.equal(f.sent.length,2);
});
test('full tool budget cannot cause unreported actions to execute',async()=>{
 const f=fixture();let calls=0;globalThis.fixture.desktopTool=async()=>{calls++;return {ok:true};};
 globalThis.fixture.request=async(_route,body)=>{assert.ok(body.desktop.results.length<=12);return {tools:[0,1,2].map(i=>({name:'search_web',args:{query:`query-${body.desktop.round}-${i}`}}))};};
 await assert.rejects(f.companion.chat({text:'搜索',character:'plana'},new AbortController().signal),/预算/);assert.equal(calls,11);
});


test('explicit request to look again refreshes visual description within the interval',async()=>{
 const f=fixture();const signal=new AbortController().signal;
 await f.companion.chat({text:'窗口里有什么',character:'plana'},signal);
 globalThis.fixture.captureWindow=async()=>({...frame,digest:'new-frame',at:Date.now()});
 await f.companion.chat({text:'再看一下现在画面',character:'plana'},signal);
 assert.equal(f.generated.length,2);assert.equal(f.sent[1].desktop.results[0].data.visual.summary.layout,'目录在左，文档正文在右');
 assert.match(f.generated[1].parameters.messages[0].content,/不要只做 OCR/);
 assert.match(f.generated[1].parameters.messages[0].content,/interpretation/);
});

test('unconfigured vision is explicitly reported rather than silently becoming text-only',async()=>{
 const f=fixture();f.companion.vision={...provider,ready:false};
 await f.companion.chat({text:'看屏幕',character:'plana'},new AbortController().signal);
 assert.equal(f.generated.length,0);assert.equal(f.sent[0].desktop.results[0].data.status,'unconfigured');
 assert.match(f.snapshot.visionStatus,/尚未配置/);
});
