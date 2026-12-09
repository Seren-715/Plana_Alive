import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {createProactiveController}=createRequire(import.meta.url)('../../desktop/ui/proactive-controller.js');

test('model chooses continued initiative and quiet while timing and interruption gates remain effective',async()=>{
  let time=1000000,quiet=false,busy=false,fullscreen=false;
  const prompts=[],delivered=[];
  const controller=createProactiveController({modelDecides:true,now:()=>time,
    settings:()=>({agentEnabled:true,awarenessEnabled:true,proactiveEnabled:true,proactiveInterval:30,proactiveCooldown:180,proactiveQuietFullscreen:true}),
    observation:()=>({app:'editor',title:'Document',at:time,idleSeconds:1,fullscreen}),blocked:()=>busy,
    generate:async body=>{prompts.push(body);return {quiet,reply:'新想法 '+prompts.length};},
    deliver:async answer=>{delivered.push(answer);return true;}});
  await controller.tick();
  for(let i=0;i<4;i++){time+=181000;await controller.tick();}
  assert.equal(delivered.length,4);assert.equal(controller.inspect().unanswered,4);
  assert.equal(controller.inspect().unansweredLimit,null);assert.equal(controller.inspect().waitingForReply,false);
  assert.match(prompts[3].text,/未获回应 3 次/);assert.ok(prompts.every(p=>p.text.length<=200));assert.ok(prompts[3].history.some(m=>/新想法 1/.test(m.content)));
  await controller.tick();assert.equal(prompts.length,4);
  quiet=true;time+=181000;await controller.tick();assert.equal(prompts.length,5);assert.equal(delivered.length,4);
  fullscreen=true;time+=181000;await controller.tick();assert.match(controller.inspect().reason,/全屏/);
  fullscreen=false;busy=true;await controller.tick();assert.equal(prompts.length,5);
  busy=false;controller.pause();time+=181000;await controller.tick();assert.match(controller.inspect().reason,/暂停/);
  controller.resume();controller.userMessage();await controller.tick();time+=21000;quiet=false;await controller.tick();
  assert.equal(delivered.length,5);assert.match(prompts.at(-1).text,/未获回应 0 次/);
});

test('proactive failure honors Retry-After across window changes and manual activity',async()=>{
 let time=1000000,calls=0,title='first';
 const controller=createProactiveController({modelDecides:true,now:()=>time,settings:()=>({agentEnabled:true,awarenessEnabled:true,proactiveEnabled:true,proactiveInterval:15,proactiveCooldown:0}),observation:()=>({app:'editor',title,at:time,idleSeconds:1,fullscreen:false}),blocked:()=>'',generate:async()=>{calls++;throw Object.assign(Error('limited'),{retryAfterSeconds:600,status:429});},deliver:async()=>true});
 await controller.tick();time+=21000;await controller.tick();assert.equal(calls,1);assert.match(controller.inspect().lastOutcome,/600/);
 controller.userMessage();title='second';await controller.tick();time+=590000;await controller.tick();assert.equal(calls,1);
 time+=11000;await controller.tick();assert.equal(calls,2);
});
test('long recent utterances remain bounded history instead of inflating cloud text',async()=>{
 let time=1000000;const prompts=[];
 const controller=createProactiveController({modelDecides:true,now:()=>time,settings:()=>({agentEnabled:true,awarenessEnabled:true,proactiveEnabled:true,proactiveInterval:15,proactiveCooldown:0}),observation:()=>({app:'editor',title:'draft',at:time,idleSeconds:1,fullscreen:false}),blocked:()=>'',history:()=>Array.from({length:20},()=>({role:'user',content:'past'})),generate:async body=>{prompts.push(body);return {quiet:false,reply:'长'.repeat(2000)};},deliver:async()=>true});
 await controller.tick();for(let i=0;i<8;i++){time+=21000;await controller.tick();}
 assert.equal(prompts.length,8);for(const p of prompts){assert.ok(p.text.length<=200);assert.ok(p.history.length<=20);assert.ok(p.history.every(m=>m.content.length<=2000));}
 assert.equal(prompts.at(-1).history.at(-1).content.length,600);
});
