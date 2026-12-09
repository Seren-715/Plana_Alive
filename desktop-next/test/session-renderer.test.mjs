import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameGate,renderSize,sceneMesh,scannerBounds,CONTEXT_OPTIONS} from '../assets/session-renderer/render-budget.js';

test('render budget caps pixel load at all screen DPIs without upscaling a small dialog',()=>{
  assert.deepEqual(renderSize(920,1),{width:920,height:525});
  assert.deepEqual(renderSize(400,1),{width:400,height:228});
  for(const dpi of [1,1.25,1.5,2,3,4])for(const cssWidth of [400,920,1920,3840]){
    const size=renderSize(cssWidth,dpi);
    assert(size.width<=1280);assert(size.width*size.height<940000);
    assert(Math.abs(size.height-size.width*1080/1892)<=.5);
  }
  assert.equal(CONTEXT_OPTIONS.antialias,false);
  assert.equal(CONTEXT_OPTIONS.preserveDrawingBuffer,false);
});

test('30 fps gate stays bounded across 60/120/144/165/240 Hz and resumes immediately',()=>{
  for(const hz of [30,60,120,144,165,240]){
    const gate=createFrameGate();let frames=0;
    for(let i=0;i<hz*10;i++)if(gate.accept(i*1000/hz))frames++;
    assert(frames>=295&&frames<=301,`${hz} Hz: ${frames} frames`);
    assert(gate.accept(60000),'resume after a pause');gate.reset();assert(gate.accept(60001));
  }
});

test('indexed mesh covers the whole image with consistent triangle winding and shared vertices',()=>{
  const {vertices,indices}=sceneMesh();
  assert.equal(vertices.length/2,5335);assert.equal(indices.length,31104);
  assert.deepEqual(Array.from(vertices.slice(0,2)),[0,0]);
  assert.deepEqual(Array.from(vertices.slice(-2)),[1,1]);
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3).map(v=>v*2);
    for(const n of [a,b,c])assert(n<vertices.length);
    const cross=(vertices[b]-vertices[a])*(vertices[c+1]-vertices[a+1])-(vertices[b+1]-vertices[a+1])*(vertices[c]-vertices[a]);
    assert(cross>0);
  }
});

test('local scanner canvas covers every cross, frame and glow without a full-frame overlay',()=>{
  const points=[[1072,238],[1284,238],[967,757],[1284,757]];
  const box=scannerBounds(points);
  assert(box.width*box.height<1892*1080/8);
  for(const [x,y] of [...points,[1068,437],[1186,557]]){
    assert(x-28>=box.x&&x+28<=box.x+box.width);
    assert(y-28>=box.y&&y+28<=box.y+box.height);
  }
});
