// Exercise the real main process with isolated local data and no visible windows/network.
const {app, BrowserWindow, session, screen, ipcMain, globalShortcut, protocol} = require('electron');
protocol.registerSchemesAsPrivileged([{scheme:'plana',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true,corsEnabled:true}}]);
protocol.registerSchemesAsPrivileged = () => {};
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const directory = process.env.PLANA_SMOKE_USER_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'plana-windows-'));
app.setPath('userData', directory);
fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({...require('../settings.cjs').defaults, duoEnabled:true, duoEvents:true, panelOpacity:.96, transitionsEnabled:false, agentEnabled:false}));
const materials = [], shapes = [], shortcuts = new Map();
let cursor = {x:-20000,y:-20000}, state, catalog;
const visible = new Set(), streams = new Set(), errors = [];
app.on('browser-window-created', (_event, window) => {
  window.showInactive = window.show = () => visible.add(window);
  window.hide = () => visible.delete(window);
  window.isVisible = () => visible.has(window);
  window.focus = () => {};
  const material = window.setBackgroundMaterial.bind(window), shape = window.setShape.bind(window);
  window.setBackgroundMaterial = value => {materials.push({id:window.id,value});material(value);};
  window.setShape = value => {shapes.push({id:window.id,value});shape(value);};
  window.webContents.on('console-message', event => {if (event.level === 'error') errors.push(event.message);});
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  const start = Date.now();
  while (Date.now() - start < 30000) {if (await check()) return; await delay(80);}
  throw Error('Timed out: ' + label);
}
app.whenReady().then(async () => {
  try {
    const {catalogFor} = await import(pathToFileURL(path.resolve(__dirname, '../../model-data.mjs')));
    catalog = catalogFor(path.resolve(__dirname, '../../public'));
    state = {character:'plana',revision:0,expression:'00',mouth:0,mouthMode:'auto',closedMouth:catalog.plana.closed,openMouth:catalog.plana.open,zoom:1,x:0,y:0,gazeX:0,gazeY:0,halo:'normal',headTilt:0,bodyLean:0,intensity:.5};
    const cloud = session.fromPartition('persist:plana-cloud');
    cloud.fetch = async (url, options = {}) => {
      const route = new URL(url).pathname;
      if (route === '/api/events') return new Response(new ReadableStream({start(controller){streams.add(controller);controller.enqueue(new TextEncoder().encode(': ready\n\n'));},cancel(){}}), {headers:{'Content-Type':'text/event-stream'}});
      if (route === '/api/control') {
        state = {...state,...JSON.parse(options.body),revision:state.revision+1};
        for (const stream of streams) try {stream.enqueue(new TextEncoder().encode('event: state\ndata: '+JSON.stringify(state)+'\n\n'));} catch {}
      }
      const value = route === '/api/catalog' ? catalog : route === '/api/state' || route === '/api/control' ? state : route === '/api/inference/config' ? {chatReady:true} : {};
      return Response.json(value, {status:route === '/api/releases/latest' ? 503 : 200});
    };
    screen.getCursorScreenPoint = () => cursor;
    globalShortcut.register = (key,callback) => {shortcuts.set(key,callback);return true;}; // No real shortcut is registered.
    require(process.env.PLANA_SMOKE_APP || '../main.cjs');
    if (process.env.PLANA_SMOKE_VERSION) assert.equal(app.getVersion(),process.env.PLANA_SMOKE_VERSION);
    await until(() => BrowserWindow.getAllWindows().length === 3, 'single role, panel and bubble');
    const windows = BrowserWindow.getAllWindows();
    const plana = windows.find(w => w.getTitle() === '普拉娜');
    const panel = windows.find(w => w.getTitle() === '普拉娜 · 消息与设置');
    const run = code => panel.webContents.executeJavaScript(code);
    await until(() => run("document.getElementById('online').textContent==='云端已连接'"),'panel connected');
    const restored = await run('window.plana.initialize()');
    assert.equal(restored.panelOpacity,.34);assert.equal('duoEnabled' in restored,false);
    assert.equal(await run("document.getElementById('duoEnabled')"),null);
    assert.equal(BrowserWindow.getAllWindows().some(w=>w.getTitle()==='阿罗娜'),false);
    assert.equal(materials.filter(x=>x.id===panel.id).at(-1).value,'acrylic');
    assert.ok(shapes.some(x=>x.id===panel.id&&x.value.length>1));
    await assert.rejects(run('window.plana.configure({duoEnabled:true})'));
    console.log('PASS: old dual mode discarded, one character, native acrylic and clipped corners');
    shortcuts.get('Ctrl+Alt+M')();
    await run("document.getElementById('tab-settings').click()");
    const before = await run("document.getElementById('hide-panel').getBoundingClientRect().top");
    await run("document.querySelectorAll('.settings-card').forEach(x=>x.open=true);document.querySelector('main').scrollTop=99999");
    assert.equal(await run("document.getElementById('hide-panel').getBoundingClientRect().top"),before);
    await run('window.plana.configure({panelWidth:580,panelHeight:800})');
    assert.equal(panel.getBounds().width,580);assert.equal(panel.getBounds().height,800);
    const output=path.resolve(__dirname,'../../test-output/glass-019');fs.mkdirSync(output,{recursive:true});
    await run("document.querySelectorAll('.settings-card').forEach((x,i)=>x.open=i===0);document.querySelector('main').scrollTop=0");
    assert.equal(await run("getComputedStyle(document.body).borderRadius"),'28px');
    console.log('PASS: full panel resize, fixed close and pink settings');
    panel.hide();
    await until(()=>plana.webContents.executeJavaScript("Number(document.getElementById('canvas').dataset.frameCount)>15"),'model rendered');
    const originalBounds=plana.getBounds();
    cursor={x:originalBounds.x+40,y:originalBounds.y+400};
    const dragEvent={sender:plana.webContents,senderFrame:{url:'plana://desktop/display'}};
    ipcMain.emit('display:drag',dragEvent,'start');
    for(const offset of [40,100,260,-100,0]) {
      cursor={x:originalBounds.x+40+offset,y:originalBounds.y+400};
      await until(()=>plana.getBounds().x===originalBounds.x+offset,'drag position');
      assert.equal(plana.getBounds().width,originalBounds.width);
      assert.equal(plana.getBounds().height,originalBounds.height);
    }
    // Simulate a native DPI resize while dragging; it must not become saved size.
    plana.setSize(originalBounds.width+20,originalBounds.height+20);
    await until(()=>plana.getBounds().width===originalBounds.width,'drag corrects transient size');
    ipcMain.emit('display:drag',dragEvent,'end');
    const afterDrag=await run('window.plana.initialize()');
    assert.equal(afterDrag.width,originalBounds.width);assert.equal(afterDrag.height,originalBounds.height);
    console.log('PASS: repeated drag retains window dimensions and ignores transient resize preferences');
    await delay(300);
    const region=await plana.webContents.executeJavaScript("JSON.parse(document.getElementById('canvas').dataset.modelRect)"),bounds=plana.getBounds();
    cursor={x:Math.round(bounds.x+region.x+region.width/2),y:Math.round(bounds.y+region.y+region.height*.7)};
    await until(()=>run("document.body.classList.contains('quick')"),'hover composer');
    assert.equal(materials.filter(x=>x.id===panel.id).at(-1).value,'none');
    assert.equal(await run("document.getElementById('message').getClientRects().length"),1);
    shortcuts.get('Ctrl+Alt+M')();
    assert.equal(materials.filter(x=>x.id===panel.id).at(-1).value,'acrylic');
    await assert.rejects(run("window.plana.request('/api/chat',{character:'arona',text:'test'},'no-companion')"));
    assert.deepEqual(errors.filter(e=>!/Autofill|favicon/.test(e)),[]);
    console.log('PASS: quick composer drops acrylic and full settings restores it; companion request rejected');
    app.exit(0);
  } catch(error) {console.error(error.stack);app.exit(1);}
});
