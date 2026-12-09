import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSpeech, speechSegments } from '../public/speech-segments.js';
import { decodeChatResponse } from '../public/chat-protocol.js';
import { Conversation } from '../public/conversation.js';

const segments = [
  { reply: '我知道了，老师。', speech: 'わかりました、先生。' },
  { reply: '接下来需要我做什么呢？', speech: '次は何をすればよいでしょうか？' }
];
const answer = { reply: segments.map(s => s.reply).join(''), speech: segments.map(s => s.speech).join(''), segments, control: { emotion: 'neutral' } };

test('sentence boundaries preserve commas, decimals, closing quotes and final fragments', () => {
  assert.deepEqual(splitSpeech('我知道了，老师。所以您需要我接下来做什么呢？'), ['我知道了，老师。', '所以您需要我接下来做什么呢？']);
  assert.deepEqual(splitSpeech('值为3.14。老师说：“好了！” Next. 最后'), ['值为3.14。', '老师说：“好了！”', 'Next.', '最后']);
  assert.deepEqual(splitSpeech('先生、わかりました。次はどうしますか？'), ['先生、わかりました。', '次はどうしますか？']);
  assert.deepEqual(splitSpeech('你好！！再见。'), ['你好！！', '再见。']);
  const long = '很长的内容'.repeat(30);
  assert.equal(splitSpeech(long).join(''), long);
  assert.ok(splitSpeech(long).every(s => Array.from(s).length <= 60));
});

test('paired translations are validated; legacy unequal sentences stay together', () => {
  assert.deepEqual(decodeChatResponse(JSON.stringify(answer), 'plana').segments, segments);
  assert.throws(() => decodeChatResponse(JSON.stringify({ ...answer, reply: '被替换' }), 'plana'), /一致/);
  assert.throws(() => decodeChatResponse(JSON.stringify({ ...answer, segments: [] }), 'plana'), /1–4/);
  assert.throws(() => decodeChatResponse(JSON.stringify({ ...answer, segments: [{ ...segments[0], control: {mouth:1} }, segments[1]] }), 'plana'), /控制字段/);
  assert.deepEqual(speechSegments({ reply: '一句。', speech: '二つ。文です。' }), [{ reply: '一句。', speech: '二つ。文です。' }]);
});

test('one valid segment is decoded and played once with its matching subtitle',async()=>{
  const single={...answer,...segments[0],segments:[segments[0]]};
  const decoded=decodeChatResponse(JSON.stringify(single),'plana');
  assert.deepEqual(speechSegments(decoded),[segments[0]]);
  const spoken=[],subtitles=[];
  const conversation=new Conversation({
    request:async(route,body)=>route==='/api/chat'?decoded:body.text,
    prepare:async()=>{},stop:()=>{},status:()=>{},reply:()=>{},
    pose:async value=>{if(value.subtitle)subtitles.push(value.subtitle);},
    play:async(value,_signal,onStarted)=>{spoken.push(value);await onStarted();}
  });
  await conversation.run('你好','plana',true);
  assert.deepEqual(spoken,[single.speech]);assert.deepEqual(subtitles,[single.reply]);
  assert.throws(()=>decodeChatResponse(JSON.stringify({...single,segments:Array(5).fill(segments[0])}),'plana'),/1–4/);
  assert.throws(()=>decodeChatResponse(JSON.stringify({...single,segments:[{...segments[0],speech:' '}]}),'plana'),/1–240/);
});

test('sentence controls use the same rig constraints and legacy segments remain unchanged',()=>{
  const control={emotion:'happy',intensity:.45,halo:'happy',blush:0,sweat:0,actions:[]};
  const rich={...answer,segments:[{...segments[0],control},segments[1]]};
  assert.equal(decodeChatResponse(JSON.stringify(rich),'plana').segments[0].control.emotion,'happy');
  assert.deepEqual(decodeChatResponse(JSON.stringify(rich),'plana').segments[1],segments[1]);
  for(const bad of [{emotion:'unknown'},{mouth:1},{halo:'unsupported'},{actions:['stop']},{tears:.5},{intensity:2},null]){
    assert.throws(()=>decodeChatResponse(JSON.stringify({...answer,segments:[{...segments[0],control:bad},segments[1]]}),'plana'));
  }
});

test('sentence expressions switch only when their audio starts and clear previous effects',async()=>{
  const parts=[{...segments[0],control:{emotion:'embarrassed',intensity:.4,halo:'normal',sweat:.2,blush:0,actions:[]}},
    {...segments[1],control:{emotion:'happy',intensity:.5,halo:'happy',sweat:0,blush:0,actions:['blink']}}];
  const poses=[],actions=[];let index=0;
  const c=new Conversation({request:async(route,body)=>{if(route==='/api/chat')return {...answer,segments:parts};if(route==='/api/action')actions.push(body.action);return 'wav';},
    prepare:async()=>{},stop:()=>{},status:()=>{},reply:()=>{},pose:async value=>poses.push(value),
    play:async(_value,_signal,onStarted)=>{
      const part=parts[index++];assert.notEqual(poses.at(-1).subtitle,part.reply);
      await onStarted();assert.equal(poses.at(-1).subtitle,part.reply);assert.equal(poses.at(-1).emotion,part.control.emotion);assert.equal(poses.at(-1).sweat,part.control.sweat);
    }});
  await c.run('继续聊聊','plana',true,true);
  assert.deepEqual(poses.filter(p=>p.subtitle).map(p=>p.emotion),['embarrassed','happy']);
  assert.deepEqual(actions,['blink']);
});

test('one chat generation uses paired subtitles and prefetch without adding pauses between audio', async () => {
  const events = [];
  const conversation = new Conversation({
    request: async (route, body) => { events.push([route, body.text]); return route === '/api/chat' ? answer : body.text; },
    prepare: async () => {}, stop: () => {}, begin: () => {}, status: () => {}, reply: () => {},
    pose: async value => { if (value.subtitle) events.push(['subtitle', value.subtitle]); },
    play: async (value, signal, onStarted, wait) => { assert.equal(wait, true); events.push(['play', value]); await onStarted(); events.push(['end', value]); },
    pause: async () => { throw new Error('Artificial pauses must not run'); }
  });
  await conversation.run('接下来呢？', 'plana', true);
  assert.equal(events.filter(e => e[0] === '/api/chat').length, 1);
  assert.deepEqual(events.filter(e => e[0] === 'subtitle').map(e => e[1]), segments.map(s => s.reply));
  assert.ok(events.findIndex(e => e[0] === '/api/tts' && e[1] === segments[1].speech) < events.findIndex(e => e[0] === 'end'));
  assert.equal(events.filter(e => e[0] === 'play').length, 2);
});

