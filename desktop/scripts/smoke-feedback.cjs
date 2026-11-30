const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), output = path.join(root, 'test-output/glass-019');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'plana-feedback-')));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function capture(window, file) {
  try { fs.writeFileSync(file, (await window.webContents.capturePage()).toPNG()); }
  catch (error) { if (error.message !== 'UnknownVizError') throw error; console.log('SKIP: hidden-window screenshot unavailable on this compositor'); }
}
app.whenReady().then(async () => {
  let server, panel, display;
  try {
    fs.mkdirSync(output, { recursive: true });
    const settings = { ...require('../settings.cjs').defaults, shortcuts: {}, cloud: 'fixture' };
    const { catalogFor } = await import(pathToFileURL(path.join(root, 'model-data.mjs')));
    const catalog = catalogFor(path.join(root, 'public'));
    let state = { character: 'plana', expression: '00', mouthMode: 'auto', mouth: 0, closedMouth: 'Mouth_01', openMouth: 'Mouth_04', gazeX: 0, gazeY: 0, zoom: 1, x: 0, y: 0, halo: 'normal', headTilt: 0, bodyLean: 0, intensity: .5, revision: 0 };
    ipcMain.handle('panel:initialize', () => settings);
    ipcMain.handle('panel:configure', (_event, patch) => Object.assign(settings, patch));
    ipcMain.handle('panel:request', (_event, { route, body }) => {
      if (route === '/api/state') return state;
      if (route === '/api/inference/config') return { chatReady: true };
      if (route === '/api/control') return state = { ...state, ...body, revision: state.revision + 1 };
      throw Error('Unexpected route ' + route);
    });
    const errors = [];
    const watch = window => { window.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message); }); };
    panel = new BrowserWindow({ show: false, width: 520, height: 760, useContentSize: true, transparent: true, frame: false, webPreferences: { offscreen: true, preload: path.join(root, 'desktop/preload-panel.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: false } }); watch(panel);
    await panel.loadFile(path.join(root, 'desktop/ui/index.html'));
    const run = code => panel.webContents.executeJavaScript(code);
    const until = async check => { const start = Date.now(); while (!await check()) { if (Date.now() - start > 20000) throw Error('Fixture timed out'); await delay(75); } };
    await until(() => run("document.getElementById('online').textContent==='云端已连接'"));
    await run("document.getElementById('tab-settings').click()");
    await delay(200);
    await run("document.querySelector('.settings-card').open=true");
    await capture(panel, path.join(output, 'settings.png'));
    const bounds = await run("(()=>{const r=document.getElementById('hide-panel').getBoundingClientRect();return {top:r.top,bottom:r.bottom};})()");
    await run("document.querySelectorAll('.settings-card').forEach(x=>x.open=true);document.querySelector('main').scrollTop=99999");
    assert.deepEqual(await run("(()=>{const r=document.getElementById('hide-panel').getBoundingClientRect();return {top:r.top,bottom:r.bottom};})()"), bounds);
    assert.ok(bounds.top >= 0 && bounds.bottom < 100);
    await run("document.getElementById('settings-search').value='字幕';document.getElementById('settings-search').dispatchEvent(new Event('input'))");
    assert.ok(await run("[...document.querySelectorAll('.settings-card:not([hidden])')].every(x=>x.textContent.includes('字幕'))"));
    await run("document.getElementById('settings-search').value='找不到的功能XYZ';document.getElementById('settings-search').dispatchEvent(new Event('input'))");
    assert.equal(await run("document.getElementById('settings-empty').hidden"), false);
    console.log('PASS: grouped/searchable settings and close button stays reachable after scrolling');
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/catalog' || url.pathname === '/api/state') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(url.pathname === '/api/catalog' ? catalog : state)); return; }
      if (url.pathname === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': connected\n\n'); return; }
      const file = path.join(root, 'public', url.pathname === '/display' ? 'index.html' : url.pathname.slice(1));
      if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
      res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    display = new BrowserWindow({ show: false, width: 760, height: 640, useContentSize: true, webPreferences: { offscreen: true, sandbox: true, backgroundThrottling: false } }); watch(display);
    const draw = code => display.webContents.executeJavaScript(code);
    await display.loadURL('http://127.0.0.1:' + server.address().port + '/display');
    await until(() => draw("Number(document.getElementById('canvas').dataset.frameCount)>15"));
    const configureRole = (window, role) => window.webContents.executeJavaScript('document.dispatchEvent(new CustomEvent("plana:desktop-config",{detail:' + JSON.stringify({ ...settings, fixedCharacter: role, renderScale: 1.5 }) + '}))');
    await configureRole(display, 'plana');
    await until(() => draw("document.getElementById('canvas').width===1140 && document.getElementById('canvas').height===960"));
    await capture(display, path.join(output, 'plana.png'));
    assert.equal(await run("document.getElementById('duoEnabled')"), null);
    assert.equal(await run("document.getElementById('chat-character')"), null);
    const appearance=await run("({radius:getComputedStyle(document.body).borderRadius,cardRadius:getComputedStyle(document.querySelector('.settings-card')).borderRadius,accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()})");
    assert.equal(appearance.radius,'28px');assert.equal(appearance.cardRadius,'25px');assert.equal(appearance.accent,'#d63196');
    const result = await draw('window.presenterDiagnostics()'); assert.equal(result.glError, 0);
    assert.deepEqual(errors.filter(e => !/Autofill|favicon/.test(e)), []);
    console.log('PASS: pink rounded settings, removed companion controls and single-model rendering');
    panel.destroy(); display.destroy(); server.closeAllConnections(); server.close(); app.exit(0);
  } catch (error) { console.error(error.stack); panel?.destroy(); display?.destroy(); server?.closeAllConnections(); server?.close(); app.exit(1); }
});
