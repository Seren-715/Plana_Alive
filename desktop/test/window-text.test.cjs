const test = require('node:test');
const assert = require('node:assert/strict');
const { readWindowText, sanitizeWindowText } = require('../ui/window-text.js');
const { sanitizeObservation } = require('../ui/awareness.js');
const signal = () => new AbortController().signal;
const observation = () => sanitizeObservation({ app: 'notepad', title: 'notes', fullscreen: false, handle: '1234', processId: 23 }, 0);
test('window identity stays local and invalid targets never execute a query', async () => {
  const o = observation();
  assert.equal(o.windowTarget.handle, '1234');
  assert.equal(JSON.stringify(o).includes('1234'), false);
  let calls = 0;
  assert.equal((await readWindowText({}, signal(), () => calls++)).status, 'unavailable');
  assert.equal((await readWindowText({ windowTarget: { handle: '1;exit', processId: 23 } }, signal(), () => calls++)).status, 'unavailable');
  assert.equal(calls, 0);
});
test('accessibility query is bounded, private fields excluded, text sanitized and capped', async () => {
  const o = observation();
  const content = await readWindowText(o, signal(), (_exe, args, options, done) => {
    assert.equal(options.windowsHide, true); assert.equal(options.timeout, 6000);
    const source = Buffer.from(args.at(-1), 'base64').toString('utf16le');
    assert.match(source, /FromHandle\(\[IntPtr\]1234\)/);
    assert.match(source, /IsPassword/); assert.match(source, /IsOffscreen/);
    assert.match(source, /GetVisibleRanges/); assert.doesNotMatch(source, /GetClipboard|CopyFromScreen/);
    done(null, JSON.stringify({ text: '正文 sk-abcdefghij test@example.com token=secret\n' + '字'.repeat(6500), truncated: true }));
  });
  assert.equal(content.status, 'readable'); assert.equal(content.truncated, true);
  assert.equal(content.text.length, 6000); assert.doesNotMatch(content.text, /abcdefghij|test@example|secret/);
  assert.equal(sanitizeWindowText('正文\u0000'), '正文');
});
test('query failures are explicit and cancellation prevents stale content', async () => {
  assert.equal((await readWindowText(observation(), signal(), (_e, _a, _o, done) => done(Error('timeout')))).status, 'unavailable');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(readWindowText(observation(), controller.signal));
});
