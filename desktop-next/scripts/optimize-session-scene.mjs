// Keep the approved artwork and interaction code intact; only replace the
// expensive rendering paths. Fail on source drift instead of shipping a partial fix.
export function optimizeSessionScene(source){
  let script=source;
  const replace=(before,after)=>{
    if(script.split(before).length!==2)throw Error(`Scene render integration point changed: ${before.slice(0,100)}`);
    script=script.replace(before,after);
  };
  replace("import assets from './assets.js';","import assets from './assets.js';\nimport {CONTEXT_OPTIONS,renderSize,createFrameGate,sceneMesh,scannerBounds} from './render-budget.js';");
  replace('let scannerImage;',`let scannerImage;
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
scene.addEventListener('webglcontextlost',event=>{event.preventDefault();pauseFrames();if(!stopped)error('动画图形上下文已中断，请关闭连接窗口后重试。');});`);
  replace("scene.getContext('webgl',{alpha:false,antialias:true,preserveDrawingBuffer:true})","scene.getContext('webgl',CONTEXT_OPTIONS)");
  replace('const v=[],nx=190,ny=108;for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const l=x/nx,r=(x+1)/nx,t=y/ny,b=(y+1)/ny;v.push(l,t,r,t,l,b,l,b,r,t,r,b);}meshCount=v.length/2;',
    'const mesh=sceneMesh();meshCount=mesh.indices.length;');
  replace('new Float32Array(v)','mesh.vertices');
  replace("gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);state.ready=true;",
    "gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);const index=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);bind(0,'image');bind(1,'blinkAtlas');bind(2,'masks');bind(3,'cloth');bind(4,'lidSkin');bind(5,'gazeAperture');bind(6,'lidIris');bind(7,'mouthAtlas');resizeScene();state.ready=true;");
  replace("$('loading').hidden=true;requestAnimationFrame(frame);}","$('loading').hidden=true;queueFrame();}");
  replace('function frame(now){const sec=', 'function frame(now){frameRequest=0;if(stopped||document.hidden)return;queueFrame();if(!frameGate.accept(now))return;const sec=');
  replace('const ratio=Math.min(devicePixelRatio||1,2),width=Math.max(W,Math.round(scene.clientWidth*ratio)),height=Math.max(H,Math.round(width*H/W));if(scene.width!==width||scene.height!==height){scene.width=fx.width=width;scene.height=fx.height=height;gl.viewport(0,0,width,height);}',
    'const width=scene.width,height=scene.height;');
  replace("bind(0,'image');bind(1,'blinkAtlas');bind(2,'masks');bind(3,'cloth');bind(4,'lidSkin');bind(5,'gazeAperture');bind(6,'lidIris');bind(7,'mouthAtlas');gl.uniform1f(uniforms.mouthShape",
    'gl.uniform1f(uniforms.mouthShape');
  replace('gl.drawArrays(gl.TRIANGLES,0,meshCount);','gl.drawElements(gl.TRIANGLES,meshCount,gl.UNSIGNED_SHORT,0);');
  replace("drawFX(width,height);state.rendered=true;$('progressFill').style.transform=`scaleX(${state.progress})`;$('progress').setAttribute('aria-valuenow',String(Math.round(state.progress*100)));requestAnimationFrame(frame);}",
    "drawFX(width,height);state.rendered=true;const progress=Math.round(state.progress*100);if(progress!==lastProgress){lastProgress=progress;$('progressFill').style.transform=`scaleX(${state.progress})`;$('progress').setAttribute('aria-valuenow',String(progress));}}");
  // Cache each small scanner cutout, including its glow, once. Previously every
  // cross/frame copied the full 1892x1080 image through a shadow/clip operation.
  replace("function originalPart(kind,alpha=1,glow=0){ctx.save();ctx.globalAlpha=Math.max(0,alpha);ctx.shadowColor='#fff4ff';ctx.shadowBlur=glow;",
    "function paintPart(ctx,kind,glow=0){ctx.save();ctx.shadowColor='#fff4ff';ctx.shadowBlur=glow;");
  replace("function ringProgress(progress){",`const scannerSprites=new Map();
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
function ringProgress(progress){`);
  replace('function drawFX(width,height){ctx.setTransform(width/W,0,0,height/H,0,0);ctx.clearRect(0,0,W,H);',
    'function drawFX(width,height){if(!fxVisible&&state.phase!==\'holding\')return;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,fx.width,fx.height);ctx.setTransform(width/W,0,0,height/H,-fxBounds.x*width/W,-fxBounds.y*height/H);fxVisible=state.phase===\'holding\';');
  return script;
}
