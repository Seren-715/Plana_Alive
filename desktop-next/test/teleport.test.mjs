import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/teleport.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {teleportFrame,nextPaint,teleportFragments,teleportShardScale}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('departure fully disappears before relocation; arrival resolves without residual flash',()=>{
 assert.equal(teleportFrame(0,false).body,1);
 assert.equal(teleportFrame(0,true).body,0);
 for(const arriving of [true,false]){
  const last=teleportFrame(1,arriving);
  assert.equal(last.body,arriving?1:0);assert.equal(last.flash,0);assert.equal(last.fragments,0);
  for(let i=0;i<=100;i++)for(const value of Object.values(teleportFrame(i/100,arriving)))assert(value>=0&&value<=1);
 }
 assert(teleportFrame(.1,false).flash>.9);
});
test('unmount cancels an animation frame rather than leaving pending work',async()=>{
 const callbacks=new Map();let id=0;
 globalThis.requestAnimationFrame=fn=>{callbacks.set(++id,fn);return id;};
 globalThis.cancelAnimationFrame=id=>callbacks.delete(id);
 try{const controller=new AbortController();const pending=nextPaint(controller.signal);controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(callbacks.size,0);}
 finally{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;}
});

test('reference shards have large pink bodies, smaller blue flecks and separate lifetimes',()=>{
 const particles=teleportFragments(500),pink=particles.filter(p=>!p.blue),blue=particles.filter(p=>p.blue);
 assert.equal(pink.length,9);assert.equal(blue.length,7);
 assert(pink.every(p=>p.size>=65&&p.size<=110&&p.birth>=.1&&p.life>=.3&&p.life<=.6));
 assert(blue.every(p=>p.size>=20&&p.size<=33&&p.birth>=.2&&p.life>=.5&&p.life<=.8));
 assert.equal(teleportShardScale(.15),1);assert.equal(teleportShardScale(1),0);
 assert(teleportShardScale(.5)>.65);
});
