import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
import {hitRenderedCharacter} from '../../public/hit-region.js';
const source=await fs.readFile(new URL('../src/character-hit.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {withinCharacter}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('only the rendered model and a small eight pixel edge can drag, even in a large window',()=>{
  const rect=JSON.stringify({x:160,y:80,width:180,height:430});
  assert.equal(withinCharacter(200,200,rect),true);
  assert.equal(withinCharacter(152,80,rect),true);
  for(const point of [[151,80],[349,200],[200,519],[0,0],[500,300]])assert.equal(withinCharacter(...point,rect),false);
});
test('unavailable model geometry cannot turn the blank window into a drag target',()=>{
  for(const rect of [undefined,'null','bad','{}','{"x":0,"y":0,"width":-1,"height":400}'])assert.equal(withinCharacter(0,0,rect),false);
});
test('transparent gaps inside the bounding rectangle do not drag; hit test scales with render resolution',()=>{
 const calls=[];let opaque=false;
 const gl={drawingBufferWidth:800,drawingBufferHeight:1200,RGBA:1,UNSIGNED_BYTE:2,readPixels:(...args)=>{calls.push(args.slice(0,4));if(opaque)args[6][3]=255;}};
 const canvas={clientWidth:400,clientHeight:600};
 assert.equal(hitRenderedCharacter(canvas,gl,100,200),false);
 assert.deepEqual(calls[0],[184,784,33,33]);
 opaque=true;assert.equal(hitRenderedCharacter(canvas,gl,100,200),true);
 assert.equal(hitRenderedCharacter(canvas,gl,-100,-100),false);
});
