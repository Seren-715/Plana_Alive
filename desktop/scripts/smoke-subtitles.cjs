const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'plana-subtitles-')));
app.whenReady().then(async () => {
  let window;
  try {
    window = new BrowserWindow({ width: 300, height: 150, show: false, transparent: true,
      webPreferences: { preload: path.resolve(__dirname, '../preload-bubble.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    ipcMain.on('bubble:resized', () => {});
    await window.loadFile(path.resolve(__dirname, '../ui/bubble.html'));
    const run = code => window.webContents.executeJavaScript(code);
    const update = async value => {
      window.webContents.send('bubble:update', value);
      await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    };
    const long = '老师，这里是需要完整保留在聊天记录中的长回复。'.repeat(15);
    await update({ text: long, side: 'left', fontSize: 16, maxHeight: 112, maxLines: 3 });
    const metrics = await run(`(()=>{const text=document.getElementById('text'),card=document.getElementById('bubble'),css=getComputedStyle(text);return {
      lines:css.webkitLineClamp,lineHeight:parseFloat(css.lineHeight),height:text.getBoundingClientRect().height,
      cardHeight:card.getBoundingClientRect().height,fullText:text.textContent,visible:card.classList.contains('visible')}})()`);
    assert.equal(metrics.lines, '3'); assert.ok(metrics.height <= metrics.lineHeight * 3 + 1);
    assert.ok(metrics.cardHeight <= 92); assert.equal(metrics.fullText, long); assert.equal(metrics.visible, true);
    await new Promise(resolve => setTimeout(resolve, 200));
    fs.mkdirSync(path.resolve(__dirname, '../../test-output'), { recursive: true });
    fs.writeFileSync(path.resolve(__dirname, '../../test-output/subtitles-compact.png'), (await window.webContents.capturePage()).toPNG());
    await update({ text: '', side: 'left', fontSize: 16, maxHeight: 112, maxLines: 3 });
    assert.equal(await run("document.getElementById('bubble').classList.contains('visible')"), false);
    await update({ text: long, side: 'right', fontSize: 24, maxHeight: 112, maxLines: 2 });
    assert.equal(await run("getComputedStyle(document.getElementById('text')).webkitLineClamp"), '2');
    console.log('PASS: long subtitles clamp to three compact lines, preserve full text, hide and honor new layout settings');
    window.destroy(); app.exit(0);
  } catch (error) { console.error(error.stack); window?.destroy(); app.exit(1); }
});
