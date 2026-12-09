import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/auto-update.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {formatBytes,smallPatchAvailable,createAutomaticUpdater}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const release={version:'0.4.0-alpha.12',available:true,patchAvailable:true,autoPatchAvailable:true,patchSize:4000000};
test('sizes report actual bytes in binary units',()=>{assert.equal(formatBytes(0),'0 B');assert.equal(formatBytes(1024),'1.00 KiB');assert.equal(formatBytes(4000000),'3.81 MiB');assert.equal(formatBytes(undefined),'大小未知');assert.equal(formatBytes(-1),'大小未知');});
test('automatic patches require signed eligibility and bounded real size',()=>{assert.ok(smallPatchAvailable(release));for(const delta of [{autoPatchAvailable:false},{patchAvailable:false},{available:false},{patchSize:0},{patchSize:8388609},{patchSize:NaN}])assert.equal(smallPatchAvailable({...release,...delta}),false);});
test('idle guards, reentrancy, failures, retry cooldown and stop',async()=>{
 let now=1000,calls=0,failures=0,finished=0;const state={enabled:true,release,busy:false,typing:false,live:false,approval:false};let updater;
 updater=createAutomaticUpdater({read:()=>state,now:()=>now,started:()=>{void updater.tick();},install:async version=>{assert.equal(version,release.version);calls++;throw Error('offline');},failed:()=>failures++,finished:()=>finished++});
 for(const field of ['busy','typing','live','approval']){state[field]=true;await updater.tick();state[field]=false;}
 state.enabled=false;await updater.tick();assert.equal(calls,0);state.enabled=true;
 await updater.tick();assert.equal(calls,1);assert.equal(failures,1);assert.equal(finished,1);await updater.tick();assert.equal(calls,1);
 now+=600000;await updater.tick();assert.equal(calls,2);updater.stop();now+=600000;await updater.tick();assert.equal(calls,2);
});
