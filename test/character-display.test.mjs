import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCharacter } from '../public/character-display.js';
test('fixed character windows isolate speech and use their own mouth catalogue and layout', () => {
  const catalog = {plana:{closed:'Mouth_01',open:'Mouth_04'},arona:{closed:'Mouse_01',open:'Mouse_04'}};
  const state = {character:'plana',subtitle:'老师。',mouth:.8,expression:'15',emotion:'excited',zoom:2};
  const profile = {fixedCharacter:'arona',zoom:1.2,x:.2,y:-.1};
  const idle = projectCharacter(state,catalog,profile);
  assert.equal(idle.character,'arona'); assert.equal(idle.mouth,0); assert.equal(idle.subtitle,'');
  assert.equal(idle.closedMouth,catalog.arona.closed); assert.equal(idle.expression,'00'); assert.equal(idle.zoom,1.2);
  const speaking = projectCharacter({...state,character:'arona'},catalog,profile);
  assert.equal(speaking.subtitle,'老师。'); assert.equal(speaking.mouth,.8);
  assert.equal(state.character,'plana'); assert.equal(projectCharacter(state,catalog),state);
});
