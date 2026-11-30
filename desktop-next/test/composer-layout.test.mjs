import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/composer-layout.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {placeComposer}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('composer follows model center instead of window midpoint',()=>{
 const box=placeComposer({x:0,y:0,width:700,height:800},{x:40,y:40,width:270,height:650},340,52);
 assert.equal(box.left,12);assert.equal(box.width,340);assert.equal(box.top,736);
});
test('composer fits visible work area when bottom or right extends past taskbar or screen',()=>{
 const view={x:0,y:0,width:300,height:530};const box=placeComposer(view,{x:300,y:0,width:200,height:600},650,52,1000,-1000);
 assert.equal(box.width,276);assert.equal(box.left,12);assert.equal(box.top+52,518);
});
test('composer recalculates after resize and bounds migrated offsets on either side',()=>{
 for(const view of [{x:80,y:20,width:230,height:600},{x:0,y:0,width:420,height:640},{x:0,y:0,width:900,height:1000}])for(const x of [-1000,0,1000]){
  const b=placeComposer(view,null,340,52,x,1000);assert.ok(b.left>=view.x);assert.ok(b.left+b.width<=view.x+view.width);assert.ok(b.top>=view.y);assert.ok(b.top+52<=view.y+view.height);
 }
});
