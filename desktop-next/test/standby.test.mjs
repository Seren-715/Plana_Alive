import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/standby.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {StandbyTaps,STANDBY_TAP_GAP_MS}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
function fixture(){
 let now=0,id=0;const tasks=new Map(),updates=[];
 const taps=new StandbyTaps(count=>updates.push(count),{schedule:(fn,delay)=>{tasks.set(++id,{fn,at:now+delay});return id;},cancel:id=>tasks.delete(id)});
 const advance=ms=>{const until=now+ms;for(;;){const next=[...tasks.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>until)break;now=next[1].at;tasks.delete(next[0]);next[1].fn();}now=until;};
 return {taps,updates,tasks,advance,click:()=>taps.tap(now)};
}
test('exactly five consecutive taps wake; gaps and drag cancellation reset progress',()=>{
 const {taps}=fixture();
 for(let i=1;i<=4;i++)assert.equal(taps.tap(i*200),false);
 assert.equal(taps.tap(1000),true);assert.equal(taps.count,0);
 taps.tap(1200);taps.tap(1300);assert.equal(taps.tap(4000),false);assert.equal(taps.count,1);
 taps.reset();assert.equal(taps.count,0);for(let i=0;i<4;i++)assert.equal(taps.tap(5000+i*200),false);assert.equal(taps.tap(5800),true);
});

test('inactivity automatically resets both count and displayed progress without another click',()=>{
 const f=fixture();f.click();f.advance(300);f.click();assert.equal(f.updates.at(-1),2);
 f.advance(STANDBY_TAP_GAP_MS-1);assert.equal(f.taps.count,2);
 f.advance(1);assert.equal(f.taps.count,0);assert.equal(f.updates.at(-1),0);assert.equal(f.tasks.size,0);
 f.click();assert.equal(f.updates.at(-1),1);
});

test('each click restarts the idle timer rather than measuring from the first click',()=>{
 const f=fixture();f.click();f.advance(1400);f.click();f.advance(1000);
 assert.equal(f.taps.count,2);assert.equal(f.tasks.size,1);
 f.click();f.advance(1400);f.click();f.advance(1400);assert.equal(f.click(),true);
 assert.equal(f.taps.count,0);assert.equal(f.tasks.size,0);assert.deepEqual(f.updates,[1,2,3,4,0]);
});

test('a delayed stale timer cannot clear a newer click sequence',()=>{
 const f=fixture();f.click();const stale=[...f.tasks.values()][0].fn;
 f.advance(200);f.click();stale();assert.equal(f.taps.count,2);
 f.taps.reset();f.click();stale();assert.equal(f.taps.count,1);
});

test('deadline boundary and delayed browser timers start from the first click again',()=>{
 const {taps}=fixture();taps.tap(100);taps.tap(200);
 assert.equal(taps.tap(200+STANDBY_TAP_GAP_MS),false);assert.equal(taps.count,1);
 taps.tap(100);assert.equal(taps.count,1); // Clock discontinuity cannot continue a sequence.
});

test('reset, wake and disposal cancel pending work without late UI updates',()=>{
 const f=fixture();f.click();f.taps.reset();f.advance(3000);assert.deepEqual(f.updates,[1,0]);
 f.click();const callback=[...f.tasks.values()][0].fn;const before=f.updates.length;
 f.taps.dispose();callback();f.advance(3000);assert.equal(f.updates.length,before);assert.equal(f.tasks.size,0);assert.equal(f.taps.count,0);
});
