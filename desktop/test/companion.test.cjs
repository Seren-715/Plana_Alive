const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { defaults, restoreSettings, validateSettings, loginItemSettings } = require('../settings.cjs');
const controller = async () => import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '../ui/companion-controller.js')).toString('base64'));
test('saved preferences recover independently and portable startup targets the stable EXE', () => {
  const stored = { zoom: 1.38, width: 570, height: -5, unknownOldSetting: true, duoEnabled: true };
  const value = restoreSettings(JSON.parse(JSON.stringify(stored)));
  assert.equal(value.zoom, 1.38); assert.equal(value.width, 570); assert.equal(value.height, defaults.height); assert.equal(value.duoEnabled, true);
  assert.deepEqual(loginItemSettings(true, { PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\普拉娜.exe' }, 'C:\\Temp\\random.exe'), { openAtLogin: true, path: 'D:\\Tools\\普拉娜.exe', args: [] });
  assert.throws(() => loginItemSettings(true, {}, 'electron.exe', false));
  for (const patch of [{ renderScale: 3 }, { panelOpacity: 0 }, { duoInterval: 1 }, { autoStart: 'yes' }, { liveRoom: '\n' }]) assert.throws(() => validateSettings(patch));
});
test('companion events yield to user and live activity, alternate speakers and stop after two unanswered events', async () => {
  const { createCompanionController } = await controller(); let time = 0, blocked = true, allowed = true, spoken = [];
  const duo = createCompanionController({ now: () => time, random: () => 0, blocked: () => blocked, available: async () => allowed, speak: async value => { spoken.push(value); return '回应'; } });
  duo.configure({ duoEnabled: true, duoEvents: true, duoInterval: 180 }); time += 180000;
  await duo.tick(); assert.equal(spoken.length, 0); blocked = false; allowed = false; await duo.tick(); assert.equal(spoken.length, 0);
  time += 180000; allowed = true; await duo.tick(); assert.deepEqual(spoken.map(v => v.character), ['plana','arona']); assert.equal(spoken[1].previous, '回应');
  time += 180000; await duo.tick(); time += 180000; await duo.tick(); assert.equal(spoken.length, 4);
  duo.touch(true); time += 180000; await duo.tick(); assert.equal(spoken.length, 6);
  duo.configure({ duoEnabled: true, duoEvents: false, duoInterval: 180 }); time += 900000; await duo.tick(); assert.equal(spoken.length, 6);
});
test('typing cancels an event in flight and prevents its second speaker', async () => {
  const { createCompanionController } = await controller(); let time = 0, release, calls = 0;
  const duo = createCompanionController({ now: () => time, random: () => 0, blocked: () => false, available: async () => true, speak: async (_value, signal) => { calls++; await new Promise(resolve => { release = resolve; }); signal.throwIfAborted(); return '过期回应'; } });
  duo.configure({ duoEnabled: true, duoEvents: true, duoInterval: 180 }); time += 180000;
  const pending = duo.tick(); while (!release) await new Promise(resolve => setImmediate(resolve)); duo.touch(true); release(); await pending;
  assert.equal(calls, 1); assert.equal(duo.inspect().unanswered, 0);
});
