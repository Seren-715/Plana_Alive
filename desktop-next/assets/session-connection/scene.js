
'use strict';
import assets from './assets.js';
import {CONTEXT_OPTIONS,renderSize,createFrameGate,sceneMesh,scannerBounds} from './render-budget.js';
import {embedded,send,finish,cancel} from './channel.js';
const $=id=>document.getElementById(id), stage=$('stage'), scene=$('scene'), fx=$('fx'), ctx=fx.getContext('2d'), finger=$('finger');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const state={phase:'idle',ready:false,animate:true,autoBlink:true,voiceEnabled:true,amplitude:.72,holdStart:0,progress:0,successAt:0,voiceAt:0,elapsed:0,motionTime:0,blinkTime:0,lastBlink:-9,nextBlink:.85,pointerId:null,key:null,cancelAt:-9,audioReady:false,audioPlaying:false,cycle:0,history:[],gazeEnabled:true,gazeX:0,gazeY:0,gazeTargetX:0,gazeTargetY:0};
let scannerImage;
const frameGate=createFrameGate(),fxBounds=scannerBounds(assets.crosses);
let frameRequest=0,stopped=false,fxVisible=false,lastProgress=-1;
function queueFrame(){if(!stopped&&!document.hidden&&!frameRequest)frameRequest=requestAnimationFrame(frame);}
function pauseFrames(){cancelAnimationFrame(frameRequest);frameRequest=0;last=0;frameGate.reset();}
function resizeScene(){
 const {width,height}=renderSize(scene.clientWidth,devicePixelRatio||1);
 if(scene.width!==width||scene.height!==height){
  scene.width=width;scene.height=height;gl.viewport(0,0,width,height);
  fx.width=Math.max(1,Math.ceil(fxBounds.width*width/W));fx.height=Math.max(1,Math.ceil(fxBounds.height*height/H));
 }
}
Object.assign(fx.style,{left:100*fxBounds.x/1892+'%',top:100*fxBounds.y/1080+'%',width:100*fxBounds.width/1892+'%',height:100*fxBounds.height/1080+'%',right:'auto',bottom:'auto'});
const resizeObserver=new ResizeObserver(()=>{if(gl)resizeScene();});resizeObserver.observe(scene);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseFrames();else queueFrame();});
window.addEventListener('pagehide',()=>{stopped=true;pauseFrames();resizeObserver.disconnect();gl?.getExtension('WEBGL_lose_context')?.loseContext();},{once:true});
scene.addEventListener('webglcontextlost',event=>{event.preventDefault();pauseFrames();if(!stopped)error('动画图形上下文已中断，请关闭连接窗口后重试。');});
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));
function centerGaze(){state.gazeTargetX=state.gazeTargetY=0;}
function updateGaze(e){if(!state.gazeEnabled)return;const r=scene.getBoundingClientRect();state.gazeTargetX=clamp(((e.clientX-r.left)/r.width*W-780)/650,-1,1);state.gazeTargetY=clamp(((e.clientY-r.top)/r.height*H-430)/470,-1,1);}
stage.addEventListener('pointermove',updateGaze);stage.addEventListener('pointerdown',updateGaze);
stage.addEventListener('pointerleave',centerGaze);
$('gazeEnabled').onchange=e=>{state.gazeEnabled=e.target.checked;if(!state.gazeEnabled)centerGaze();};
const HOLD=3.3, W=1892,H=1080,center={x:1127,y:497};
let audioContext,voiceBuffer,voiceNode,analyser,voiceEnvelope=0,unlockPromise=null,gl,uniforms,textures,meshCount,last=0,audioError='';
window.planaUnlock={state,ready:false,holdSeconds:HOLD,cancel:()=>cancelHold(),reset:()=>reset(),assets:{voiceDuration:assets.voiceDuration}};
if(embedded||new URLSearchParams(location.search).has('clean'))document.body.classList.add('standalone');
$('animate').checked=state.animate;
function transition(phase,message){send('phase',{phase});state.phase=phase;state.history.push({phase,time:state.elapsed});if(state.history.length>30)state.history.shift();$('stage').classList.toggle('busy',phase!=='idle');$('topState').textContent={idle:'待机中',holding:'正在识别',success:'身份确认',speaking:'确认完毕'}[phase];if(message){$('statusText').textContent=message;$('statusLive').textContent=message;}finger.disabled=phase==='success'||phase==='speaking';}
function error(message){send('error',{message});$('error').hidden=false;$('error').textContent=message;}
function openSettings(){const hidden=!$('settings').hidden;$('settings').hidden=hidden;$('settingsButton').setAttribute('aria-expanded',String(!hidden));}
$('settingsButton').onclick=openSettings;
function updateSound(){ $('sound').textContent=state.voiceEnabled?'语音开启':'语音关闭';$('sound').setAttribute('aria-pressed',String(state.voiceEnabled));$('voiceEnabled').checked=state.voiceEnabled;}
$('sound').onclick=()=>{state.voiceEnabled=!state.voiceEnabled;updateSound();if(!state.voiceEnabled&&state.audioPlaying)stopVoice();};
$('voiceEnabled').onchange=e=>{state.voiceEnabled=e.target.checked;updateSound();if(!state.voiceEnabled&&state.audioPlaying)stopVoice();};
$('animate').onchange=e=>{state.animate=e.target.checked;};
function triggerBlink(){state.browFrom=state.browAmount||0;state.lastBlink=state.blinkTime;state.blinkElapsed=0;state.nextBlink=state.blinkTime+4.2+Math.random()*1.8;}
$('blinkPreview').onclick=triggerBlink;window.planaUnlock.blink=triggerBlink;
$('autoBlink').onchange=e=>state.autoBlink=e.target.checked;$('amplitude').oninput=e=>state.amplitude=+e.target.value/100;$('reset').onclick=()=>reset();
function base64Bytes(url){const raw=atob(url.split(',')[1]),data=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);return data;}
function primeAudio(){try{if(!audioContext){audioContext=new (window.AudioContext||window.webkitAudioContext)();analyser=audioContext.createAnalyser();analyser.fftSize=1024;analyser.connect(audioContext.destination);}const resumed=audioContext.resume();if(!unlockPromise)unlockPromise=fetch(assets.voice).then(response=>{if(!response.ok)throw Error('确认语音加载失败');return response.arrayBuffer();}).then(bytes=>audioContext.decodeAudioData(bytes)).then(buffer=>{voiceBuffer=buffer;state.audioReady=true;return buffer;}).catch(error=>{unlockPromise=null;throw error;});return Promise.all([resumed,unlockPromise]);}catch(e){audioError=e.message;return Promise.reject(e);}}
function stopVoice(){if(voiceNode){voiceNode.onended=null;try{voiceNode.stop()}catch{}voiceNode.disconnect();voiceNode=null;}state.audioPlaying=false;voiceEnvelope=0;resetSpeechMouth();}
async function playVoice(cycle){if(cycle!==state.cycle)return;delete state.voiceEndedAt;transition('speaking','確認完了です、先生。引き続き、お仕事をどうぞ。');state.voiceAt=state.elapsed;
 if(!state.voiceEnabled)return;
 try{await primeAudio();if(cycle!==state.cycle||state.phase!=='speaking')return;if(audioContext.state!=='running')throw Error('浏览器暂未允许播放');delete state.voiceEndedAt;voiceNode=audioContext.createBufferSource();voiceNode.buffer=voiceBuffer;voiceNode.connect(analyser);voiceNode.onended=()=>{if(cycle===state.cycle){state.audioPlaying=false;state.voiceEndedAt=state.elapsed;}};voiceNode.start();state.audioPlaying=true;$('retryAudio').hidden=true;$('speech').classList.remove('show');}catch(e){audioError=e.message;$('retryAudio').hidden=false;$('speech').classList.add('show');$('statusText').textContent='已确认。点击画面内按钮播放语音';}
}
$('retryAudio').onclick=()=>{primeAudio().then(()=>playVoice(state.cycle)).catch(()=>error('浏览器无法播放音频，请使用 Chrome 或 Edge 打开。'));};
function releaseCapture(){const id=state.pointerId;state.pointerId=null;state.key=null;if(id!==null&&finger.hasPointerCapture(id))finger.releasePointerCapture(id);}
function beginHold(){if(!state.ready||state.phase!=='idle')return false;state.cycle++;state.holdStart=performance.now()/1000;state.progress=0;state.cancelAt=-9;transition('holding','保持按住，正在识别指纹…');primeAudio().catch(()=>{});return true;}
function cancelHold(){if(state.phase!=='holding')return;state.cancelAt=state.elapsed;state.progress=0;releaseCapture();transition('idle','识别已取消，重新按住指尖即可开始');$('duration').textContent='HOLD · 3.3 SEC';$('progressFill').style.transform='scaleX(0)';$('progress').setAttribute('aria-valuenow','0');}
function complete(){if(state.phase!=='holding')return;state.progress=0;state.successAt=state.elapsed;releaseCapture();transition('success','指纹匹配完成');$('duration').textContent='HOLD · 3.3 SEC';}
function reset(stop=true){centerGaze();state.cycle++;if(stop)stopVoice();resetSpeechMouth();voiceEnvelope=0;releaseCapture();state.progress=0;state.audioPlaying=false;state.cancelAt=-9;$('speech').classList.remove('show');$('retryAudio').hidden=true;document.body.classList.remove('complete');$('duration').textContent='HOLD · 3.3 SEC';$('progressFill').style.transform='scaleX(0)';$('progress').setAttribute('aria-valuenow','0');transition('idle','按住普拉娜的指尖，开始指纹确认');}
finger.addEventListener('pointerdown',e=>{if(e.button!==0||state.pointerId!==null)return;e.preventDefault();if(beginHold()){state.pointerId=e.pointerId;finger.setPointerCapture(e.pointerId);}});
finger.addEventListener('pointermove',e=>{if(state.phase!=='holding'||e.pointerId!==state.pointerId)return;const r=finger.getBoundingClientRect(),pad=8;if(e.clientX<r.left-pad||e.clientX>r.right+pad||e.clientY<r.top-pad||e.clientY>r.bottom+pad)cancelHold();});
for(const type of ['pointerup','pointercancel','lostpointercapture'])finger.addEventListener(type,e=>{if(e.pointerId===state.pointerId)cancelHold();});
finger.addEventListener('keydown',e=>{if(![' ','Enter'].includes(e.key))return;e.preventDefault();if(e.repeat||state.key)return;if(beginHold())state.key=e.key;});
finger.addEventListener('keyup',e=>{if(e.key===state.key){e.preventDefault();cancelHold();}});finger.addEventListener('blur',()=>cancelHold());
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelHold();centerGaze();}});window.addEventListener('blur',()=>{cancelHold();centerGaze();});
window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(embedded){reset();cancel();return;}centerGaze();if(state.phase!=='idle')reset();else if(!$('settings').hidden)openSettings();}});
const vert=`precision highp float;attribute vec2 a;varying vec2 uv;uniform sampler2D masks,cloth;uniform float time,amp,active,voice;
void main(){uv=a;vec2 p=a*vec2(1892.,1080.);vec2 origin=p;vec3 m=texture2D(masks,a).rgb;vec4 c=texture2D(cloth,a);float t=time;float breath=sin(t*1.4);float lower=smoothstep(300.,900.,p.y);
// Separate, delayed movement for braid, loose strands, fringe, collar and ribbons.
// Root motion stays small; the hanging ends carry the visible sway.
p.x+=amp*(m.r*(sin(t*1.6+a.y*2.3)*(5.+15.*lower)+sin(t*.79)*3.)+m.g*sin(t*1.43+a.y*3.)*(4.+11.*lower)+m.b*sin(t*.91)*2.4+c.r*sin(t*.92+a.y)*2.8+c.g*(sin(t*1.6+.7)*13.+sin(t*.73)*3.)+c.b*sin(t*1.3)*7.);
p.y+=amp*(m.r*sin(t*1.5+.8)*4.5+m.g*sin(t*1.36+.5)*3.4-m.b*breath*1.7-c.r*breath*6.2+c.g*sin(t*1.45)*7.+c.b*sin(t*1.3+.5)*5.);
// The mouth is replaced as a texture attachment; do not stretch the face.
float border=smoothstep(0.,28.,origin.y)*smoothstep(0.,28.,1080.-origin.y)*smoothstep(0.,24.,origin.x)*smoothstep(0.,24.,1892.-origin.x);p=mix(origin,p,border);
gl_Position=vec4(p.x/946.-1.,1.-p.y/540.,0.,1.);}`;
const frag=`precision highp float;varying vec2 uv;uniform sampler2D image,lidSkin,mouthAtlas,blinkAtlas,gazeAperture,lidIris;uniform float blink,brow,voice,mouthShape,speaking;uniform vec2 gaze,mouthScale;
vec4 blinkFrame(vec2 p,float frame){
 vec2 local=(p-vec2(520.,290.))/vec2(510.,270.);
 vec2 cell=vec2(mod(frame,4.),floor(frame/4.));
 return texture2D(blinkAtlas,(cell+clamp(local,vec2(.0005),vec2(.9995)))/vec2(4.,6.));
}
vec4 gazeFrame(vec2 p,float frame){vec2 local=(p-vec2(520.,290.))/vec2(510.,270.);return texture2D(gazeAperture,(vec2(mod(frame,4.),floor(frame/4.))+clamp(local,vec2(.0005),vec2(.9995)))/vec2(4.,6.));}
void main(){vec2 p=uv*vec2(1892.,1080.);
 // A small local displacement lets the visible original eyebrow settle with
 // the lids, without moving the forehead, fringe or replacing its fine line.
 float browY=282.+.0026*(p.x-864.)*(p.x-864.);
 float browWeight=smoothstep(765.,787.,p.x)*(1.-smoothstep(868.,890.,p.x))*(1.-smoothstep(5.,17.,abs(p.y-browY)));
 vec4 color=texture2D(image,uv-vec2(0.,2.4*brow*browWeight/1080.));
 if(blink>0.&&p.x>=520.&&p.x<1030.&&p.y>=290.&&p.y<560.){
  float frame=clamp(blink,0.,1.)*20.;float start=floor(frame);
  vec4 eye=mix(blinkFrame(p,start),blinkFrame(p,min(20.,start+1.)),fract(frame));
  // Start at the exact original texels before the high resolution animation
  // plate gains coverage; resampling must not pop on the first closing frame.
  color.rgb=mix(color.rgb,eye.rgb,eye.a*smoothstep(0.,.025,blink));
 }
 if(length(gaze)>.0001&&p.x>=520.&&p.x<1030.&&p.y>=290.&&p.y<560.){
   float frame=clamp(blink,0.,1.)*20.;float start=floor(frame);
   vec4 aperture=mix(gazeFrame(p,start),gazeFrame(p,min(20.,start+1.)),fract(frame));
   vec2 shift=gaze*vec2(9.,4.5);
   vec4 iris=texture2D(lidIris,(p-shift)/vec2(1892.,1080.));
   color.rgb=mix(color.rgb,mix(aperture.rgb,iris.rgb,iris.a),aperture.a);
 }
 if((voice>.035||speaking>.5)&&p.x>732.&&p.x<815.&&p.y>558.&&p.y<640.){
   color=texture2D(lidSkin,uv);
   // Gradually settle the current mouth to the next size before changing art.
   vec2 local=(p-vec2(774.,597.))/(vec2(68.)*mouthScale)+vec2(.5);
   if(local.x>=0.&&local.x<=1.&&local.y>=0.&&local.y<=1.){
     vec4 mouth=texture2D(mouthAtlas,vec2((local.x+mouthShape)/5.,local.y));
     color=mix(color,vec4(mouth.rgb,1.),mouth.a);
   }
 }
 gl_FragColor=color;}`;
async function init(){scannerImage=new Image();scannerImage.src=assets.scanner;await scannerImage.decode();gl=scene.getContext('webgl',CONTEXT_OPTIONS);if(!gl)throw Error('无法启用动画，请使用支持 WebGL 的 Chrome 或 Edge。');const compile=(type,src)=>{const shader=gl.createShader(type);gl.shaderSource(shader,src);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));return shader;};const program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vert));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,frag));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);uniforms={};for(const n of ['masks','cloth','image','lidSkin','lidIris','mouthAtlas','blinkAtlas','gazeAperture','gaze','mouthShape','mouthScale','speaking','time','amp','active','blink','brow','voice'])uniforms[n]=gl.getUniformLocation(program,n);textures={};await Promise.all(['image','masks','cloth','lidSkin','lidIris','mouthAtlas','blinkAtlas','gazeAperture'].map(async name=>{const img=new Image();img.src=assets[name];await img.decode();const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);textures[name]=tex;}));const mesh=sceneMesh();meshCount=mesh.indices.length;const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);const a=gl.getAttribLocation(program,'a');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);const index=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);bind(0,'image');bind(1,'blinkAtlas');bind(2,'masks');bind(3,'cloth');bind(4,'lidSkin');bind(5,'gazeAperture');bind(6,'lidIris');bind(7,'mouthAtlas');resizeScene();state.ready=true;window.planaUnlock.ready=true;send('ready');$('loading').hidden=true;queueFrame();}
function bind(unit,name){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[name]);gl.uniform1i(uniforms[name],unit);}
const timeData=new Float32Array(1024),spectrum=new Float32Array(512);
// Give the fine brow line its own slower motion, including a gradual return.
function browPose(t,from=0){
 const ease=x=>x*x*(3-2*x);
 if(t<0)return from;
 if(t<.72)return from+(1-from)*ease(t/.72);
 if(t<.84)return 1;
 if(t<1.52)return 1-ease((t-.84)/.68);
 return 0;
}
const mouthSizes=[[8,5],[9,6],[20,17],[11,5],[8,5]];
const mouthMotion={shape:0,width:8,height:5,candidate:0,stableSince:0,changedAt:-Infinity,transition:null};
function resetSpeechMouth(){Object.assign(mouthMotion,{shape:0,width:8,height:5,candidate:0,stableSince:0,changedAt:-Infinity,transition:null});state.mouthShape=0;delete state.voiceEndedAt;}
function speechShape(amount,features,now){
 const candidate=amount<(mouthMotion.shape===0?.14:.1)?0:amount<.3?1:features.brightness>.6?4:features.roundness>.6?2:3;
 if(candidate!==mouthMotion.candidate){mouthMotion.candidate=candidate;mouthMotion.stableSince=now;}
 const moving=mouthMotion.transition;
 if(moving){
  const t=Math.min(1,Math.max(0,(now-moving.start)/moving.duration)),ease=t*t*(3-2*t);
  mouthMotion.width=moving.from[0]+(moving.to[0]-moving.from[0])*ease;
  mouthMotion.height=moving.from[1]+(moving.to[1]-moving.from[1])*ease;
  if(t===1){mouthMotion.shape=moving.target;mouthMotion.changedAt=now;mouthMotion.transition=null;}
 }
 if(!mouthMotion.transition&&candidate!==mouthMotion.shape&&now-mouthMotion.stableSince>=.1&&now-mouthMotion.changedAt>=.24){
  const to=mouthSizes[candidate],shrinking=to[0]*to[1]<mouthMotion.width*mouthMotion.height;
  mouthMotion.transition={start:now,duration:candidate===0?.28:shrinking?.24:.14,from:[mouthMotion.width,mouthMotion.height],to,target:candidate};
  if(mouthMotion.shape===0)mouthMotion.shape=candidate;
 }
 state.mouthShape=mouthMotion.shape;
 return state.mouthShape;
}
function frame(now){frameRequest=0;if(stopped||document.hidden)return;queueFrame();if(!frameGate.accept(now))return;const sec=now/1000,dt=last?Math.min(sec-last,.25):0;last=sec;state.elapsed=sec;if(state.animate)state.motionTime+=dt;state.blinkTime+=dt;
 const follow=1-Math.exp(-dt*8);state.gazeX+=(state.gazeTargetX-state.gazeX)*follow;state.gazeY+=(state.gazeTargetY-state.gazeY)*follow;
 if(state.phase==='holding'){state.progress=Math.min(1,(sec-state.holdStart)/HOLD);if(state.progress>=1)complete();else if(dt>0){$('duration').textContent=Math.floor(state.progress*100)+'%';}}
 if(state.phase==='success')playVoice(state.cycle);
 if(state.phase==='speaking'&&!state.audioPlaying&&$('retryAudio').hidden){const settled=state.voiceEndedAt!==undefined&&mouthMotion.shape===0&&!mouthMotion.transition;if(embedded){if(settled)finish();}else if(settled||(state.voiceEndedAt===undefined&&state.elapsed-state.voiceAt>assets.voiceDuration+.4))reset(false);}
 if(state.autoBlink&&state.animate&&state.blinkTime>=state.nextBlink)triggerBlink();
 if(Number.isFinite(state.blinkElapsed))state.blinkElapsed+=Math.min(dt,.045);
 const bt=state.blinkElapsed??99;
 // Slow continuous eyelid travel: .62s close, .12s rest, .52s reopen.
 const ease=x=>x*x*(3-2*x);
 let blink=bt<0?0:bt<.62?ease(bt/.62):bt<.74?1:bt<1.26?1-ease((bt-.74)/.52):0;
 window.planaUnlock.blinkAmount=blink;
 state.browAmount=browPose(bt,state.browFrom||0);
 window.planaUnlock.browAmount=state.browAmount;
 gl.uniform1f(uniforms.brow,state.browAmount);
 let articulation={roundness:0,brightness:0},speechLevel=0;
 if(state.audioPlaying&&analyser){
  analyser.getFloatTimeDomainData(timeData);let energy=0;for(const n of timeData)energy+=n*n;
  speechLevel=Math.min(.96,1-Math.exp(-Math.max(0,Math.sqrt(energy/timeData.length)-.009)*12));
  analyser.getFloatFrequencyData(spectrum);let low=0,middle=0,high=0;
  for(let i=1;i<spectrum.length;i++){const hz=i*audioContext.sampleRate/1024;if(hz<180||hz>7500)continue;const energy=10**(spectrum[i]/10);if(hz<1100)low+=energy;else if(hz<3000)middle+=energy;else high+=energy;}
  const total=low+middle+high+1e-12;articulation={roundness:low/total,brightness:high/total};
 }
 voiceEnvelope+=(speechLevel-voiceEnvelope)*(1-Math.exp(-dt/(speechLevel>voiceEnvelope?.065:.20)));
 if(voiceEnvelope<.005)voiceEnvelope=0;
 if(speechLevel<.04)articulation=state.articulation||articulation;state.speechLevel=speechLevel;state.articulation=articulation;
 const width=scene.width,height=scene.height;
 gl.uniform1f(uniforms.time,state.motionTime);gl.uniform1f(uniforms.amp,state.amplitude);gl.uniform1f(uniforms.blink,blink);gl.uniform2f(uniforms.gaze,state.gazeX,state.gazeY);gl.uniform1f(uniforms.voice,voiceEnvelope);gl.uniform1f(uniforms.mouthShape,speechShape(voiceEnvelope,articulation,sec));gl.uniform2f(uniforms.mouthScale,mouthMotion.width/mouthSizes[mouthMotion.shape][0],mouthMotion.height/mouthSizes[mouthMotion.shape][1]);gl.uniform1f(uniforms.speaking,state.phase==='speaking'?1:0);gl.drawElements(gl.TRIANGLES,meshCount,gl.UNSIGNED_SHORT,0);
 drawFX(width,height);state.rendered=true;const progress=Math.round(state.progress*100);if(progress!==lastProgress){lastProgress=progress;$('progressFill').style.transform=`scaleX(${state.progress})`;$('progress').setAttribute('aria-valuenow',String(progress));}}
// These sprites are the original screenshot's UI pixels, kept in their original positions.
function paintPart(ctx,kind,glow=0){ctx.save();ctx.shadowColor='#fff4ff';ctx.shadowBlur=glow;
 if(kind==='frame'){ctx.beginPath();ctx.rect(1068,437,118,13);ctx.rect(1068,545,118,12);ctx.rect(1068,450,13,95);ctx.rect(1175,450,11,95);ctx.clip();ctx.drawImage(scannerImage,0,0,W,H);}
 else if(kind==='ring')ctx.drawImage(scannerImage,1099,465,57,62,1099,465,57,62);
 else {const [x,y]=kind;ctx.drawImage(scannerImage,x-12,y-12,24,24,x-12,y-12,24,24);}
 ctx.restore();}
const scannerSprites=new Map();
function originalPart(kind,alpha=1,glow=0){
 const roundedGlow=Math.round(glow),key=JSON.stringify([kind,roundedGlow]);let sprite=scannerSprites.get(key);
 if(!sprite){
  const box=kind==='frame'?[1068,437,118,120]:kind==='ring'?[1099,465,57,62]:[kind[0]-12,kind[1]-12,24,24];
  const pad=16,canvas=document.createElement('canvas');canvas.width=box[2]+pad*2;canvas.height=box[3]+pad*2;
  const brush=canvas.getContext('2d');brush.translate(pad-box[0],pad-box[1]);paintPart(brush,kind,roundedGlow);
  sprite={canvas,x:box[0]-pad,y:box[1]-pad};scannerSprites.set(key,sprite);
 }
 ctx.save();ctx.globalAlpha=Math.max(0,alpha);ctx.drawImage(sprite.canvas,sprite.x,sprite.y);ctx.restore();
}
function ringProgress(progress){ctx.save();ctx.beginPath();ctx.moveTo(1127,495);ctx.arc(1127,495,39,-Math.PI/2,-Math.PI/2+Math.PI*2*progress);ctx.closePath();ctx.clip();originalPart('ring',1,13);ctx.restore();}
function frameProgress(p){const perimeter=2*(112+112),distance=p*perimeter;ctx.save();ctx.beginPath();
 ctx.rect(1068,437,Math.min(118,distance+6),14);
 if(distance>112)ctx.rect(1174,437,13,Math.min(120,distance-112+6));
 if(distance>224)ctx.rect(1186-Math.min(118,distance-224+6),544,Math.min(118,distance-224+6),14);
 if(distance>336)ctx.rect(1068,557-Math.min(120,distance-336+6),14,Math.min(120,distance-336+6));
 ctx.clip();originalPart('frame',1,12);ctx.restore();}
function drawFX(width,height){if(!fxVisible&&state.phase!=='holding')return;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,fx.width,fx.height);ctx.setTransform(width/W,0,0,height/H,-fxBounds.x*width/W,-fxBounds.y*height/H);fxVisible=state.phase==='holding';
 // No scanner pixels at rest, on cancellation, or after the 3.3-second sequence.
 if(state.phase!=='holding')return;
 const age=Math.max(0,state.elapsed-state.holdStart),clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>1-Math.pow(1-clamp(x),3);
 const opening=ease(age/.8),alpha=clamp(age/.16);
 ctx.save();ctx.translate(1127,495);ctx.scale(Math.max(.015,opening),Math.max(.015,opening));ctx.translate(-1127,-495);originalPart('ring',alpha,3*opening);ctx.restore();
 ctx.save();ctx.translate(1127,496);ctx.scale(1,Math.max(.004,opening));ctx.translate(-1127,-496);originalPart('frame',alpha,2*opening);ctx.restore();
 if(age>=.8){const spread=ease((age-.8)/.5),opacity=clamp((age-.8)/.22);
  for(const point of assets.crosses){const dx=(point[0]-1127)*(spread-1),dy=(point[1]-495)*(spread-1);ctx.save();ctx.translate(dx,dy);originalPart(point,opacity,2);ctx.restore();}
 }
}
init().catch(e=>{error(e.message);$('loading').hidden=true;});

if(embedded){
 document.body.classList.add('embedded');
 document.getElementById('sound').disabled=true;
 document.getElementById('voiceEnabled').disabled=true;
 for(const id of ['menu','auto']){const control=document.getElementById(id);if(control)control.hidden=true;}
 document.getElementById('finger').focus({preventScroll:true});
 window.addEventListener('pagehide',()=>{stopVoice();void audioContext?.close();},{once:true});
}
