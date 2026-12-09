const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {roomId,createLiveRoom}=require('../live-room.cjs');
const {EventEmitter}=require('node:events');
test('Bilibili room accepts only room identifiers and the exact live hostname',()=>{
  assert.equal(roomId('123456'),'123456');assert.equal(roomId('https://live.bilibili.com/123?from=feed'),'123');
  for(const value of ['https://evil.invalid/123','https://live.bilibili.com.evil.invalid/123','javascript:alert(1)','0','123/../../a'])assert.throws(()=>roomId(value));
});
test('live browser has no privileged bridge; stop clears state; frames require the explicit option',async()=>{
  let options,current;
  class Window extends EventEmitter{
    constructor(opts){super();options=opts;current=this;this.webContents=new EventEmitter();Object.assign(this.webContents,{session:{setPermissionRequestHandler:()=>{}},setAudioMuted:value=>assert.equal(value,true),setWindowOpenHandler:()=>{},executeJavaScript:async()=>({messages:[],video:null})});}
    setMenu(){}async loadURL(url){this.url=url;}isDestroyed(){return !!this.destroyed;}destroy(){this.destroyed=true;this.emit('closed');}
  }
  const room=createLiveRoom({BrowserWindow:Window});assert.equal(room.running,false);await room.start('123');assert.equal(room.running,true);
  assert.equal(options.webPreferences.nodeIntegration,false);assert.equal(options.webPreferences.sandbox,true);assert.equal(options.webPreferences.preload,undefined);
  assert.equal(await room.frame(),null);assert.equal((await room.poll()).running,true);room.stop();assert.equal(current.destroyed,true);assert.equal(room.running,false);assert.equal((await room.poll()).running,false);
});
test('live sampling is bounded, respects active conversation and discards old work on stop',async()=>{
  const code=fs.readFileSync(path.join(__dirname,'../ui/live-controller.js'),'utf8');
  const {createLiveController}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  let clock=1000,blocked=true,batch=[],replies=[];
  const live=createLiveController({now:()=>clock,random:()=>0,poll:async()=>({running:true,room:'123',messages:batch.splice(0)}),blocked:()=>blocked,reply:async value=>replies.push(value)});
  live.start({probability:.5,interval:15});batch.push({text:'弹幕',at:clock});clock+=6000;await live.tick();assert.equal(replies.length,0);
  blocked=false;await live.tick();assert.equal(replies.length,1);batch.push({text:'下一条',at:clock});await live.tick();assert.equal(replies.length,1);
  clock+=15001;await live.tick();assert.equal(replies.length,2);batch.push({text:'过期',at:0});clock+=70000;await live.tick();assert.equal(replies.length,2);
  live.stop();batch.push({text:'停止后',at:clock});await live.tick();assert.equal(replies.length,2);
});

test('frame capture failure still permits a text-only live reply',async()=>{
  const code=fs.readFileSync(path.join(__dirname,'../ui/live-controller.js'),'utf8');
  const {createLiveController}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  let clock=1000,reply;
  const live=createLiveController({now:()=>clock,random:()=>0,poll:async()=>({running:true,room:'123',messages:[{text:'晚上好',at:clock}]}),blocked:()=>false,frame:async()=>{throw Error('capture unavailable');},reply:async value=>{reply=value;}});
  live.start({probability:1,interval:15});clock+=6000;await live.tick();
  assert.equal(reply.message,'晚上好');assert.equal(reply.frame,undefined);assert.equal(live.inspect().replied,1);
});

test('local chat reader survives empty batches and backs off a failed poll',async()=>{
  const code=fs.readFileSync(path.join(__dirname,'../ui/live-controller.js'),'utf8');
  const {createLiveController}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  let clock=1000,calls=0,fail=true,batch=[],statuses=[],replies=[];
  const live=createLiveController({now:()=>clock,random:()=>0,blocked:()=>false,changed:s=>statuses.push(s),reply:async c=>replies.push(c),poll:async()=>{calls++;if(fail)throw Error('network');return {running:true,room:'123',chatFound:true,source:'livehime-local-ocr',messages:batch.splice(0)};}});
  live.start({probability:1,interval:15});await live.tick();clock+=1000;await live.tick();assert.equal(calls,1);
  fail=false;clock+=10000;await live.tick();assert.equal(calls,2);assert.equal(live.inspect().source,'livehime-local-ocr');assert.equal(live.inspect().chatFound,true);assert.equal(live.inspect().received,0);
  batch.push({text:'第一条新弹幕',at:clock});await live.tick();assert.equal(live.inspect().received,1);assert.equal(replies[0].message,'第一条新弹幕');assert.equal(statuses.at(-1).source,'livehime-local-ocr');
});

test('direct messages reply immediately, preserve text and respect a one second interval',async()=>{
  const code=fs.readFileSync(path.join(__dirname,'../ui/live-controller.js'),'utf8');
  const {createLiveController}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  let clock=1000,batch=[],replies=[];
  const live=createLiveController({now:()=>clock,random:()=>0,blocked:()=>false,
    poll:async()=>({running:true,source:'bilibili-direct',chatFound:true,messages:batch.splice(0)}),reply:async value=>replies.push(value)});
  live.start({probability:1,interval:1});batch.push({text:'直接收到的弹幕：你好',at:clock});await live.tick();
  assert.equal(replies[0].message,'直接收到的弹幕：你好');assert.equal(replies[0].frame,undefined);
  batch.push({text:'第二条',at:clock});await live.tick();assert.equal(replies.length,1);
  clock+=1000;await live.tick();assert.equal(replies[1].message,'第二条');
  live.stop();await live.tick();assert.equal(replies.length,2);
});
