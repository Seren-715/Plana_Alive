import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/session-connection.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {connectionMessage,sessionGreeting}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

test('connection results are bound to the current local scene, origin and attempt',()=>{
  const frame={},origin='http://tauri.localhost',token='this-attempt';
  const event={source:frame,origin,data:{channel:'plana-session-connection',token,type:'completed'}};
  assert.equal(connectionMessage(event,frame,origin,token).type,'completed');
  for(const patch of [{source:{}},{origin:'https://elsewhere.invalid'},{data:{...event.data,token:'old-attempt'}},{data:{...event.data,channel:'other'}},{data:{...event.data,type:'grant-permission'}},{data:null}])assert.equal(connectionMessage({...event,...patch},frame,origin,token),null);
  assert.equal(connectionMessage(event,null,origin,token),null);
});

test('greetings follow the local time at completion',()=>{
  for(const [hour,word] of [[0,'夜深了'],[4,'夜深了'],[5,'早上好'],[10,'早上好'],[11,'中午好'],[12,'中午好'],[13,'下午好'],[17,'下午好'],[18,'晚上好'],[23,'晚上好']]){
    assert.equal(sessionGreeting(new Date(2026,11,8,hour)),`${word}，老师，我会陪您工作的。`);
  }
});
