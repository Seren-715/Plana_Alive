import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const source=await fs.readFile(new URL('../src/glass-frame.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {decodeGlassFrame}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('binary desktop frame uses the payload without image decoding or another copy',()=>{
 const buffer=new ArrayBuffer(20),header=new DataView(buffer);header.setUint32(0,2,true);header.setUint32(4,1,true);header.setUint32(8,1234,true);
 new Uint8Array(buffer,12).set([255,0,0,255,0,0,255,255]);
 const frame=decodeGlassFrame(buffer);assert.equal(frame.width,2);assert.equal(frame.height,1);assert.equal(frame.nativeMicros,1234);assert.equal(frame.pixels.buffer,buffer);assert.equal(frame.pixels[6],255);
});
test('hidden or stopped frame is empty; malformed and oversized frames cannot allocate a canvas',()=>{
 assert.equal(decodeGlassFrame(new ArrayBuffer(0)),null);assert.throws(()=>decodeGlassFrame(new ArrayBuffer(4)));
 const buffer=new ArrayBuffer(12),header=new DataView(buffer);header.setUint32(0,999999,true);header.setUint32(4,999999,true);assert.throws(()=>decodeGlassFrame(buffer));
 header.setUint32(0,20,true);header.setUint32(4,20,true);assert.throws(()=>decodeGlassFrame(buffer));
});
