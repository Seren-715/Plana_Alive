import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/developer-trace.ts',import.meta.url),'utf8');
async function load(){const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;return import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64')+'#'+Math.random());}
test('developer tracing is opt in, correlates requests with responses, and redacts credentials and binary payloads',async()=>{
 const api=await load();await api.traceCall('off',{private:'never record'},async()=>42);assert.equal(api.readTrace().length,0);
 api.enableTrace(true);const chain=api.beginChain('chat');const input={apiKey:'private-value',Authorization:'Bearer abcdefghijkl',nested:{encryptedKey:'private-value'},messages:[{content:'hello sk-1234567890abcdefgh'}],image_url:{url:'data:image/png;base64,YWJjZA=='},audio:'YWJjZA=='};
 const result=await api.traceCall('model',input,async()=>({reply:'hello',usage:{tokens:12}}));assert.equal(result.reply,'hello');assert.equal(input.apiKey,'private-value');
 const rows=api.readTrace();assert.equal(rows[1].chain,chain);assert.equal(rows[2].id,rows[1].id);assert.equal(rows[2].response.usage.tokens,12);const serialized=JSON.stringify(rows);for(const secret of ['private-value','abcdefghijkl','sk-1234567890abcdefgh','YWJjZA=='])assert.ok(!serialized.includes(secret));
 api.endChain(chain);api.enableTrace(false);assert.equal(api.readTrace().length,0);
});
test('late responses cannot repopulate tracing after clearing or switching the mode',async()=>{
 const api=await load();api.enableTrace(true);let release;const run=api.traceCall('request',{},()=>new Promise(resolve=>release=resolve));api.enableTrace(false);api.enableTrace(true);release('private-response');await run;assert.equal(api.readTrace().length,0);
 await assert.rejects(api.traceCall('request',{},async()=>{throw Error('Bearer private-token')}));assert.equal(api.readTrace().at(-1).state,'failed');assert.ok(!JSON.stringify(api.readTrace()).includes('private-token'));
 for(let i=0;i<400;i++)api.traceEvent('event',{index:i});assert.ok(api.readTrace().length<=300);
});
