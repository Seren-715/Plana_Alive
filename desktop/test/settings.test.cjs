const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults, validateSettings, visibleBounds, migrateAwarenessSettings } = require('../settings.cjs');
test('proactive timing defaults, migration and independent frequency controls',()=>{
  assert.equal(defaults.proactiveInterval,45);assert.equal(defaults.awarenessPollSeconds,1);assert.equal(defaults.proactiveCooldown,180);
  const old={proactiveInterval:300,awarenessEnabled:true,proactiveEnabled:true,width:537};
  const upgraded=validateSettings(migrateAwarenessSettings(old));
  assert.equal(upgraded.proactiveInterval,45);assert.equal(upgraded.width,537);assert.equal(upgraded.awarenessEnabled,true);
  assert.equal(old.proactiveInterval,300,'Do not mutate persisted source');
  assert.equal(migrateAwarenessSettings({proactiveInterval:90}).proactiveInterval,90);
  assert.equal(migrateAwarenessSettings({proactiveInterval:300,awarenessPollSeconds:2}).proactiveInterval,300);
  assert.equal(validateSettings({proactiveInterval:15,awarenessPollSeconds:10,proactiveCooldown:60}).proactiveInterval,15);
  for (const patch of [{proactiveInterval:14},{awarenessPollSeconds:0},{awarenessPollSeconds:11},{proactiveCooldown:59}]) assert.throws(()=>validateSettings(patch));
});
test('window and character controls reject invalid settings and preserve partial changes', () => {
  assert.equal(validateSettings({ alwaysOnTop: false }).clickThrough, false);
  assert.equal(validateSettings({ zoom: 1.5 }, { ...defaults, x: .4 }).x, .4);
  for (const value of [{ width: -1 }, { zoom: NaN }, { clickThrough: 'true' }, { width: 420.5 }, { x: 2 }, { url: 'file:///secret' }]) assert.throws(() => validateSettings(value));
});

test('compact subtitles have bounded independent timing, visibility and integral line counts', () => {
  assert.equal(defaults.subtitlesEnabled, true); assert.equal(defaults.subtitleMaxLines, 3);
  assert.equal(defaults.subtitleSilentSeconds, 6); assert.equal(defaults.subtitleTailSeconds, .8);
  const next = validateSettings({ subtitlesEnabled: false, subtitleMaxLines: 2, subtitleSilentSeconds: 3, subtitleTailSeconds: 0 });
  assert.equal(next.subtitleFontSize, 16); assert.equal(next.subtitleTailSeconds, 0);
  for (const patch of [{subtitlesEnabled:1}, {subtitleMaxLines:2.5}, {subtitleMaxLines:9}, {subtitleSilentSeconds:0}, {subtitleTailSeconds:-1}, {subtitleTailSeconds:6}]) assert.throws(()=>validateSettings(patch));
});
test('disconnected monitors restore the character to a visible desktop without losing valid negative coordinates', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }, { workArea: { x: -1280, y: 0, width: 1280, height: 1024 } }];
  const recovered = visibleBounds({ ...defaults, windowX: 9000, windowY: 9000 }, displays);
  assert.ok(recovered.x + recovered.width <= 1920); assert.ok(recovered.y + recovered.height <= 1080);
  assert.equal(visibleBounds({ ...defaults, windowX: -800, windowY: 50 }, displays).x, -800);
});

test('rollback ignores companion preferences without discarding existing layout and startup settings', () => {
  const {restoreSettings,loginItemSettings} = require('../settings.cjs');
  const value = restoreSettings({duoEnabled:true,duoEvents:true,duoInterval:180,aronaWidth:700,aronaZoom:2,width:537,zoom:1.3,autoStart:true,panelOpacity:.96});
  assert.equal(value.width,537); assert.equal(value.zoom,1.3); assert.equal(value.autoStart,true);
  assert.equal(value.panelOpacity,.34); assert.equal('duoEnabled' in value,false); assert.equal('aronaWidth' in value,false);
  assert.equal(restoreSettings({panelOpacity:.85}).panelOpacity,.85);
  assert.equal(restoreSettings({panelOpacity:1}).panelOpacity,1);
  assert.equal(restoreSettings({panelOpacity:.18}).panelOpacity,.18);
  assert.equal(loginItemSettings(true,{PORTABLE_EXECUTABLE_FILE:'D:/Plana.exe'},'temp.exe').path,'D:/Plana.exe');
  assert.throws(()=>validateSettings({duoEnabled:true}));
});
