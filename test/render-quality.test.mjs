import test from 'node:test';
import assert from 'node:assert/strict';
import {stabilizeClothing,createAtlasManager} from '../public/render-quality.js';

test('skirt decoration is stabilized without changing the skirt base, other slots or other characters',()=>{
  const slots=new Map(['Skirt_Original','Skirt_Pattern_01','Skirt_Pattern_02','L_Ribbon_Pattern_01'].map(name=>[name,{color:{a:1},attachment:{name}}]));
  const skeleton={findSlot:name=>slots.get(name)};
  stabilizeClothing(skeleton,'arona');assert.equal(slots.get('Skirt_Pattern_01').color.a,1);
  stabilizeClothing(skeleton,'plana');
  for(const name of ['Skirt_Pattern_01','Skirt_Pattern_02'])assert.equal(slots.get(name).color.a,0);
  for(const name of ['Skirt_Original','L_Ribbon_Pattern_01'])assert.equal(slots.get(name).color.a,1);
  assert.equal(slots.get('Skirt_Original').attachment.name,'Skirt_Original');
  stabilizeClothing({findSlot:()=>null},'plana');
});

test('atlas upload and restored textures use premultiplication and restore pixel-store state even after failure',()=>{
  let flag=false,fail=false;const uploads=[];
  const gl={UNPACK_PREMULTIPLY_ALPHA_WEBGL:1,getParameter:()=>flag,pixelStorei:(_key,value)=>{flag=value;}};
  class Texture{
    constructor(){this.update(false);}
    update(){uploads.push(flag);if(fail)throw Error('upload failed');}
  }
  const manager=createAtlasManager({webgl:{GLTexture:Texture,AssetManager:class{}}},gl);
  const texture=manager.textureLoader({});assert.deepEqual(uploads,[true]);assert.equal(flag,false);
  texture.update(false);assert.deepEqual(uploads,[true,true]);assert.equal(flag,false);
  fail=true;assert.throws(()=>texture.update(false),/upload failed/);assert.equal(flag,false);
});
