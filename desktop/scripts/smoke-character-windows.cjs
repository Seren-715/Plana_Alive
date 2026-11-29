// Exercise the real main process with isolated local data and no visible windows/network.
const {app, BrowserWindow, session, screen, ipcMain, globalShortcut, protocol} = require('electron');
protocol.registerSchemesAsPrivileged([{scheme:'plana',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true,corsEnabled:true}}]);
protocol.registerSchemesAsPrivileged = () => {};
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plana-windows-'));
app.setPath('userData', directory);
fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({...require('../settings.cjs').defaults, duoEnabled:true, transitionsEnabled:false, agentEnabled:false}));
let cursor = {x:-20000,y:-20000}, state, catalog;
const visible = new Set(), streams = new Set(), errors = [];
app.on('browser-window-created', (_event, window) => {
  window.showInactive = window.show = () => visible.add(window);
  window.hide = () => visible.delete(window);
  window.isVisible = () => visible.has(window);
  window.focus = () => {};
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
    globalShortcut.register = () => false; // Never intercept the user's shortcuts.
    require('../main.cjs');
    await until(() => BrowserWindow.getAllWindows().length === 4, 'four windows');
    const windows = BrowserWindow.getAllWindows();
    const plana = windows.find(w => w.getTitle() === '普拉娜'), arona = windows.find(w => w.getTitle() === '阿罗娜');
    const panel = windows.find(w => w.getTitle() === '普拉娜 · 消息与设置'), bubble = windows.find(w => w.getTitle() === '普拉娜 · 对话气泡');
    const run = code => panel.webContents.executeJavaScript(code);
    const draw = (window, code) => window.webContents.executeJavaScript(code);
    await until(() => run("document.getElementById('online').textContent==='云端已连接'"), 'panel');
    for (const [window, role] of [[plana,'plana'],[arona,'arona']]) await until(() => draw(window, "document.getElementById('canvas').dataset.character==='"+role+"' && Number(document.getElementById('canvas').dataset.frameCount)>15"), role);
    const primaryBounds = plana.getBounds();
    await run('window.plana.configure({aronaWidth:500,aronaHeight:700,aronaZoom:1.2})');
    assert.equal(arona.getBounds().width,500); assert.deepEqual(plana.getBounds(),primaryBounds);
    arona.setPosition(arona.getBounds().x+20,arona.getBounds().y-10);
    await delay(400);
    const saved = JSON.parse(fs.readFileSync(path.join(directory,'settings.json')));
    assert.equal(saved.aronaWindowX, arona.getBounds().x); assert.equal(saved.aronaZoom,1.2); assert.equal(saved.zoom,1);
    console.log('PASS: real separate windows, independent native dimensions and persisted layout');
    const region = await draw(arona,"JSON.parse(document.getElementById('canvas').dataset.modelRect)");
    const area = arona.getBounds();
    cursor = {x:Math.round(area.x+region.x+region.width/2),y:Math.round(area.y+region.y+region.height*.7)};
    await until(() => run("document.getElementById('chat-character').value==='arona'"),'secondary hover chat target');
    cursor = {x:-20000,y:-20000};
    console.log('PASS: hovering Arona selects Arona in the shared composer');
    const beforeDrag = arona.getBounds(); let dragStarted = false;
    ipcMain.on('display:drag', (event, action) => {if(event.sender===arona.webContents && action==='start') dragStarted=true;});
    arona.webContents.sendInputEvent({type:'mouseDown',x:8,y:8,button:'left',clickCount:1});
    await until(() => dragStarted,'secondary transparent drag start');
    cursor = {x:cursor.x+35,y:cursor.y+20};
    await until(() => arona.getBounds().x === beforeDrag.x+35,'secondary drag position');
    arona.webContents.sendInputEvent({type:'mouseUp',x:8,y:8,button:'left',clickCount:1});
    assert.deepEqual(plana.getBounds(), primaryBounds);
    await run('window.plana.configure({windowLocked:true})');
    assert.equal(arona.isMovable(),false); assert.equal(plana.isMovable(),false);
    await run('window.plana.configure({windowLocked:false})');
    console.log('PASS: secondary transparent area drag and shared position lock');
    await run("window.plana.request('/api/control',{character:'arona',closedMouth:'"+catalog.arona.closed+"',openMouth:'"+catalog.arona.open+"',subtitle:'阿罗娜的测试字幕',mouth:.8},'fixture-state')");
    await until(() => bubble.isVisible(), 'secondary subtitle bubble');
    assert.equal(await draw(plana,"document.getElementById('subtitle').classList.contains('visible')"),false);
    assert.equal(await draw(arona,"document.getElementById('subtitle').textContent"),'阿罗娜的测试字幕');
    assert.equal(await draw(plana,"document.getElementById('canvas').dataset.character"),'plana');
    await until(() => draw(bubble,"document.getElementById('text').textContent==='阿罗娜的测试字幕'"),'bubble text');
    const aronaBounds=arona.getBounds(), b=bubble.getBounds();
    assert.ok(Math.abs((b.x+b.width/2)-(aronaBounds.x+aronaBounds.width/2))<aronaBounds.width);
    console.log('PASS: speaking role keeps its own model and owns the shared bubble');
    const restoredBounds = arona.getBounds();
    await run('window.plana.configure({duoEnabled:false})');
    assert.equal(arona.isDestroyed(),true); assert.equal(plana.isDestroyed(),false);
    await run('window.plana.configure({duoEnabled:true})');
    const restored = BrowserWindow.getAllWindows().find(w=>w.getTitle()==='阿罗娜');
    assert.deepEqual(restored.getBounds(),restoredBounds);
    await until(() => draw(restored,"document.getElementById('canvas').dataset.character==='arona' && Number(document.getElementById('canvas').dataset.frameCount)>15"),'restored model');
    assert.deepEqual(errors.filter(e=>!/Autofill|favicon/.test(e)),[]);
    console.log('PASS: companion toggle restores layout without closing Plana; no renderer errors');
    app.exit(0);
  } catch(error) {console.error(error.stack);app.exit(1);}
});
