const test = require('node:test'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { publicAddress, publicURL, fetchPage, extractPage } = require('../ui/web-reader.js');
test('reader rejects loopback, private networks, special IP encodings and unsafe URLs', () => {
  for (const address of ['127.0.0.1','10.0.0.1','172.16.4.5','192.168.0.1','169.254.169.254','100.100.100.200','::1','::ffff:127.0.0.1','fe80::1','fc00::1']) assert.equal(publicAddress(address),false,address);
  assert.equal(publicAddress('8.8.8.8'),true);
  for (const url of ['file:///secret','http://2130706433','http://0x7f000001','http://[::1]','http://intranet','https://host.local','https://user:pass@example.com','http://example.com:9880']) assert.throws(() => publicURL(url),url);
});
test('HTML becomes bounded evidence and links, never executable content', () => {
  const page = extractPage({ url:'https://example.com/article', html:'<title>标题 &amp; 内容</title><script>secret script</script><style>hidden css</style><p>公开资料 &lt;说明&gt;</p><a href="/more">继续阅读</a><a href="javascript:evil()">unsafe</a><a href="http://127.0.0.1">local</a>' });
  assert.equal(page.title,'标题 & 内容'); assert.match(page.text,/公开资料/);
  assert.doesNotMatch(page.text,/secret script|hidden css/);
  assert.equal(page.links.length,1); assert.equal(page.links[0].url,'https://example.com/more');
  assert.ok(extractPage({ url:'https://example.com',html:'a'.repeat(10000) }).text.length <= 2000);
});
function fakeRequest(response, check = () => {}) {
  return (url, options, callback) => {
    const req = new EventEmitter();
    req.setTimeout = () => {}; req.destroy = error => req.emit('error',error);
    req.end = () => { queueMicrotask(() => {
      check(url, options);
      const res = new PassThrough(); Object.assign(res, response);
      callback(res); res.end(response.body || 'fixture');
    }); };
    return req;
  };
}
test('DNS rebinding is prevented by pinning vetted results and rechecking redirects', async () => {
  let pinned;
  const page = await fetchPage('https://example.com',new AbortController().signal, {
    lookup: async () => [{address:'8.8.8.8',family:4}],
    request: fakeRequest({statusCode:200,headers:{'content-type':'text/html'},body:'<p>正文</p>'}, (_url, options) => {
      assert.equal(options.headers.Cookie,undefined);
      options.lookup('example.com',{all:true},(_err, addresses) => { pinned=addresses; });
    })
  });
  assert.equal(pinned[0].address,'8.8.8.8'); assert.match(page.html,/正文/);
  await assert.rejects(fetchPage('https://example.com',new AbortController().signal, {
    lookup: async () => [{address:'8.8.8.8',family:4}],
    request: fakeRequest({statusCode:302,headers:{location:'http://169.254.169.254/latest/meta-data'}})
  }),/内网/);
  await assert.rejects(fetchPage('https://example.com',new AbortController().signal, {
    lookup: async () => [{address:'127.0.0.1',family:4}], request: () => { throw Error('must not connect'); }
  }),/内网/);
});
