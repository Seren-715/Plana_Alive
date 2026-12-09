import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
async function load(){
 const source=await fs.readFile(new URL('../src/feedback-evidence.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace('../../public/feedback-evidence.js',new URL('../../public/feedback-evidence.js',import.meta.url).href);
 return import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64')+'#'+Math.random());
}
test('feedback capture requires opt-in, filters secrets, freezes previews and discards late responses',async()=>{
 const api=await load();await api.evidenceCall('model',{text:'private'},async()=>42);assert.deepEqual(api.readEvidence(),[]);
 api.setEvidenceRecording(true);let finish;
 const pending=api.evidenceCall('model',{apiKey:'secret'},()=>new Promise(resolve=>finish=resolve));
 const preview=api.buildEvidence({conversation:true,requests:true},[{role:'user',text:'test sk-private12345678'}]);
 assert.equal(preview.requests.length,1);assert(!JSON.stringify(preview).includes('secret'));assert(!JSON.stringify(preview).includes('sk-private'));
 api.recordEvidence('model_response',{choices:[{message:{content:null},finish_reason:'length'}]});assert.equal(preview.requests.length,1);
 api.setEvidenceRecording(false);api.setEvidenceRecording(true);finish('late private response');await pending;assert.deepEqual(api.readEvidence(),[]);
 api.recordEvidence('test',{});api.setEvidenceRecording(false);assert.deepEqual(api.readEvidence(),[]);
});
test('feedback capture expires after fifteen minutes and obeys memory and preview limits',async()=>{
 const api=await load();api.setEvidenceRecording(true);
 for(let i=0;i<100;i++)api.recordEvidence('test',{text:'界'.repeat(12000),i});
 assert(api.readEvidence().length<=60);assert(Buffer.byteLength(JSON.stringify(api.readEvidence()))<=320000);
 const preview=api.buildEvidence({conversation:true,requests:true},Array.from({length:60},()=>({role:'user',text:'界'.repeat(12000)})));
 assert(Buffer.byteLength(JSON.stringify(preview))<=450000);
 const now=Date.now;try{Date.now=()=>now()+901000;assert.equal(api.evidenceRecording(),false);assert.deepEqual(api.readEvidence(),[]);}finally{Date.now=now;}
});
