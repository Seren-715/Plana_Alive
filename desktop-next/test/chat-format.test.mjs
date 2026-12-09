import test from 'node:test';
import assert from 'node:assert/strict';
import {buildChatContext,chatFormatInstruction,chatParameters} from '../../public/chat-request.js';
import {validateClientReply} from '../../public/client-reply.js';

test('native DeepSeek requests avoid server JSON substitution in both prompt modes',()=>{
  for(const promptMode of ['system','task']){
    const built=buildChatContext({text:'你好',character:'plana'},'角色设定');
    const provider={model:'deepseek-flash',promptMode,temperature:.8};
    const {parameters,messages}=chatParameters(built,provider,{localValidation:true});
    assert.equal(parameters.response_format,undefined);
    assert.deepEqual(parameters.thinking,{type:'disabled'});
    assert.equal(parameters.max_tokens,4096);
    assert.match(messages[promptMode==='task'?messages.length-1:0].content,/输出格式检查/);
    assert.deepEqual(chatParameters(built,provider).parameters.response_format,{type:'json_object'},'legacy callers retain their existing mode');
    assert.ok(!JSON.stringify(chatParameters(built,{model:'other',promptMode},{localValidation:true})).includes('输出格式检查'));
  }
});

test('format examples pass the same application validation in manual, proactive and live requests',()=>{
  for(const body of [
    {text:'你好',character:'plana'},
    {text:'你好',character:'plana',desktop:{round:0,budget:4,results:[],capabilities:[]}},
    {text:'观察',character:'plana',desktop:{round:0,budget:4,results:[],capabilities:[],proactive:true}},
    {text:'回答',character:'plana',liveContext:{room:'123',message:'我通关了',performanceVersion:1}},
    {text:'接话',character:'arona',companionContext:{topic:'点心',previous:'喜欢什么点心？'}}
  ]){
    const built=buildChatContext(body,'角色设定');
    const example=JSON.parse(chatFormatInstruction(built).split('\n').at(-1));
    const answer=validateClientReply(JSON.stringify(example),body.character,built,body.desktop);
    assert.equal(Object.hasOwn(example,'quiet'),body.desktop?.proactive===true);
    assert.equal(Object.hasOwn(example,'tools'),Boolean(body.desktop));
    assert.ok(answer.segments.every(segment=>segment.control));
  }
});

test('ordinary prompts allow one segment while live performance keeps its requested minimum',()=>{
  const normal=buildChatContext({text:'你好',character:'plana'},'角色设定');
  assert.equal(normal.liveMinimumSegments,1);
  assert.match(normal.prompt,/segments 必须含 1 至/);
  assert.match(normal.prompt,/一句已足够时允许只回复一句/);
  const segment={reply:'你好。',speech:'こんにちは。',control:{emotion:'neutral'}};
  const content=JSON.stringify({...segment,segments:[segment]});
  assert.equal(validateClientReply(content,'plana',normal).segments.length,1);
  for(const [message,minimum] of [['你好',2],['我通关了',3]]){
    const live=buildChatContext({text:'回复',character:'plana',liveContext:{room:'123',message,performanceVersion:1}},'角色设定');
    assert.equal(live.liveMinimumSegments,minimum);
    assert.throws(()=>validateClientReply(content,'plana',live),/直播回复须满足分句数量/);
  }
});
