import {asLocalInput,type Reminder} from './reminders.ts';

type Draft={title?:string;when?:number;daily?:boolean;day?:string;period?:string};
export type ReminderIntent={draft:Draft;question?:string;cancelled?:true}|{item:Omit<Reminder,'id'|'last'>};
const num=String.raw`[0-9零〇一二两三四五六七八九十百]+`;
const date=String.raw`(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}[日号]|今天|今[早晚]|明天|明[早晚]|大后天|后天|(?:下|这|本)?(?:周|星期)[一二三四五六日天末])`;
const rel=new RegExp(`(?:再过|过|在)?\\s*(${num}(?:\\.\\d+)?|半)\\s*(?:个)?\\s*(小时|钟头|分鐘|分钟|秒钟|分|秒)(?:之?后|以后)`);
// A leading 过/再过 supplies the future direction even without a trailing 后.
const afterDelay=new RegExp(String.raw`(?:再过|过)\s*(${num}(?:\.\d+)?|半)\s*(?:个)?\s*(小时|钟头|分鐘|分钟|秒钟|分|秒)(?=\s*[,，、]?\s*(?:提醒|叫|喊|唤醒))`);
const delayEnd=String.raw`(?:之?后|以后|(?=\s*[,，、]?\s*(?:提醒|叫|喊|唤醒)))`;
const halfHourDelay=new RegExp(String.raw`(?:再过|过|在)?\s*(`+num+String.raw`)\s*(?:个)?\s*(?:半\s*(?:小时|钟头)|(?:小时|钟头)\s*半)\s*`+delayEnd);
const hours=String.raw`\s*(?:个)?\s*(?:小时|钟头)\s*`;
const minutes=String.raw`\s*(?:分鐘|分钟|分)\s*`;
const seconds=String.raw`\s*(?:秒钟|秒)\s*`;
const combinedDelay=new RegExp('(?:再过|过|在)?\\s*(?:('+num+'(?:\\.\\d+)?)'+hours+'(?:(?:('+num+')'+minutes+')(?:('+num+')'+seconds+')?|('+num+')'+seconds+')|('+num+')'+minutes+'('+num+')'+seconds+')'+delayEnd);
const abs=new RegExp(`(?:(${date})\\s*)?(早上|早晨|上午|中午|下午|傍晚|晚上|夜里|凌晨)?\\s*(${num})\\s*(?:[:：]\\s*(\\d{1,2})(?!\\d)|[点时](?:(半|一刻|三刻)|\\s*(${num})\\s*(?:分(?:钟)?)?)?)`);
const dateToken=new RegExp(date);
const periodToken=/早上|早晨|上午|中午|下午|傍晚|晚上|夜里|凌晨/;
const readDate=(s:string)=>dateToken.exec(s)?.[0];
const readPeriod=(s:string)=>periodToken.exec(s)?.[0];
const request=/(?:提醒(?:下|一下)?我|(?:叫醒|喊醒|唤醒|叫|喊)(?:一下)?我|(?:帮我|给我)(?:定|设|设置)(?:个|一个)?(?:闹钟|计时器)|(?:设(?:置|定)?|定|添加|加|建(?:立)?|创建|安排)[个一条下]*(?:定时任务|(?:定时)?提醒|闹钟|计时器)|定时任务|给我(?:设|定)[个一条]*闹钟)/;
const schedule=/(?:每天|每日)\s*/;
const words='零一二三四五六七八九';
function number(s:string){
 if(s==='半')return .5;
 if(/^\d+(?:\.\d+)?$/.test(s))return Number(s);
 const normalized=s.replace(/两/g,'二').replace(/〇/g,'零');
 if(!/[十百]/.test(normalized))return Number([...normalized].map(c=>words.indexOf(c)).join(''));
 let total=0, digit=0;
 for(const c of normalized){
  if(c==='十'||c==='百'){total+=(digit||1)*(c==='十'?10:100);digit=0;}
  else {digit=words.indexOf(c);if(digit<0)return NaN;}
 }
 return total+digit;
}
type ReadTime={range:string;at:number;error?:string};
function timeOf(s:string,now:number,daily:boolean):ReadTime|null{
 const badTime=(range:string,error:string)=>({range,at:NaN,error});
 const ambiguous='老师，请一次告诉我一个明确的提醒时间。';
 if(/(?:每(?:个?周|星期|月|年|隔|小时|分钟|晚|早)|工作日|下下(?:周|星期)|昨天|前天|昨晚|昨早|下个?月|明年|[一二两三四五六七八九十\d]+天后)/.test(s))return badTime('','老师，请说一个具体日期和时间，或者每天的固定时间。');
 const half=halfHourDelay.exec(s),combined=half?null:combinedDelay.exec(s);
 const relative=half??combined??rel.exec(s)??afterDelay.exec(s);
 if(relative){
  const rest=s.replace(relative[0],'');
  if(dateToken.test(rest)||abs.test(rest)||rel.test(rest)||afterDelay.test(rest)||combinedDelay.test(rest)||halfHourDelay.test(rest))return badTime(relative[0],ambiguous);
 }
 if(half||combined){
  const duration=half?(number(half[1])*60+30)*60000:
    (number(combined![1]??'0')*3600+number(combined![2]??combined![5]??'0')*60+number(combined![3]??combined![4]??combined![6]??'0'))*1000;
  return {range:(half??combined)![0],at:Math.ceil((now+duration)/1000)*1000,...(daily||!duration||duration>366*86400000?{error:'请给我一个有效的未来时间；每天重复请直接给具体几点。'}:{})};
 }
 const m=rel.exec(s)??afterDelay.exec(s);
 if(m){
  const amount=number(m[1]),factor=['小时','钟头'].includes(m[2])?3600000:m[2]==='分鐘'||m[2].startsWith('分')?60000:1000;
  const at=Math.ceil((now+amount*factor)/1000)*1000;
  return {range:m[0],at,...(daily||!amount||amount*factor>366*86400000?{error:'请给我一个有效的未来时间；每天重复请直接给具体几点。'}:{})};
 }
 const a=abs.exec(s);
 if(!a)return null;
 // Date and daypart may be separated from the clock by the user's request.
 const [raw,attachedDay,attachedPeriod,hour='',colon,quarter,minute]=a;
 const rest=s.replace(raw,'');
 const day=attachedDay||readDate(rest)||'',period=attachedPeriod||readPeriod(rest)||'';
 if(abs.test(rest)||[...s.matchAll(new RegExp(date,'g'))].length>1||
    [...s.matchAll(new RegExp(periodToken,'g'))].length>1||/(?:或(?:者)?|还是|到|至|[-~])\s*[零〇一二两三四五六七八九十\d]+\s*[点时]/.test(s.replace(raw,'')))return badTime(raw,ambiguous);
 let h=number(hour);
 const min=colon?+colon:quarter?({半:30,一刻:15,三刻:45}[quarter]??0):minute?number(minute):0;
 const p=period||(day.endsWith('晚')?'晚上':day.endsWith('早')?'早上':'');
 const bad=(error:string)=>({range:raw,at:NaN,error});
 if((day.endsWith('早')&&period&&!/上午|早晨|早上/.test(period))||(day.endsWith('晚')&&period&&!/晚上|夜里|傍晚/.test(period))||
    (/早上|早晨|上午|凌晨/.test(p)&&h>12)||(/下午|傍晚|晚上|夜里/.test(p)&&h===0))return bad('这个时间无效，老师能再说一下具体几点吗？');
 if(!Number.isInteger(h)||!Number.isInteger(min)||min>59||h>23||h<0||(h===0&&p!==""&&p!=="凌晨"))return bad('这个时间无效，老师能再说一下具体几点吗？');
 const midnightCarry=h===12&&/晚上|夜里/.test(p);
 if((p==='凌晨'&&h===12)||midnightCarry)h=0;
 else if(/下午|傍晚|晚上|夜里/.test(p)&&h<12)h+=12;
 else if(p==='中午'&&h<=2)h+=12;
 const d=new Date(now);
 if(day.includes('-')||day.includes('/')){
  const [y,m,dd]=day.split(/[-/]/).map(Number);d.setFullYear(y,m-1,dd);
  if(d.getMonth()!==m-1||d.getDate()!==dd)return bad('这个日期不存在，老师能再确认一下吗？');
 }else if(day.includes('月')){
  const [_,m,dd]=/(\d+)月(\d+)/.exec(day)!;d.setMonth(+m-1,+dd);
  if(d.getMonth()!==+m-1||d.getDate()!==+dd)return bad('这个日期不存在，老师能再确认一下吗？');
 }else if(day.startsWith('明'))d.setDate(d.getDate()+1);
 else if(day==='后天'||day==='大后天')d.setDate(d.getDate()+(day==='后天'?2:3));
 else if(/周|星期/.test(day)){
  if(day.endsWith('末'))return bad('周末是周六还是周日？老师告诉我具体哪一天吧。');
  const target='日一二三四五六'.indexOf(day.slice(-1).replace('天','日'));
  const mondayIndex=(d.getDay()+6)%7;
  const targetIndex=(target+6)%7;
  if(day.startsWith('下'))d.setDate(d.getDate()+7-mondayIndex+targetIndex);
  else if(/^[这本]/.test(day))d.setDate(d.getDate()-mondayIndex+targetIndex);
  else d.setDate(d.getDate()+(target-d.getDay()+7)%7);
 }
 if(midnightCarry)d.setDate(d.getDate()+1);
 d.setHours(h,min,0,0);
 if(d.getHours()!==h||d.getMinutes()!==min)return bad('这个本地时间不存在，请重新选择时间。');
 if(+d<=now){
  if(!day)d.setDate(d.getDate()+1);
  else if(/^(?:周|星期)/.test(day))d.setDate(d.getDate()+7);
  else return bad('这个时间已经过了，老师想改到什么时候？');
 }
 return {range:raw,at:+d};
}
const tidy=(t:string)=>t.replace(/^[\s，,：:。；;？！!?、]+|[\s，,：:。；;？！!?、]+$/g,'').trim();
const normalize=(text:string)=>text.normalize('NFKC').trim()
 .replace(/(?:不要|别)忘(?:了|记)(?=.{0,10}(?:提醒|叫我|叫醒|喊我|定时任务|闹钟))/gu,'记得');
function nonRequest(s:string){
 return /(?:不要|不用|不必|无需|不想|不需要|别|取消|删掉|删除|如何|怎么|示例|例子|比如|演示|假如|假设|查询|查看|有哪些|几个|有几个).{0,14}(?:设|定时|提醒|叫我|叫醒|喊我|闹钟|计时器)|^(?:如果|假如)|(?:定时任务|闹钟|提醒).{0,12}(?:是什么|怎么|如何|有哪些|在哪里|在哪|取消|删除|设置界面|功能|原理)/.test(s);
}
export function wantsReminder(text:string){
 const s=normalize(text);
 return request.test(s)&&!nonRequest(s);
}
// A bounded, topic-specific prefilter, NOT an authorization. Only the user's
// own short chat turn may be classified. No desktop data, tools or history.
export function maySuggestReminder(text:string){
 const s=normalize(text);
 if(!s||s.length>500||wantsReminder(s)||nonRequest(s)||/https?:\/\/|www\.|[<>{}\u0000-\u001f]|(?:不要|不用|不必|无需|取消|删除|算了)|(?:天气|气温|下雨|几点了|平时|习惯|通常|一般|例如|例句|举例|翻译|定时任务|代码|脚本)/i.test(s))return false;
 const direct=/(?:别让我忘|怕(?:我|自己)?忘|别让.{0,6}错过|别让.{0,6}睡过|到(?:时候|点|时).{0,12}(?:叫|喊|催|通知|告诉|说|提|敲|叮)|催(?:我|一下)|提(?:醒|我|个醒)|闹铃|闹钟|计时)/.test(s);
 const cue=/(?:别忘|记得|喊|叫醒|叫(?:一下|一声)|跟我说|告诉我|通知(?:我|一下)|敲(?:我|一下)|叮(?:我|一下)|帮我记)/.test(s);
 const clock=abs.test(s)||rel.test(s)||afterDelay.test(s)||halfHourDelay.test(s)||combinedDelay.test(s);
 return direct||cue&&(clock||dateToken.test(s)&&!/^告诉我/.test(s)||periodToken.test(s)||/过会|等会|一会|稍后/.test(s))||
   clock&&!schedule.test(s)&&!/[?？]$/.test(s)&&s.length<=240;
}
const cancel=/^(?:(?:这(?:个|条))?(?:定时任务|提醒|闹钟)?(?:还是)?(?:先)?(?:算了|不用|不要|不需要|没事|别|不|取消|撤销)(?:再)?(?:帮我|给我)?(?:设置|设定|设|创建|添加|建|定)?(?:这个|这条)?(?:定时任务|提醒我?|闹钟)?(?:了|吧|啦|了吧)?)[。！!，, ]*$/;
export function parseReminder(text:string,now=Date.now(),pending?:Draft,modelIntent=false):ReminderIntent|null{
 const s=normalize(text);
 const answer=s.replace(/^(?:普拉娜|谢谢(?:你)?)[\s,，。！!、]*/,'')
  .replace(/[\s,，。！!、]*(?:谢谢(?:你)?|多谢|辛苦了|普拉娜)(?:啦|了|哈)?[\s,，。！!、]*$/,'');
 if(pending&&cancel.test(answer))return {draft:{},cancelled:true,question:'好的，这条提醒没有创建。'};
 const fresh=wantsReminder(s)||(modelIntent&&maySuggestReminder(s));
 if(!fresh&&!pending||nonRequest(s))return null;
 // A reply may itself contain “提醒我”, e.g. “十分钟后提醒我” → “提醒我喝水”.
 // Reuse only missing fields; a new explicit time starts a separate request.
 const follow=!!pending&&(!fresh||!abs.test(s)&&!rel.test(s)&&!afterDelay.test(s)&&!halfHourDelay.test(s)&&!combinedDelay.test(s));
 const daily=!!(schedule.test(s)||follow&&pending?.daily);
 const day=readDate(s)??(follow?pending?.day:undefined);
 const period=readPeriod(s)??(follow?pending?.period:undefined);
 const previousDay=day&&!readDate(s)?day:'',previousPeriod=period&&!readPeriod(s)?period:'';
 const t=timeOf(previousDay+previousPeriod+s,now,daily);
 if(!fresh&&pending?.title&&!t&&!day&&!period)return null;
 if(!fresh&&!t&&/[?？]/.test(s))return null;
 const title=tidy((t?(previousDay+previousPeriod+s).replace(t.range,''):s)
  .replace(dateToken,'').replace(periodToken,'').replace(request,'').replace(schedule,'')
  .replace(/^(?:(?:普拉娜|请|能不能|可以|麻烦你|帮我|给我|记得|一下|到|在|把|去|帮忙)[，,：: ]*)+/,'')
  .replace(/(?:一下|一声|可以吗|好吗|行吗|的时候|时|吧|呀|哈|一下吧|谢谢)[。！？!?，, ]*$/,''));
 const draft:Draft={title:title||(/叫醒我|喊醒我|唤醒我/.test(s)?'起床':undefined)||(follow?pending?.title:undefined),
  when:t?t.error?undefined:t.at:follow&&!readDate(s)&&!readPeriod(s)?pending?.when:undefined,daily,
  ...(!t&&day?{day}:{}),...(!t&&period?{period}:{})};
 if(t?.error)return {draft,question:t.error};
 if(draft.when!==undefined&&draft.when<=now)return {draft:{...draft,when:undefined},question:'这个时间已经过了，老师想改到什么时候？'};
 if(!draft.when)return {draft,question:'老师，想什么时候提醒？比如「明晚九点半」或「20 分钟后」。'};
 if(!draft.title)return {draft,question:'老师，到时候要提醒你做什么？'};
 // This is only a timing/content hint; the model will distill even a long utterance into a short title.
 return {item:{title:draft.title,when:asLocalInput(new Date(draft.when),true),daily,...(daily?{}:{dueAt:draft.when}),kind:'auto',voice:true,custom:''}};
}
