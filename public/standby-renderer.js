// Window-side resting pose, bundled from the supplied local preview.
const vertex=`precision mediump float;attribute vec2 a; varying vec2 uv; uniform float t,amp,motion,haloFloat,layer,pet,tap; uniform vec2 gaze,hairFlow,facePose;
void main(){uv=a;vec2 p=a*1024.;float head=1.-smoothstep(710.,900.,p.y);float b=sin(t*1.65);float turn=(sin(t*.52)*.005*motion+gaze.x*.012)*amp;vec2 q=p-vec2(520.,775.);p+=vec2(-q.y,q.x)*turn*head;p.x+=(sin(t*.71)*3.5*motion+gaze.x*12.)*head*amp;p.y+=(-b*12.*motion+gaze.y*7.)*head*amp;
float hair=smoothstep(595.,810.,p.y)*(1.-smoothstep(865.,935.,p.y));float side=1.-smoothstep(200.,340.,abs(p.x-520.));side=1.-side; p.x+=sin(t*1.12+a.y*5.)*3.7*side*hair*amp*motion;
float ribbon=(1.-smoothstep(290.,475.,p.x))*(1.-smoothstep(420.,620.,p.y));p.x+=sin(t*.9)*2.*ribbon*amp*motion;
vec2 n=p-vec2(530.,780.);float cuddle=pet*(.014+sin(t*4.)*.007)+tap*.012;p+=vec2(-n.y,n.x)*cuddle*head;p.y+=(pet*9.-tap*11.)*head;
float hairTips=smoothstep(490.,875.,a.y*1024.);float leftLock=(1.-smoothstep(210.,345.,a.x*1024.))*hairTips;float rightLock=smoothstep(805.,925.,a.x*1024.)*hairTips;float locks=leftLock+rightLock;
p.x+=(hairFlow.x+sin(t*2.7+a.y*6.)*pet*2.)*locks;p.y+=(hairFlow.y+sin(t*2.2+a.y*5.)*pet*1.2)*locks;p.x+=hairFlow.x*.12*ribbon;
if(layer<.5){vec2 source=a*1024.;vec2 dome=(source-vec2(585.,495.))/vec2(305.,300.);float volume=pow(max(0.,1.-dot(dome,dome)),1.35);vec2 cheek=(source-vec2(610.,668.))/vec2(158.,118.);float faceDepth=exp(-dot(cheek,cheek)*1.6)*(1.-smoothstep(745.,790.,source.y));vec2 nose=(source-vec2(588.,713.))/vec2(72.,53.);float noseDepth=exp(-dot(nose,nose)*1.8);float depth=145.*volume+64.*faceDepth+24.*noseDepth;float bowMask=(1.-smoothstep(360.,480.,source.x))*(1.-smoothstep(580.,680.,source.y));float support=smoothstep(130.,255.,source.y)*(1.-smoothstep(745.,815.,source.y))*(1.-bowMask);vec2 delta=source-vec2(580.,555.);float cy=cos(facePose.x),sy=sin(facePose.x),cp=cos(facePose.y),sp=sin(facePose.y);float rotatedDepth=depth*cy-delta.x*sy;vec2 rotated=vec2(delta.x*cy+depth*sy,delta.y*cp-rotatedDepth*sp);float perspective=1.+(rotatedDepth-depth)/1050.;p+=(rotated*perspective-delta)*support;}
if(layer>.5){vec2 h=p-vec2(717.,201.);float r=sin(t*.7)*.008*amp*haloFloat;p+=vec2(-h.y,h.x)*r;p.y+=sin(t*1.25)*5.*amp*haloFloat;}
gl_Position=vec4(p.x/512.-1.,1.-p.y/512.,0.,1.);}`;
const fragment=`precision mediump float;varying vec2 uv;uniform sampler2D tex,closedTex,maskTex;uniform float blink,layer,amp,pet;uniform vec2 gaze,facePose;
void main(){vec2 p=uv*1024.;if(layer>.5){gl_FragColor=texture2D(tex,uv);return;}
vec2 d=(p-vec2(665.,637.))/vec2(45.,38.);float interior=exp(-dot(d,d)*2.5);vec2 g=vec2(gaze.x*14.,gaze.y*8.)*interior*amp;
vec4 orig=texture2D(tex,(p-g)/1024.);vec4 closed=texture2D(closedTex,uv);
float local=(1.-smoothstep(86.,105.,abs(p.x-666.)))*(1.-smoothstep(61.,79.,abs(p.y-636.)));
if(blink>.001 && local>0.){float opening=max(.025,1.-blink);float center=639.-.17*(p.x-665.);vec2 sampleP=vec2(p.x,center+(p.y-center)/opening);float m=texture2D(maskTex,sampleP/1024.).r;float bounds=step(575.,sampleP.y)*step(sampleP.y,700.);vec4 squeezed=texture2D(tex,(sampleP-g)/1024.);float ink=m*bounds*smoothstep(.015,.13,opening);vec4 base=mix(orig,closed,smoothstep(0.,.18,blink)*local);gl_FragColor=mix(base,squeezed,ink*local);}else{gl_FragColor=orig;}vec2 skin=(p-vec2(615.,660.))/vec2(160.,125.);float skinMask=exp(-dot(skin,skin)*1.55);float softLight=skinMask*clamp(sin(facePose.x)*skin.x*.44-sin(facePose.y)*skin.y*.28,-.09,.065);gl_FragColor.rgb*=1.+softLight;}
`;

export async function createStandbyRenderer(canvas){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
 if(!gl)throw Error('小憩画面无法开启 WebGL');
 const state={paused:false,follow:true,autoblink:true,breathing:true,floatHalo:true,intensity:.7,time:0,gaze:[0,0],target:[0,0],blinkStart:-100,nextBlink:2.7,pet:0,petUntil:-100,tapStart:-100,hair:{x:0,y:0,vx:0,vy:0,lastX:0,lastY:0},face:{yaw:0,pitch:0}};
 let disposed=false,active=false,raf=0,last=0,hitPixels;
 const textures={},shaders=[];let program,buffer;
 function dispose(){disposed=true;cancelAnimationFrame(raf);for(const tex of Object.values(textures))gl.deleteTexture(tex);if(buffer)gl.deleteBuffer(buffer);if(program)gl.deleteProgram(program);for(const shader of shaders)gl.deleteShader(shader);}
 try{
 const shader=(type,src)=>{const s=gl.createShader(type);shaders.push(s);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
 program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const uniforms={};for(const name of ['t','amp','motion','haloFloat','layer','gaze','hairFlow','facePose','blink','pet','tap','tex','closedTex','maskTex'])uniforms[name]=gl.getUniformLocation(program,name);
 const vertices=[],N=72;for(let y=0;y<N;y++)for(let x=0;x<N;x++){let x0=x/N,x1=(x+1)/N,y0=y/N,y1=(y+1)/N;vertices.push(x0,y0,x1,y0,x0,y1,x0,y1,x1,y0,x1,y1);}
 buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
 await Promise.all(['character','closed','eye-mask','halo'].map(async name=>{const img=new Image();img.src='/assets/standby/'+name+'.png';await img.decode();if(disposed)return;if(name==='character'){const mask=document.createElement('canvas');mask.width=mask.height=1024;const c=mask.getContext('2d');c.drawImage(img,0,0);hitPixels=c.getImageData(0,0,1024,1024).data;}const tex=gl.createTexture();textures[name]=tex;gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}));
 gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);
 function bind(unit,name,uniform){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[name]);gl.uniform1i(uniforms[uniform],unit);}
const clamp=(v,limit)=>Math.max(-limit,Math.min(limit,v));
function advanceFace(dt){const t=state.time,a=state.intensity*.8;const yaw=(state.gaze[0]*.25+(state.breathing?Math.sin(t*.62)*.085:0)+state.pet*Math.sin(t*2.1)*.065)*a;const pitch=(state.gaze[1]*.135+(state.breathing?Math.sin(t*.87)*.038:0)-state.pet*.07)*a;const follow=1-Math.exp(-dt*2.8);state.face.yaw+=(yaw-state.face.yaw)*follow;state.face.pitch+=(pitch-state.face.pitch)*follow;}
function advanceHair(dt){if(dt<=0)return;const h=state.hair,t=state.time;const age=t-state.tapStart;const bump=age>=0&&age<1.2?Math.sin(age*15)*Math.exp(-age*4):0;const headX=state.gaze[0]*12+state.pet*(6+Math.sin(t*4)*5)+bump*8;const headY=state.gaze[1]*7+state.pet*9-bump*11-(state.breathing?Math.sin(t*1.65)*12*state.intensity:0);const speedX=clamp((headX-h.lastX)/dt,140),speedY=clamp((headY-h.lastY)/dt,140);h.lastX=headX;h.lastY=headY;const targetX=clamp(-speedX*.075+Math.sin(t*3.1)*state.pet*5+(state.breathing?Math.sin(t*1.1)*1.4:0),12);const targetY=clamp(-speedY*.05+Math.sin(t*2.5)*state.pet*2,7);const steps=Math.max(1,Math.ceil(dt*120)),step=dt/steps;for(let i=0;i<steps;i++){h.vx+=(48*(targetX-h.x)-6*h.vx)*step;h.vy+=(42*(targetY-h.y)-6.5*h.vy)*step;h.x=clamp(h.x+h.vx*step,16);h.y=clamp(h.y+h.vy*step,10);}}

 function render(now){if(disposed||!active)return;const dt=last?Math.min((now-last)/1000,.06):0;last=now;state.time+=dt;
 state.pet+=((state.time<state.petUntil?1:0)-state.pet)*(1-Math.exp(-dt*5));
 for(let i=0;i<2;i++)state.gaze[i]+=((state.follow?state.target[i]:0)-state.gaze[i])*(1-Math.exp(-dt*5));advanceFace(dt);advanceHair(dt);
 if(state.time>state.nextBlink){state.blinkStart=state.time;state.nextBlink=state.time+3.1+Math.random()*3.2;}
 const size=Math.max(1,Math.min(1536,Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,2))));if(canvas.width!==size||canvas.height!==size){canvas.width=canvas.height=size;gl.viewport(0,0,size,size);}
 const bt=state.time-state.blinkStart,blink=Math.max(bt>=0&&bt<.32?Math.pow(Math.sin(Math.PI*bt/.32),.72):0,state.pet*.98),age=state.time-state.tapStart,tap=age>=0&&age<1.2?Math.sin(age*15)*Math.exp(-age*4):0;
 gl.clear(gl.COLOR_BUFFER_BIT);gl.uniform1f(uniforms.t,state.time);gl.uniform1f(uniforms.amp,state.intensity);gl.uniform1f(uniforms.motion,1);gl.uniform1f(uniforms.haloFloat,1);gl.uniform2fv(uniforms.gaze,state.gaze);gl.uniform2f(uniforms.hairFlow,state.hair.x,state.hair.y);gl.uniform2f(uniforms.facePose,state.face.yaw,state.face.pitch);gl.uniform1f(uniforms.blink,blink);gl.uniform1f(uniforms.pet,state.pet);gl.uniform1f(uniforms.tap,tap);bind(1,'closed','closedTex');bind(2,'eye-mask','maskTex');bind(0,'character','tex');gl.uniform1f(uniforms.layer,0);gl.drawArrays(gl.TRIANGLES,0,vertices.length/2);bind(0,'halo','tex');gl.uniform1f(uniforms.layer,1);gl.drawArrays(gl.TRIANGLES,0,vertices.length/2);
 raf=requestAnimationFrame(render);
 }
 const bounds=()=>{const r=canvas.getBoundingClientRect();return{x:r.left+r.width*39/1024,y:r.top+r.height*23/1024,width:r.width*945/1024,height:r.height*913/1024};};
 const hitTest=(x,y)=>{const r=canvas.getBoundingClientRect();const px=Math.round((x-r.left)/r.width*1024),py=Math.round((y-r.top)/r.height*1024);return Boolean(hitPixels&&px>=0&&py>=0&&px<1024&&py<1024&&hitPixels[(py*1024+px)*4+3]>40);};
 return {dispose,bounds,hitTest,setActive(value){if(active===value||disposed)return;active=value;last=0;if(active)raf=requestAnimationFrame(render);else cancelAnimationFrame(raf);},setPointer(x,y,follow=true){const r=canvas.getBoundingClientRect();state.follow=follow;state.target=[clamp((x-r.left-r.width/2)/(r.width/2),1),clamp((y-r.top-r.height/2)/(r.height/2),1)];},tap(){state.tapStart=state.time;state.blinkStart=state.time;state.hair.vy=-19;}};
 }catch(error){dispose();throw error;}
}
