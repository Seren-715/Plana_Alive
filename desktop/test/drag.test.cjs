const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('drag preserves initial dimensions, repairs native size drift and stops writing bounds at rest', () => {
  let bounds = {x:100,y:100,width:420,height:640}, cursor = {x:120,y:140}, writes=0;
  const context = {
    settings:{clickThrough:false,windowLocked:false}, drag:{cursor:{...cursor},bounds:{...bounds},moved:false},
    screen:{getCursorScreenPoint:()=>cursor}, panel:null, modelGeometry:null,
    updateBubble(){}, display:{isDestroyed:()=>false,getBounds:()=>({...bounds}),
      setBounds:next=>{bounds={...next};writes++;},webContents:{send(){}}}
  };
  const source=fs.readFileSync(path.resolve(__dirname,'../main.cjs'),'utf8');
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function trackDesktop()'),source.indexOf('function installDisplayProtocol()')),context);
  const tick=()=>vm.runInContext('trackDesktop()',context);
  tick(); assert.equal(writes,0);
  for(let i=1;i<=120;i++) {
    cursor={x:120-i*15,y:140+i*3};tick();
    assert.deepEqual(bounds,{x:100-i*15,y:100+i*3,width:420,height:640});
  }
  const before=writes;
  for(let i=0;i<100;i++) tick();
  assert.equal(writes,before,'stationary pointer must not repeatedly reposition the native window');
  bounds.width+=20; bounds.height+=30; tick();
  assert.equal(bounds.width,420);assert.equal(bounds.height,640);
  context.settings.windowLocked=true;cursor={x:0,y:0};tick();
  assert.equal(writes,before+1);
  context.drag=null;context.settings.windowLocked=false;bounds.width=560;tick();
  assert.equal(bounds.width,560,'explicit resizing outside a drag remains available');
});
