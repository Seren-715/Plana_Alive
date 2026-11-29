const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const {readScript}=require('../live-room.cjs');
app.whenReady().then(async()=>{
 let window;
 try{
  window=new BrowserWindow({show:false,width:640,height:480,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  await window.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<title>测试直播</title><video style="position:fixed;left:-10px;top:20px;width:800px;height:300px"></video><div class="chat-history-list"><div class="danmaku-item" data-danmaku="历史弹幕"></div></div>'));
  const run=code=>window.webContents.executeJavaScript(code);
  assert.equal((await run(readScript)).messages.length,0);
  await run(`const node=document.createElement('div');node.className='danmaku-item';node.innerHTML='<span class="danmaku-content">新弹幕</span>';document.body.append(node);`);
  await run('new Promise(resolve=>setTimeout(resolve,20))');
  const data=await run(readScript);
  assert.deepEqual(data.messages.map(x=>x.text),['新弹幕']);
  assert.equal(data.video.x,0);assert.ok(data.video.width<=640);
  assert.equal((await run(readScript)).messages.length,0);
  await run(`document.querySelectorAll('.danmaku-item')[1].querySelector('span').textContent='复用节点的新弹幕'`);
  await run('new Promise(resolve=>setTimeout(resolve,20))');
  assert.deepEqual((await run(readScript)).messages.map(x=>x.text),['复用节点的新弹幕']);
  await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  assert.equal((await window.webContents.capturePage(data.video,{stayHidden:true})).isEmpty(),false);
  console.log('PASS: existing chat discarded, new/recycled danmaku read once, video crop stays inside viewport');
  window.destroy();app.exit(0);
 }catch(e){console.error(e.stack);window?.destroy();app.exit(1);}
});
