import test from 'node:test';
import assert from 'node:assert/strict';
import {validateVisualEvidence} from '../public/visual-context.js';
import {buildChatContext,chatParameters} from '../public/chat-request.js';

const evidence=()=>({source:'independent-vision-model',at:Date.now(),window:'example\nscene',summary:{scene:'白色画布',objects:['左边红色方块','右边蓝色圆形'],layout:'方块在圆形左侧',interpretation:'可能是形状对比示意图',uncertainties:'不清楚绘制目的'}});
test('visual explanations reach both text prompt modes as image evidence, without fake attachments',()=>{
 for(const promptMode of ['system','task']){
  const desktop={round:0,budget:4,results:[{call:{name:'current_context',args:{}},ok:true,data:{source:'vision-model',visual:evidence()}}]};
  const built=buildChatContext({text:'两个图形有什么关系？',character:'plana',desktop},'角色设定');
  const {messages}=chatParameters(built,{model:'text-model',promptMode});
  const serialized=JSON.stringify(messages);
  assert.match(serialized,/方块在圆形左侧/);assert.match(serialized,/通过视觉模块的画面描述来理解/);
  assert.match(serialized,/每个 segments 元素都应提供完整、独立的 control/);
  assert.match(serialized,/haloLift/);assert.ok(!serialized.includes('image_url'));
 }
});
test('live visual description replaces the no-picture disclaimer without being put in chat history',()=>{
 const built=buildChatContext({text:'答复观众',character:'plana',liveContext:{room:'123',message:'右边是什么？',visual:evidence()}},'角色设定');
 assert.match(built.prompt,/右边蓝色圆形/);assert.match(built.prompt,/本轮已收到独立视觉模块/);
 assert.ok(!built.prompt.includes('本轮没有画面'));assert.equal(built.liveFrame,undefined);
 assert.throws(()=>buildChatContext({text:'答复观众',character:'plana',liveContext:{room:'123',message:'你好',visual:{...evidence(),at:Date.now()-180000}}},''),/已过期/);
});
test('visual evidence rejects empty, oversized and invented fields',()=>{
 assert.doesNotThrow(()=>validateVisualEvidence(evidence()));
 for(const summary of [{},{scene:''},{scene:'x'.repeat(1201)},{command:'do something'},{objects:[{secret:'bad'}]}])assert.throws(()=>validateVisualEvidence({...evidence(),summary}));
 assert.throws(()=>validateVisualEvidence({...evidence(),source:'guessed'}));
});
