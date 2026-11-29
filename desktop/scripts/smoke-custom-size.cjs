// Exercise native form validation and settings IPC in the real hidden panel.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { defaults, validateSettings } = require('../settings.cjs');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'plana-custom-size-'));
app.setPath('userData', userData);
app.whenReady().then(async () => {
  try {
    let settings = { ...defaults }, calls = [];
    ipcMain.handle('panel:initialize', () => ({ ...settings, shortcuts: {}, cloud: 'local-fixture' }));
    ipcMain.handle('panel:configure', (_event, patch) => {
      settings = validateSettings(patch, settings); calls.push(patch);
      fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify(settings));
      return settings;
    });
    ipcMain.handle('panel:request', (_event, { route }) => {
      if (route === '/api/state') return { character: 'plana', revision: 0 };
      if (route === '/api/inference/config') return { chatReady: true };
      throw Error('Unexpected API ' + route);
    });
    const panel = new BrowserWindow({ show: false, webPreferences: {
      preload: path.resolve(__dirname, '../preload-panel.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false
    } });
    await panel.loadFile(path.resolve(__dirname, '../ui/index.html'));
    const run = code => panel.webContents.executeJavaScript(code);
    await run(`document.getElementById('tab-settings').click()`);
    const until = async predicate => {
      const start = Date.now();
      while (!await predicate()) {
        if (Date.now() - start > 5000) throw Error('Settings did not update');
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    };
    await until(() => run("document.getElementById('width').value === '420'"));
    await run(`document.getElementById('width').value=537; document.getElementById('height').value=783;
      document.getElementById('window-size-form').requestSubmit()`);
    await until(() => settings.width === 537 && settings.height === 783);
    await run(`document.getElementById('zoom-percent').value=137; document.getElementById('zoom-form').requestSubmit()`);
    await until(() => run("document.getElementById('zoom').value==='1.37'"));
    assert.equal(settings.zoom, 1.37);
    const count = calls.length;
    for (const value of ['', '49', '251', '137.5']) {
      await run(`document.getElementById('zoom-percent').value=${JSON.stringify(value)}; document.getElementById('zoom-form').requestSubmit()`);
    }
    await run(`document.getElementById('width').value=537.5; document.getElementById('window-size-form').requestSubmit()`);
    assert.equal(calls.length, count, 'Invalid fields must not reach IPC');
    await run(`document.getElementById('zoom').value=1.8; document.getElementById('zoom').dispatchEvent(new Event('input'));
      document.getElementById('x').value=.25; document.getElementById('x').dispatchEvent(new Event('input'));
      document.getElementById('zoom-percent').value=123; document.getElementById('zoom-form').requestSubmit()`);
    await until(() => settings.zoom === 1.23 && settings.x === .25);
    await new Promise(resolve => setTimeout(resolve, 220));
    assert.equal(settings.zoom, 1.23, 'Pending slider must not overwrite custom zoom');
    await run(`document.getElementById('zoom').value=2.1; document.getElementById('zoom').dispatchEvent(new Event('input'))`);
    assert.equal(await run("document.getElementById('zoom-percent').value"), '210');
    await until(() => settings.zoom === 2.1);
    await run(`document.querySelector('[data-size="300,460"]').click(); document.getElementById('reset-pose').click()`);
    await until(() => settings.width === 300 && settings.zoom === 1);
    assert.equal(await run("document.getElementById('zoom-percent').value"), '100');
    assert.equal(JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'))).zoom, 1);
    console.log('PASS: custom pixel sizes, zoom percentage, native validation, slider synchronization, presets and reset');
    panel.destroy(); app.exit(0);
  } catch (error) { console.error(error.stack); app.exit(1); }
});
