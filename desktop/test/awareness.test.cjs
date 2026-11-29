const test = require('node:test'), assert = require('node:assert/strict');
const { sanitizeObservation, createProactiveController, createForegroundMonitor } = require('../ui/awareness.js');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
function fixture(extra = {}) {
  let time = 1000000, busy = false;
  const options = { agentEnabled: true, awarenessEnabled: true, proactiveEnabled: true, proactiveInterval: 60, proactiveQuietFullscreen: true };
  let snapshot = { app: 'notepad', title: 'notes', fullscreen: false, idleSeconds: 1 };
  const generated = [], delivered = [];
  const controller = createProactiveController({ settings: () => options, observation: () => snapshot && ({ ...snapshot, at: time }), blocked: () => busy, now: () => time,
    generate: async (body, signal, options) => { generated.push(options); return { quiet: false, reply: '老师，需要帮忙整理吗？' }; },
    deliver: async answer => { delivered.push(answer); return true; }, ...extra });
  return { controller, generated, delivered, options, advance: value => { time += value; }, block: value => { busy = value; }, snapshot: value => { snapshot = value; } };
}
test('observation masks sensitive windows and identifiers without capturing screen contents', () => {
  for (const title of ['银行登录', 'InPrivate', 'password vault']) assert.equal(sanitizeObservation({ app:'chrome', title, fullscreen:false },0), null);
  const o = sanitizeObservation({ app:'chrome', title:'Document a@b.com https://x.com/?token=secret sk-abcdefg', fullscreen:false },3.8,100);
  assert.equal(o.idleSeconds,3); assert.equal(o.at,100); assert.doesNotMatch(o.title,/a@b|secret|abcdefg/);
  assert.equal(sanitizeObservation({ unavailable:true },0), null);
});
test('stable foreground changes lead to bounded initiative, with repeated topics suppressed', async () => {
  const f = fixture();
  await f.controller.tick(); f.advance(61000); await f.controller.tick();
  assert.equal(f.generated.length,1); assert.equal(f.delivered.length,1); assert.equal(f.generated[0].proactive,true);
  f.advance(61000); await f.controller.tick(); assert.equal(f.generated.length,1);
  f.snapshot({ app:'explorer', title:'文档', fullscreen:false, idleSeconds:1 });
  await f.controller.tick(); f.advance(11000); await f.controller.tick(); assert.equal(f.generated.length,2);
});
test('off switches, fullscreen, idle, private windows, focused work and pause prevent calls', async () => {
  for (const kind of ['off','no-agent','no-awareness','fullscreen','idle','private','busy','pause']) {
    const f = fixture();
    if (kind === 'off') f.options.proactiveEnabled = false;
    if (kind === 'no-agent') f.options.agentEnabled = false;
    if (kind === 'no-awareness') f.options.awarenessEnabled = false;
    if (kind === 'fullscreen') f.snapshot({ app:'game', title:'Game', fullscreen:true, idleSeconds:0 });
    if (kind === 'idle') f.snapshot({ app:'notepad', title:'notes', fullscreen:false, idleSeconds:600 });
    if (kind === 'private') f.snapshot(null);
    if (kind === 'busy') f.block(true);
    if (kind === 'pause') f.controller.pause();
    await f.controller.tick(); f.advance(61000); await f.controller.tick(); assert.equal(f.generated.length,0,kind);
  }
});
test('quiet assessment never speaks, and human activity aborts pending generation', async () => {
  const quiet = fixture({ generate: async () => ({ quiet:true, reply:'unused' }) });
  await quiet.controller.tick(); quiet.advance(61000); await quiet.controller.tick(); assert.equal(quiet.delivered.length,0);
  let started, release;
  const f = fixture({ generate: (_body, signal) => new Promise((resolve,reject) => { started = signal; release = resolve; signal.addEventListener('abort', () => reject(new DOMException('cancel','AbortError'))); }) });
  await f.controller.tick(); f.advance(61000); const task = f.controller.tick();
  await Promise.resolve();
  assert.equal(started.aborted,false); f.controller.touch(); assert.equal(started.aborted,true);
  release({ quiet:false, reply:'late' }); await task; assert.equal(f.delivered.length,0); assert.equal(f.controller.busy,false);
});
test('context switching while a reply is being prepared discards stale initiative', async () => {
  let release;
  const f = fixture({ generate: () => new Promise(resolve => { release=resolve; }) });
  await f.controller.tick(); f.advance(61000); const task=f.controller.tick();
  await Promise.resolve();
  f.snapshot({app:'other',title:'other',fullscreen:false,idleSeconds:0});
  release({quiet:false,reply:'stale'}); await task; assert.equal(f.delivered.length,0);
});
test('first assessment runs after 20 seconds, Codex is eligible, and a scene change bypasses the regular interval', async () => {
  const f = fixture(); f.options.proactiveInterval = 300;
  f.snapshot({ app:'Codex',title:'正在设计一个功能',fullscreen:false,idleSeconds:0 });
  await f.controller.tick(); f.advance(19000); await f.controller.tick(); assert.equal(f.generated.length,0);
  assert.equal(f.controller.inspect().nextCheckSeconds,1);
  f.advance(1000); await f.controller.tick(); assert.equal(f.generated.length,1);
  f.snapshot({app:'chrome',title:'新资料',fullscreen:false,idleSeconds:0});
  await f.controller.tick(); f.advance(19000); await f.controller.tick(); assert.equal(f.generated.length,1);
  f.advance(1000); await f.controller.tick(); assert.equal(f.generated.length,2,'Must not wait the configured 300s after changing scene');
});
test('the configured repeat cooldown takes effect instead of a hidden 15 minute floor', async () => {
  const f=fixture();f.options.proactiveInterval=15;f.options.proactiveCooldown=60;
  await f.controller.tick();f.advance(20000);await f.controller.tick();assert.equal(f.generated.length,1);
  f.advance(59000);await f.controller.tick();assert.equal(f.generated.length,1);
  assert.equal(f.controller.inspect().nextCheckSeconds,1);
  f.advance(1000);await f.controller.tick();assert.equal(f.generated.length,2);
  assert.equal(f.controller.inspect().spoken,2);
});
test('quiet assessments use the normal timer and diagnostics explain quiet and blocked states', async()=>{
  const f=fixture({generate:async()=>({quiet:true})});f.options.proactiveInterval=45;
  await f.controller.tick();f.advance(20000);await f.controller.tick();
  assert.equal(f.controller.inspect().checks,1);assert.match(f.controller.inspect().lastOutcome,/保持安静/);
  f.advance(44000);await f.controller.tick();assert.equal(f.controller.inspect().checks,1);
  f.advance(1000);await f.controller.tick();assert.equal(f.controller.inspect().checks,2);
  f.snapshot({app:'game',title:'game',fullscreen:true,idleSeconds:0});
  assert.match(f.controller.inspect().reason,/全屏勿扰/);assert.equal(f.controller.inspect().nextCheckSeconds,null);
  assert.equal(JSON.stringify(f.controller.inspect()).includes('"title"'),false,'Diagnostics must not include window contents');
});

async function speakTwice(f) {
  f.options.proactiveInterval = 15; f.options.proactiveCooldown = 60;
  await f.controller.tick(); f.advance(20000); await f.controller.tick();
  f.advance(60000); await f.controller.tick();
  assert.equal(f.controller.inspect().unanswered, 2);
}

test('two unanswered turns stay silent across time, scenes, activity and pause/resume until a human message', async () => {
  const f = fixture(); await speakTwice(f);
  assert.equal(f.controller.inspect().waitingForReply, true);
  assert.equal(f.controller.inspect().nextCheckSeconds, null);
  assert.match(f.controller.inspect().reason, /发送聊天消息/);
  f.advance(3600000); await f.controller.tick();
  f.snapshot({app:'chrome',title:'新窗口',fullscreen:false,idleSeconds:0});
  await f.controller.tick(); f.advance(60000); await f.controller.tick();
  f.controller.touch(); f.controller.pause(); f.advance(1800001); await f.controller.tick();
  f.controller.resume(); f.block(true); await f.controller.tick(); f.block(false);
  f.options.proactiveEnabled = false; await f.controller.tick(); f.options.proactiveEnabled = true;
  f.advance(3600000); await f.controller.tick();
  assert.equal(f.generated.length, 2);
  f.controller.userMessage();
  assert.equal(f.controller.inspect().waitingForReply, false);
  assert.equal(f.controller.inspect().unanswered, 0);
  await f.controller.tick(); f.advance(19000); await f.controller.tick();
  assert.equal(f.generated.length, 2, 'Allow time for the user conversation');
  f.advance(1000); await f.controller.tick();
  assert.equal(f.generated.length, 3);
  assert.equal(f.controller.inspect().unanswered, 1);
  f.controller.pause(); f.controller.userMessage(); f.advance(60000); await f.controller.tick();
  assert.match(f.controller.inspect().reason, /暂停/, 'A reply must not clear explicit do-not-disturb');
  assert.equal(f.generated.length, 3);
});

test('quiet, failed and rejected proactive turns do not consume the unanswered budget', async () => {
  for (const outcome of ['quiet', 'error', 'rejected']) {
    const f = fixture({
      generate: async () => { if (outcome === 'error') throw Error('offline'); return {quiet:outcome === 'quiet',reply:'test'}; },
      deliver: async () => false
    });
    await f.controller.tick();
    for (let i=0; i<4; i++) { f.advance(60000); await f.controller.tick(); }
    assert.equal(f.controller.inspect().checks, 4, outcome);
    assert.equal(f.controller.inspect().unanswered, 0, outcome);
    assert.equal(f.controller.inspect().waitingForReply, false, outcome);
  }
});

test('a late delivery acknowledgement cannot restore the budget reset by a human reply', async () => {
  let acknowledge;
  const f = fixture({deliver: () => new Promise(resolve => { acknowledge = resolve; })});
  await f.controller.tick(); f.advance(20000); const pending = f.controller.tick();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(typeof acknowledge, 'function');
  f.controller.userMessage(); acknowledge(true); await pending;
  assert.equal(f.controller.inspect().unanswered, 0);
  assert.equal(f.controller.busy, false);
  assert.equal(f.controller.inspect().nextCheckSeconds, 20);
});
test('monitor sampling changes restart once and do not create a watcher every tick',()=>{
  const children=[],scripts=[];
  const monitor=createForegroundMonitor({onChange:()=>{},start:(_exe,args,options)=>{
    assert.equal(options.windowsHide,true);
    scripts.push(Buffer.from(args.at(-1),'base64').toString('utf16le'));
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{child.killed=true;};children.push(child);return child;
  }});
  monitor.start(1);monitor.start(1);assert.equal(children.length,1);assert.match(scripts[0],/Start-Sleep -Milliseconds 1000/);
  monitor.start(3);assert.equal(children.length,2);assert.equal(children[0].killed,true);assert.match(scripts[1],/Start-Sleep -Milliseconds 3000/);
  assert.throws(()=>monitor.start(0));assert.throws(()=>monitor.start('1; calc'));
  monitor.stop();assert.equal(children[1].killed,true);
});
test('fixed Win32 watcher runs hidden and can stop cleanly', { skip: process.platform !== 'win32' }, async () => {
  // Never print captured window titles; only prove that the read-only bridge runs.
  let monitor;
  await new Promise((resolve,reject) => {
    const timer=setTimeout(() => { monitor.stop(); reject(Error('Win32 watcher did not report')); },15000);
    monitor=createForegroundMonitor({ onChange: () => {}, onSample: valid => { if (!monitor?.running) return; clearTimeout(timer); monitor.stop(); valid ? resolve() : reject(Error('Win32 watcher returned unavailable')); }, onError: () => { clearTimeout(timer); monitor.stop(); reject(Error('Win32 watcher failed')); } });
    monitor.start();
  });
  assert.equal(monitor.running,false);
});
