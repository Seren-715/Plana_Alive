const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { createApiStore, createChatRouter } = require('../ui/custom-api.js');
const { createDesktopAgent } = require('../ui/native-agent.js');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'plana-custom-api-panel-'));
app.setPath('userData', temp);
app.whenReady().then(async () => {
  let window;
  try {
    assert.equal(safeStorage.isEncryptionAvailable(), true);
    const { defaults, validateSettings } = require('../settings.cjs');
    const { createInference } = await import(pathToFileURL(path.resolve(__dirname, '../../inference.mjs')).href);
    const service = createInference(temp);
    const filename = path.join(temp, 'api.json');
    const store = createApiStore({ filename, safeStorage });
    const prompt = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../ui/shared/plana-prompt.json'), 'utf8')).systemPrompt;
    let calls = 0, cloudCalls = 0, settings = { ...defaults }, state = { character: 'plana', revision: 0 };
    const raw = { reply: '老师，我在。一起整理吧。', speech: '先生、ここにいます。一緒に整理しましょう。', control: { emotion: 'happy', headTilt: 3, actions: [] }, tools: [] };
    const router = createChatRouter({ store, prompt,
      fetchImpl: async (_url, options) => {
        calls++; assert.equal(options.headers.Authorization, 'Bearer fixture-ui-secret');
        assert.match(JSON.parse(options.body).messages[0].content, /角色扮演/);
        return Response.json({ choices: [{ message: { content: JSON.stringify(raw) } }] });
      }, cloudChat: async (body, signal) => {
        cloudCalls++; assert.doesNotMatch(JSON.stringify(body), /fixture-ui-secret/);
        return service.chat(body.externalReply ? body : { ...body, externalReply: JSON.stringify(raw) }, signal);
      } });
    const agent = createDesktopAgent({ app, shell: {}, enabled: () => true, cloudChat: router });
    ipcMain.handle('panel:initialize', () => ({ ...settings, customApi: store.publicConfig(), shortcuts: {}, cloud: 'fixture' }));
    ipcMain.handle('panel:configure', (_event, patch) => { settings = validateSettings(patch, settings); return settings; });
    ipcMain.handle('panel:api-configure', (_event, patch) => store.save(patch));
    ipcMain.handle('panel:request', async (_event, { route, body }) => {
      if (route === '/api/state') return state;
      if (route === '/api/inference/config') return { chatReady: store.publicConfig().channel === 'cloud' || store.publicConfig().ready };
      if (route === '/api/control') { state = { ...state, ...body, revision: state.revision + 1 }; return state; }
      if (route === '/api/chat') return agent.chat(body, new AbortController().signal);
      throw Error('Unexpected route ' + route);
    });
    window = new BrowserWindow({ show: false, width: 480, height: 780, webPreferences: { preload: path.resolve(__dirname, '../preload-panel.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    await window.loadFile(path.resolve(__dirname, '../ui/index.html'));
    const run = code => window.webContents.executeJavaScript(code);
    const until = async check => { const started = Date.now(); while (!await check()) { if (Date.now() - started > 6000) throw Error('Custom API panel timed out'); await new Promise(resolve => setTimeout(resolve, 20)); } };
    await until(() => run("document.getElementById('online').textContent==='云端已连接'"));
    await run(`document.getElementById('tab-settings').click();
      document.getElementById('api-channel').value='custom';document.getElementById('api-channel').dispatchEvent(new Event('change'));
      document.getElementById('api-url').value='https://fixture.example/v1';document.getElementById('api-model').value='deepseek-chat';
      document.getElementById('api-key').value='fixture-ui-secret';document.getElementById('api-form').requestSubmit()`);
    await until(() => store.publicConfig().channel === 'custom');
    await until(() => run("document.getElementById('api-status').textContent.includes('Key 已加密保存')"));
    assert.equal(await run("document.getElementById('api-key').value"), '');
    assert.doesNotMatch(fs.readFileSync(filename, 'utf8'), /fixture-ui-secret/);
    assert.equal(createApiStore({ filename, safeStorage }).provider().apiKey, 'fixture-ui-secret');
    await run("document.getElementById('tab-chat').click();document.getElementById('voice-enabled').checked=false;document.getElementById('message').value='你好';document.getElementById('send').click()");
    await until(() => state.subtitle === raw.reply);
    assert.equal(state.headTilt, 3); assert.equal(calls, 1); assert.equal(cloudCalls, 1);
    await until(() => run("document.getElementById('send').disabled===false"));
    await run("document.getElementById('tab-settings').click();document.getElementById('api-channel').value='cloud';document.getElementById('api-form').requestSubmit()");
    await until(() => store.publicConfig().channel === 'cloud');
    await until(() => run("document.getElementById('api-save').disabled===false"));
    await run("document.getElementById('api-clear-key').click()");
    await until(() => !store.publicConfig().hasApiKey);
    console.log('PASS: real Windows key encryption, channel form save/switch/clear, bundled prompt, custom generation, server validation and model-selected character pose');
    window.destroy(); app.exit(0);
  } catch (error) { console.error(error.stack); window?.destroy(); app.exit(1); }
});
