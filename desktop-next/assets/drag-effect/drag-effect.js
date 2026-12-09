// Original game trail mask, browser reconstruction of the input and rendering.
// Theme changes RGB only; geometry, lifetime, alpha and input are shared.
const ROOT=new URL('/assets/drag-effect/',location.href);
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
export const TRAIL_PALETTES={
  original:{tail:[0,24/255,72/255],head:[0,100/255,1],shard:[.78,.93,1]},
  plana:{tail:[35/255,15/255,72/255],head:[.40,.27,1],shard:[.97,.87,1]}
};
export class BlueArchiveDragEffect {
  static async create(canvas,options={}){
    const image=new Image();image.src=new URL('assets/FX_TEX_Trail_03.png',ROOT);await image.decode();
    return new this(canvas,image,options);
  }
  constructor(canvas,image,{theme='original',width=2.7,lifetime=300,maxStrokes=8,scale=1}={}){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.theme=theme;this.width=width;this.lifetime=lifetime;this.scale=scale;this.maxStrokes=maxStrokes;
    this.strokes=[];this.active=new Map();this.sequence=0;this.frame=0;this.paused=false;this.disposed=false;
    this.surface=document.createElement('canvas');
    const gl=this.gl=this.surface.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:true});
    if(!gl)throw Error('WebGL 不可用');
    const shader=(type,code)=>{const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s};
    this.program=gl.createProgram();
    const vs=shader(gl.VERTEX_SHADER,`attribute vec2 position;attribute vec2 texcoord;attribute float opacity;uniform vec2 resolution;varying vec2 uv;varying float alpha;void main(){uv=texcoord;alpha=opacity;gl_Position=vec4(position.x/resolution.x*2.-1.,1.-position.y/resolution.y*2.,0.,1.);}`);
    const fs=shader(gl.FRAGMENT_SHADER,`precision highp float;uniform sampler2D mask;uniform vec3 tailColor;uniform vec3 headColor;uniform float glow;varying vec2 uv;varying float alpha;void main(){float raw=texture2D(mask,vec2(1.-uv.x,uv.y)).r;float energy=pow(raw,2.2);float blend=smoothstep(.58,.98,uv.x);vec3 tint=mix(tailColor,headColor,blend);vec3 light=1.-exp(-pow(tint,vec3(2.2))*23.968628*energy);float coverage=pow(raw,.85)*smoothstep(.22,.98,uv.x)*alpha;float a=coverage*(glow>.5?.28:1.);gl_FragColor=vec4(light*a,a);}`);
    gl.attachShader(this.program,vs);gl.attachShader(this.program,fs);gl.linkProgram(this.program);gl.deleteShader(vs);gl.deleteShader(fs);
    if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));
    this.locations=Object.fromEntries(['resolution','mask','tailColor','headColor','glow'].map(k=>[k,gl.getUniformLocation(this.program,k)]));
    this.attributes=Object.fromEntries(['position','texcoord','opacity'].map(k=>[k,gl.getAttribLocation(this.program,k)]));this.buffer=gl.createBuffer();
    this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    this.resize();this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(canvas);
  }
  resize(){this.dpr=Math.min(devicePixelRatio||1,2);this.w=Math.max(1,this.canvas.clientWidth);this.h=Math.max(1,this.canvas.clientHeight);this.canvas.width=this.surface.width=Math.round(this.w*this.dpr);this.canvas.height=this.surface.height=Math.round(this.h*this.dpr);this.render(this.paused?this.pausedAt:performance.now())}
  setTheme(theme){if(!TRAIL_PALETTES[theme])throw Error('未知配色');this.theme=theme;this.render(this.paused?this.pausedAt:performance.now())}
  begin(x,y,id=1,time=performance.now()){
    if(this.paused)this.resume();
    if(this.active.has(id))this.end(id,time);
    const p={x,y,t:time},s={id,serial:++this.sequence,points:[p],head:p,shards:[],distance:0,travel:0,ended:null};
    this.strokes.push(s);this.active.set(id,s);
    while(this.strokes.length>this.maxStrokes){const removed=this.strokes.shift();if(this.active.get(removed.id)===removed)this.active.delete(removed.id)}
    this.schedule();return s;
  }
  move(x,y,id=1,time=performance.now()){
    const s=this.active.get(id);if(!s)return;
    const prev=s.head,dist=Math.hypot(x-prev.x,y-prev.y);if(dist<.05)return;
    const count=Math.max(1,Math.ceil(dist/(3*this.scale)));
    for(let n=1;n<=count;n++){
      const u=n/count,p={x:prev.x+(x-prev.x)*u,y:prev.y+(y-prev.y)*u,t:prev.t+(time-prev.t)*u};s.points.push(p);
    }
    s.head={x,y,t:time};s.distance+=dist;s.travel+=dist;
    if(s.distance>=90*this.scale){s.distance%=90*this.scale;const n=s.shards.length,a=n*2.399963+s.serial;
      s.shards.push({x,y,t:time,vx:Math.cos(a)*18*this.scale,vy:Math.sin(a)*18*this.scale,size:(3+n%3)*this.scale,angle:a});}
    if(s.points.length>1800)s.points.splice(0,s.points.length-1800);
    if(s.shards.length>50)s.shards.splice(0,s.shards.length-50);
    this.schedule();
  }
  end(id=1,time=performance.now()){const s=this.active.get(id);if(!s)return;s.ended=time;this.active.delete(id);this.schedule()}
  schedule(){if(!this.frame&&!this.paused&&!this.disposed)this.frame=requestAnimationFrame(t=>this.tick(t))}
  tick(time){this.frame=0;this.render(time);if(this.strokes.some(s=>s.points.length>1||s.shards.length))this.schedule()}
  visiblePoints(s,time){
    const cutoff=time-this.lifetime,p=s.points;let first=0;while(first<p.length&&p[first].t<cutoff)first++;
    if(first===p.length){if(s.ended!==null)p.length=0;else if(p.length>1)p.splice(0,p.length-1);return []}
    const visible=p.slice(first);
    if(first>0){const a=p[first-1],b=p[first],u=(cutoff-a.t)/(b.t-a.t||1);visible.unshift({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,t:cutoff});if(first>1)p.splice(0,first-1)}
    return visible;
  }
  geometry(points,time,ended,width){
    if(points.length<2)return [];
    let total=0;const distances=[0];for(let n=1;n<points.length;n++){total+=Math.hypot(points[n].x-points[n-1].x,points[n].y-points[n-1].y);distances.push(total)}
    if(total<.25)return [];
    const release=ended===null?1:1-smooth((time-ended)/this.lifetime),verts=[];
    const edge=points.map((p,n)=>{const a=points[Math.max(0,n-1)],b=points[Math.min(points.length-1,n+1)],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1;
      const u=distances[n]/total,w=width*(.85+.15*u)*Math.sqrt(release)*.5;
      return [[p.x-dy/l*w,p.y+dx/l*w,u,0,release],[p.x+dy/l*w,p.y-dx/l*w,u,1,release]]});
    for(let n=1;n<edge.length;n++)for(const [j,k] of [[n-1,0],[n-1,1],[n,0],[n,0],[n-1,1],[n,1]])verts.push(...edge[j][k]);
    return verts;
  }
  drawMesh(vertices,glow){if(!vertices.length)return;const gl=this.gl;gl.uniform1f(this.locations.glow,glow);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);gl.drawArrays(gl.TRIANGLES,0,vertices.length/5)}
  render(time=performance.now()){
    if(!this.gl)return;const gl=this.gl,c=this.ctx,palette=TRAIL_PALETTES[this.theme];
    gl.viewport(0,0,this.surface.width,this.surface.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);for(const [name,count,offset] of [['position',2,0],['texcoord',2,8],['opacity',1,16]]){gl.enableVertexAttribArray(this.attributes[name]);gl.vertexAttribPointer(this.attributes[name],count,gl.FLOAT,false,20,offset)}
    gl.uniform2f(this.locations.resolution,this.w,this.h);gl.uniform3fv(this.locations.tailColor,palette.tail);gl.uniform3fv(this.locations.headColor,palette.head);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.uniform1i(this.locations.mask,0);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.canvas.width,this.canvas.height);
    const active=[];
    for(const s of this.strokes){const p=this.visiblePoints(s,time);active.push([s,p]);this.drawMesh(this.geometry(p,time,s.ended,this.width*this.scale*3.3),1)}
    c.save();c.globalCompositeOperation='lighter';c.filter=`blur(${2.2*this.scale*this.dpr}px)`;c.drawImage(this.surface,0,0);c.restore();
    gl.clear(gl.COLOR_BUFFER_BIT);
    for(const [s,p]of active)this.drawMesh(this.geometry(p,time,s.ended,this.width*this.scale),0);
    c.drawImage(this.surface,0,0);c.setTransform(this.dpr,0,0,this.dpr,0,0);
    for(const s of this.strokes){s.shards=s.shards.filter(p=>time-p.t<350);for(const p of s.shards){const age=(time-p.t)/350;if(age<0)continue;const size=p.size*Math.sin(Math.PI*age),a=(1-age)*.52;
      c.save();c.translate(p.x+p.vx*age*.35,p.y+p.vy*age*.35);c.rotate(p.angle);c.globalAlpha=a;c.fillStyle=`rgb(${palette.shard.map(v=>Math.round(v*255)).join(',')})`;c.beginPath();c.moveTo(0,-size);c.lineTo(size*.65,size*.55);c.lineTo(-size*.65,size*.55);c.closePath();c.fill();c.restore()}}
    this.strokes=this.strokes.filter(s=>this.active.get(s.id)===s||s.points.length>1||s.shards.length);
  }
  pause(){if(this.paused)return;this.paused=true;this.pausedAt=performance.now();cancelAnimationFrame(this.frame);this.frame=0}
  resume(){if(!this.paused)return;const delta=performance.now()-this.pausedAt;for(const s of this.strokes){for(const p of s.points)p.t+=delta;for(const p of s.shards)p.t+=delta;s.head={...s.head,t:s.head.t+delta};if(s.ended!==null)s.ended+=delta}this.paused=false;this.schedule()}
  bind(element=this.canvas){this.unbind?.();const point=e=>{const b=this.canvas.getBoundingClientRect();return [(e.clientX-b.left)*this.w/b.width,(e.clientY-b.top)*this.h/b.height]};
    const down=e=>{if(e.button!==0)return;const [x,y]=point(e);this.begin(x,y,e.pointerId);element.setPointerCapture(e.pointerId);e.preventDefault()};
    const move=e=>{if(!this.active.has(e.pointerId))return;const events=e.getCoalescedEvents?.();for(const event of events?.length?events:[e]){const [x,y]=point(event);this.move(x,y,e.pointerId)}e.preventDefault()};
    const end=e=>{this.end(e.pointerId);if(element.hasPointerCapture(e.pointerId))element.releasePointerCapture(e.pointerId)};
    element.addEventListener('pointerdown',down);element.addEventListener('pointermove',move);for(const name of ['pointerup','pointercancel','lostpointercapture'])element.addEventListener(name,end);
    const blur=()=>{for(const id of [...this.active.keys()])this.end(id)};window.addEventListener('blur',blur);
    return this.unbind=()=>{element.removeEventListener('pointerdown',down);element.removeEventListener('pointermove',move);for(const name of ['pointerup','pointercancel','lostpointercapture'])element.removeEventListener(name,end);window.removeEventListener('blur',blur)};
  }
  clear(){cancelAnimationFrame(this.frame);this.frame=0;this.strokes=[];this.active.clear();this.render()}
  destroy(){this.disposed=true;this.clear();this.unbind?.();this.observer.disconnect();this.gl.deleteTexture(this.texture);this.gl.deleteBuffer(this.buffer);this.gl.deleteProgram(this.program)}
}
