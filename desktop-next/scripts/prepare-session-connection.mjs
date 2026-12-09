import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {optimizeSessionScene} from './optimize-session-scene.mjs';

// Import the user's current approved scene. The generated files are shipped
// with the application; builds and installed clients do not need this source.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.resolve(root,'../output/plana-fingerprint/index.html');
const dest=path.join(root,'public/session-connection');
// Source checkouts ship the approved scene; research output stays local.
if(!fs.existsSync(source)){
  const bundled=path.join(root,'assets/session-connection');
  if(!fs.existsSync(path.join(bundled,'index.html')))throw Error('Missing bundled session connection scene');
  fs.cpSync(bundled,dest,{recursive:true});
}else{
const html=fs.readFileSync(source,'utf8');
const assetMatch=html.match(/const assets=(\{[^\n]+\});/);
if(!assetMatch)throw Error('The approved scene asset manifest is missing');
const assets=JSON.parse(assetMatch[1]);
fs.mkdirSync(dest,{recursive:true});
for(const [name,value] of Object.entries(assets)){
  if(typeof value!=='string'||!value.startsWith('data:'))continue;
  const [,mime,data]=value.match(/^data:([^;]+);base64,(.+)$/s)||[];
  const ext={'image/webp':'webp','image/png':'png','audio/wav':'wav','audio/mpeg':'mp3','audio/ogg':'ogg'}[mime];
  if(!ext)throw Error(`Unsupported scene asset: ${name} (${mime})`);
  const filename=`${name}.${ext}`;
  fs.writeFileSync(path.join(dest,filename),Buffer.from(data,'base64'));
  assets[name]=`./${filename}`;
}
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(assetMatch[0],`import assets from './assets.js';\nimport {embedded,send,finish,cancel} from './channel.js';`);
// Fail loudly when the reference changes an integration point; silently
// missing a replacement can break audio completion or cancel handling.
function replaceOnce(before,after){
  if(script.split(before).length!==2)throw Error(`Scene integration point changed: ${before}`);
  script=script.replace(before,after);
}
replaceOnce("if(new URLSearchParams(location.search).has('clean'))", "if(embedded||new URLSearchParams(location.search).has('clean'))");
replaceOnce("function transition(phase,message){state.phase=phase;", "function transition(phase,message){send('phase',{phase});state.phase=phase;");
replaceOnce("audioContext.decodeAudioData(base64Bytes(assets.voice).buffer)", "fetch(assets.voice).then(response=>{if(!response.ok)throw Error('确认语音加载失败');return response.arrayBuffer();}).then(bytes=>audioContext.decodeAudioData(bytes))");
replaceOnce("state.audioReady=true;return buffer;});", "state.audioReady=true;return buffer;}).catch(error=>{unlockPromise=null;throw error;});");
// Preserve the new natural mouth settling. An embedded scene may finish only
// after the real audio-ended event and its final mouth transition, never the
// standalone page's elapsed-duration fallback.
replaceOnce("if(state.phase==='speaking'&&!state.audioPlaying&&$('retryAudio').hidden&&((state.voiceEndedAt!==undefined&&mouthMotion.shape===0&&!mouthMotion.transition)||(state.voiceEndedAt===undefined&&state.elapsed-state.voiceAt>assets.voiceDuration+.4)))reset(false);",
  "if(state.phase==='speaking'&&!state.audioPlaying&&$('retryAudio').hidden){const settled=state.voiceEndedAt!==undefined&&mouthMotion.shape===0&&!mouthMotion.transition;if(embedded){if(settled)finish();}else if(settled||(state.voiceEndedAt===undefined&&state.elapsed-state.voiceAt>assets.voiceDuration+.4))reset(false);}");
replaceOnce("function error(message){", "function error(message){send('error',{message});");
replaceOnce("state.ready=true;window.planaUnlock.ready=true;", "state.ready=true;window.planaUnlock.ready=true;send('ready');");
replaceOnce("if(e.key==='Escape'){centerGaze();", "if(e.key==='Escape'){if(embedded){reset();cancel();return;}centerGaze();");
script+=`\nif(embedded){
 document.body.classList.add('embedded');
 document.getElementById('sound').disabled=true;
 document.getElementById('voiceEnabled').disabled=true;
 for(const id of ['menu','auto']){const control=document.getElementById(id);if(control)control.hidden=true;}
 document.getElementById('finger').focus({preventScroll:true});
 window.addEventListener('pagehide',()=>{stopVoice();void audioContext?.close();},{once:true});
}\n`;
fs.writeFileSync(path.join(dest,'scene.js'),optimizeSessionScene(script));
fs.copyFileSync(path.join(root,'assets/session-renderer/render-budget.js'),path.join(dest,'render-budget.js'));
fs.writeFileSync(path.join(dest,'assets.js'),`export default ${JSON.stringify(assets)};\n`);
fs.writeFileSync(path.join(dest,'scene.css'),html.match(/<style>([\s\S]*?)<\/style>/)[1]+`
.standalone .shell{width:100%;min-width:0}
.standalone .stage{width:100%}
.embedded{display:block;width:100%;background:#191623;min-height:100%;overflow:hidden}
.embedded .shell{width:100%;margin:0;padding:0}
.embedded .stage{width:100%;max-height:none;box-shadow:none;aspect-ratio:1892/1080}
.embedded .scene{position:absolute;inset:0;width:100%;height:100%}
.embedded .overlay-button{display:none}
.embedded .finger:focus-visible{outline-color:#dbedff88;outline-offset:-5px}
`);
const page=html.replace(/<style>[\s\S]*?<\/style>/,'<link rel="stylesheet" href="./scene.css">').replace(/<script>[\s\S]*?<\/script>/,'<script type="module" src="./scene.js"></script>');
fs.writeFileSync(path.join(dest,'index.html'),page);
console.log(JSON.stringify({destination:dest,assets:Object.keys(assets),bytes:fs.readdirSync(dest).reduce((sum,name)=>sum+fs.statSync(path.join(dest,name)).size,0)}));
}
