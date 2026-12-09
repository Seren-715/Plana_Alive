// Reconstructed from frame-by-frame gameplay observation; original mesh and masks.
const BASE = new URL('/assets/click-effect/', location.href);
const TAU = Math.PI * 2;
const clamp = x => Math.max(0, Math.min(1, x));
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const rad = x => x * Math.PI / 180;
function curve(keys, time) {
  if (time <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (time <= keys[i][0]) {
      const [a, x] = keys[i - 1], [b, y] = keys[i];
      return x + (y - x) * (time - a) / (b - a);
    }
  }
  return keys.at(-1)[1];
}
const EXPANSION = [[0, .08], [.025, .35], [.06, .65], [.11, .77], [.18, .90], [.27, .965], [.40, .99], [.64, 1.04]];
// These are measured screen-space motifs, not recovered Unity controller curves.
const TRIANGLES = [
  { angle: -101, distance: 1.04, size: .34, rotation: Math.PI, end: .56, pulse: 'top' },
  { angle: 127, distance: 1.08, size: .34, rotation: 0, end: .59, pulse: 'left' },
  { angle: 35, distance: 1.02, size: .26, rotation: 0, end: .57, pulse: false },
  { angle: -37, distance: 1.06, size: .15, rotation: Math.PI, end: .56, pulse: false }
];

export class BlueArchiveClickEffect {
  static palette = {
    impact: '#ffffff', disk: '#81bcf5',
    halo: [.92,.99,1], ring: [.98,1,1], triangle: [.96,.99,1],
    light: [[150,245,255],[150,245,255],[185,250,255],[210,255,255]]
  };
  static async create(canvas, options = {}) {
    const mesh = await fetch(new URL('assets/ring-mesh.json', BASE)).then(r => {
      if (!r.ok) throw Error('圆环网格载入失败'); return r.json();
    });
    const load = async name => { const im = new Image(); im.src = new URL('assets/' + name, BASE); await im.decode(); return im; };
    const [triangle, disk] = await Promise.all([load('FX_TEX_Triangle_02.png'), load('FX_TEX_TouchBall.png')]);
    return new this(canvas, mesh, triangle, disk, options);
  }
  constructor(canvas, mesh, triangle, disk, { radius = 110, duration = .64, maxEffects = 12, timeScale = 1 } = {}) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.palette = this.constructor.palette;
    if (!this.ctx) throw Error('需要独立的 2D canvas');
    // A separate additive layer lets light brighten the backdrop itself.
    // `lighter` inside a transparent canvas alone cannot brighten pixels behind it.
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.setAttribute('aria-hidden', 'true');
    this.lightCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;mix-blend-mode:plus-lighter';
    canvas.after(this.lightCanvas);
    this.lightCtx = this.lightCanvas.getContext('2d');
    this.mesh = mesh; this.meshRadius = Math.max(...mesh.vertices.map(v => Math.hypot(v[0], v[1])));
    this.radius = radius; this.duration = duration; this.maxEffects = maxEffects; this.timeScale = timeScale;
    this.instances = []; this.frame = 0; this.sequence = 0; this.paused = false;
    this.surface = document.createElement('canvas');
    const gl = this.gl = this.surface.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw Error('WebGL 不可用');
    gl.getExtension('OES_standard_derivatives');
    const compile = (type, source) => { const sh = gl.createShader(type); gl.shaderSource(sh, source); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh)); return sh; };
    this.program = gl.createProgram();
    const shaders = [compile(gl.VERTEX_SHADER, `
      attribute vec2 position; attribute vec2 texcoord;
      uniform vec2 resolution; uniform vec3 originScale;
      varying vec2 uv; varying vec2 local;
      void main() { uv=texcoord; local=(position-originScale.xy)/originScale.z;
        gl_Position=vec4(position.x/resolution.x*2.-1.,1.-position.y/resolution.y*2.,0.,1.); }`),
      compile(gl.FRAGMENT_SHADER, `
      #extension GL_OES_standard_derivatives : enable
      precision highp float;
      uniform sampler2D image; uniform vec4 tint; uniform float mode;
      uniform vec4 arc; uniform float decay; varying vec2 uv; varying vec2 local;
      float angularGap(float angle,float center,float halfWidth) {
        float distance=abs(atan(sin(angle-center),cos(angle-center)));
        return smoothstep(halfWidth,halfWidth+.07,distance);
      }
      float growingGap(float angle,float center,float size,float start,float end) {
        // Begin outside the visible range, then move both edges continuously.
        // Do not fade in an already wide hole: that makes whole arc pieces blink.
        float progress=smoothstep(start,end,decay);
        progress*=progress;
        return angularGap(angle,center,mix(-.075,size,progress));
      }
      void main() {
        float mask;
        if(mode<.5) { mask=texture2D(image,uv).r; }
        else {
          float angle=mod(atan(local.y,local.x)-arc.x+6.28318530718,6.28318530718);
          float tail=smoothstep(0.,arc.w,angle);
          float head=1.-smoothstep(max(0.,arc.y-arc.w),arc.y,angle);
          float radius=length(local), edge=max(fwidth(radius),.0008);
          float radial=abs(radius-.97);
          mask=mode>1.5?exp(-pow(radial/.037,2.))*.36+exp(-pow(radial/.085,2.))*.10:
            1.-smoothstep(arc.z*.5-edge,arc.z*.5+edge,radial);
          float absoluteAngle=atan(local.y,local.x);
          float breakup=growingGap(absoluteAngle,3.78,.67,0.,1.);
          breakup*=growingGap(absoluteAngle,4.71,.69,.12,1.);
          breakup*=growingGap(absoluteAngle,5.55,.90,.08,.90);
          breakup*=growingGap(absoluteAngle,3.25,.49,.25,1.);
          mask*=tail*head*breakup;
        }
        float alpha=mask*tint.a; gl_FragColor=vec4(tint.rgb*alpha,alpha);
      }` )];
    for (const sh of shaders) gl.attachShader(this.program, sh);
    gl.linkProgram(this.program); for (const sh of shaders) gl.deleteShader(sh);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(this.program));
    this.buffer = gl.createBuffer();
    this.locations = Object.fromEntries(['resolution', 'tint', 'mode', 'image', 'originScale', 'arc','decay'].map(n => [n, gl.getUniformLocation(this.program, n)]));
    this.position = gl.getAttribLocation(this.program, 'position'); this.texcoord = gl.getAttribLocation(this.program, 'texcoord');
    this.texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, triangle);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    // Turn the original black-background disk mask into alpha without repainting its edge.
    this.disk = document.createElement('canvas'); this.disk.width = disk.width; this.disk.height = disk.height;
    const d = this.disk.getContext('2d'); d.drawImage(disk, 0, 0); const px = d.getImageData(0, 0, disk.width, disk.height);
    for (let i = 0; i < px.data.length; i += 4) { px.data[i + 3] = px.data[i]; px.data[i] = px.data[i + 1] = px.data[i + 2] = 255; }
    d.putImageData(px, 0, 0);
    this.tintDisk = document.createElement('canvas'); this.tintDisk.width = disk.width; this.tintDisk.height = disk.height;
    this.resize(); this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas);
  }
  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.width = Math.max(1, this.canvas.clientWidth); this.height = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = this.surface.width = Math.round(this.width * this.dpr);
    this.canvas.height = this.surface.height = Math.round(this.height * this.dpr);
    this.lightCanvas.width = this.canvas.width; this.lightCanvas.height = this.canvas.height; this.render();
  }
  trigger(x, y, { radius = this.radius, seed = ++this.sequence } = {}) {
    if (this.paused) this.resume();
    this.instances.push({ x, y, radius, seed, born: performance.now() });
    if (this.instances.length > this.maxEffects) this.instances.shift();
    if (!this.frame) this.frame = requestAnimationFrame(t => this.tick(t));
  }
  bind(element = this.canvas) {
    const listener = e => { if (e.button !== undefined && e.button !== 0) return;
      const r = this.canvas.getBoundingClientRect(); this.trigger((e.clientX-r.left)*this.width/r.width,(e.clientY-r.top)*this.height/r.height); };
    this.unbind?.(); element.addEventListener('pointerdown', listener);
    return this.unbind = () => element.removeEventListener('pointerdown', listener);
  }
  setSpeed(speed) {
    if (!(speed > 0)) return;
    const now = this.paused ? this.pausedAt : performance.now();
    for (const i of this.instances) i.born = now - (now-i.born)*this.timeScale/speed;
    this.timeScale = speed;
  }
  pause() {
    if (this.paused) return; this.pausedAt = performance.now(); this.paused = true;
    cancelAnimationFrame(this.frame); this.frame = 0; this.render(this.pausedAt);
  }
  resume() {
    if (!this.paused) return;
    const now = performance.now(); for (const i of this.instances) i.born += now-this.pausedAt;
    this.paused = false; if (this.instances.length) this.frame = requestAnimationFrame(t => this.tick(t));
  }
  seek(time, { x = this.width / 2, y = this.height / 2, radius = this.radius } = {}) {
    this.pause(); this.pausedAt = performance.now();
    this.instances = [{x, y, radius, born: this.pausedAt-clamp(time/this.duration)*this.duration*1000/this.timeScale}];
    this.render(this.pausedAt);
  }
  get time() {
    const last = this.instances.at(-1); return last ? Math.max(0,((this.paused?this.pausedAt:performance.now())-last.born)/1000*this.timeScale) : 0;
  }
  draw(vertices, uv, indices, color, mode, origin, arc = [0, 0, 0, 0]) {
    const gl = this.gl, buffer = new Float32Array(indices.length * 4);
    indices.forEach((j, i) => { buffer[i*4]=vertices[j][0]*this.dpr; buffer[i*4+1]=vertices[j][1]*this.dpr; buffer[i*4+2]=uv[j][0]; buffer[i*4+3]=uv[j][1]; });
    gl.uniform4f(this.locations.tint, ...color); gl.uniform1f(this.locations.mode, mode);
    gl.uniform1f(this.locations.decay,this.breakup||0);
    gl.uniform3f(this.locations.originScale,origin[0]*this.dpr,origin[1]*this.dpr,origin[2]*this.dpr); gl.uniform4f(this.locations.arc, ...arc);
    gl.bufferData(gl.ARRAY_BUFFER, buffer, gl.STREAM_DRAW); gl.drawArrays(gl.TRIANGLES, 0, indices.length);
  }
  ring(i, radius, start, sweep, width, opacity, taper = .32) {
    if (opacity <= 0 || sweep <= 0 || radius <= 0) return;
    const haloVertices = this.mesh.vertices.map(v => {
      const length=Math.hypot(v[0],v[1]),normalized=length/this.meshRadius;
      const expanded=.97+(normalized-.97)*5;
      return [i.x+v[0]/length*radius*expanded,i.y+v[1]/length*radius*expanded];
    });
    this.draw(haloVertices,this.mesh.uv,this.mesh.indices,[...this.palette.halo,opacity*.68],2,[i.x,i.y,radius],[rad(start),rad(sweep),width,Math.min(taper,rad(sweep)*.18)]);
    const vertices = this.mesh.vertices.map(v => [i.x+v[0]*radius/this.meshRadius,i.y+v[1]*radius/this.meshRadius]);
    this.draw(vertices,this.mesh.uv,this.mesh.indices,[...this.palette.ring,opacity*.86],1,[i.x,i.y,radius],[rad(start),rad(sweep),width,Math.min(taper,rad(sweep)*.18)]);
  }
  diskAt(i, radius, color, alpha) {
    if (alpha <= 0 || radius <= 0) return;
    const c=this.tintDisk.getContext('2d'),w=this.tintDisk.width,h=this.tintDisk.height;
    c.clearRect(0,0,w,h);c.globalCompositeOperation='source-over';c.drawImage(this.disk,0,0);c.globalCompositeOperation='source-in';c.fillStyle=color;c.fillRect(0,0,w,h);
    this.ctx.save();this.ctx.globalAlpha=alpha;this.ctx.shadowColor=color;this.ctx.shadowBlur=radius*.035;
    this.ctx.drawImage(this.tintDisk,i.x-radius,i.y-radius,radius*2,radius*2);this.ctx.restore();
  }
  secondPulse(i, radius, time) {
    // The later brightening is transmitted light, not a second opaque disk.
    // Additive, feathered light lifts highlights without replacing the artwork.
    // Hold the luminous field long enough to read as sustained illumination;
    // release over several frames instead of dropping out in one short flash.
    const energy=curve([[0,0],[.139,0],[.155,1],[.205,1],[.225,.82],[.245,.35],[.265,0]],time);
    if(energy<=0)return 0;
    const ctx=this.lightCtx,x=i.x,y=i.y-radius*.035;
    const glow=ctx.createRadialGradient(x,y,radius*.12,x,y,radius*1.06);
    glow.addColorStop(0,`rgba(${this.palette.light[0]},.19)`);
    glow.addColorStop(.64,`rgba(${this.palette.light[1]},.19)`);
    glow.addColorStop(.88,`rgba(${this.palette.light[2]},.23)`);
    glow.addColorStop(1,`rgba(${this.palette.light[3]},0)`);
    ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=energy;
    ctx.fillStyle=glow;ctx.fillRect(x-radius*1.1,y-radius*1.1,radius*2.2,radius*2.2);ctx.restore();
    return energy;
  }
  drawInstance(i, time, layer='rings') {
    const t=time*.64/this.duration; if(t<0||t>=.64) return;
    const r=i.radius*curve(EXPANSION,t);
    this.breakup=clamp((t-.37)/.255);
    if(layer==='rings') {
    // A white point-impact, a brief blue circular field, then a pale cyan pulse.
    this.diskAt(i,i.radius*curve([[0,.1],[.022,.43],[.05,.47]],t),this.palette.impact,curve([[0,.1],[.012,1],[.031,1],[.049,0]],t));
    this.diskAt(i,r*.99,this.palette.disk,curve([[0,0],[.03,0],[.055,.27],[.085,.20],[.125,.065],[.18,0]],t));
    const illumination=this.secondPulse(i,r,t);
    const fade=curve([[0,0],[.032,0],[.07,.8],[.13,1],[.36,1],[.44,.92],[.50,.84],[.56,.72],[.60,.48],[.64,0]],t);
    const width=curve([[0,.037],[.15,.029],[.4,.023],[.64,.012]],t);
    const sweep=curve([[0,0],[.04,135],[.105,330],[.17,326],[.25,265],[.34,208],[.43,190],[.48,175],[.53,155],[.57,143],[.62,135]],t);
    const start=curve([[0,-70],[.067,-70],[.087,172],[.25,168],[.44,162],[.57,163],[.64,168]],t);
    this.ring(i,r,start,sweep,width,fade);
    if(illumination>0)this.ring(i,r,-116,198,width*1.4,illumination*.36,.5);
    // A slightly inset arc separates from the outer rim; no continuous full-ring spin.
    const secondary=curve([[0,0],[.065,0],[.13,.56],[.26,.6],[.37,.30],[.48,0]],t);
    this.ring(i,r*.93,curve([[0,-91],[.30,-99],[.47,-105]],t),curve([[0,70],[.13,200],[.20,155],[.27,100],[.37,90],[.48,0]],t),width*.65,secondary,.20);
    } else {
    for (const p of TRIANGLES) {
      const a=rad(p.angle),dist=r*p.distance;
      const life=smooth((t-.035)/.03)*(1-smooth((t-(p.end-.16))/.16));
      // The large motifs dim in the middle of the captured sequence and return smaller.
      const pulse=p.pulse==='top'?curve([[0,1],[.15,1],[.20,.03],[.28,.03],[.35,.12],[.43,.16],[.56,0]],t):p.pulse==='left'?curve([[0,1],[.15,1],[.20,.02],[.25,.3],[.30,.8],[.43,1],[.59,0]],t):1;
      const size=i.radius*p.size*curve([[0,.15],[.06,.70],[.115,1],[.18,.85],[.30,p.pulse==='left'?.8:.60],[.43,p.pulse==='left'?.67:.40],[.60,.02]],t);
      if(size<.1||life*pulse<.001)continue;
      const cx=i.x+Math.cos(a)*dist,cy=i.y+Math.sin(a)*dist,c=Math.cos(p.rotation),s=Math.sin(p.rotation);
      const quad=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([x,y])=>[cx+(x*c-y*s)*size,cy+(x*s+y*c)*size]);
      const translucency=curve([[0,.74],[.15,.74],[.23,.40],[.40,.36],[.58,.15]],t);
      this.draw(quad,[[0,0],[1,0],[1,1],[0,1]],[0,1,2,0,2,3],[...this.palette.triangle,life*pulse*translucency],0,[cx,cy,size]);
    }
    }
  }
  render(now = this.paused ? this.pausedAt : performance.now()) {
    const gl=this.gl,ctx=this.ctx;
    this.lightCtx.setTransform(1,0,0,1,0,0);
    this.lightCtx.clearRect(0,0,this.lightCanvas.width,this.lightCanvas.height);
    this.lightCtx.setTransform(this.dpr,0,0,this.dpr,0,0);
    gl.viewport(0,0,this.surface.width,this.surface.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.enableVertexAttribArray(this.position);gl.enableVertexAttribArray(this.texcoord);
    gl.vertexAttribPointer(this.position,2,gl.FLOAT,false,16,0);gl.vertexAttribPointer(this.texcoord,2,gl.FLOAT,false,16,8);
    gl.uniform2f(this.locations.resolution,this.surface.width,this.surface.height);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.uniform1i(this.locations.image,0);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,this.canvas.width,this.canvas.height);ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    for(const i of this.instances)this.drawInstance(i,(now-i.born)/1000*this.timeScale);
    ctx.setTransform(1,0,0,1,0,0);ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=.38;ctx.filter=`blur(${6*this.dpr}px)`;ctx.drawImage(this.surface,0,0);
    ctx.globalAlpha=.48;ctx.filter=`blur(${2.4*this.dpr}px)`;ctx.drawImage(this.surface,0,0);ctx.globalAlpha=1;ctx.filter='none';ctx.drawImage(this.surface,0,0);ctx.restore();
    // Keep fragment opacity separate from the ring bloom: repeated additive glow
    // passes previously turned translucent triangles into opaque white shapes.
    gl.clear(gl.COLOR_BUFFER_BIT);
    for(const i of this.instances)this.drawInstance(i,(now-i.born)/1000*this.timeScale,'triangles');
    ctx.drawImage(this.surface,0,0);
  }
  tick(now) {
    this.frame=0;if(this.paused)return;
    this.instances=this.instances.filter(i=>(now-i.born)/1000*this.timeScale<this.duration);this.render(now);
    if(this.instances.length)this.frame=requestAnimationFrame(t=>this.tick(t));
  }
  clear() {this.instances=[];cancelAnimationFrame(this.frame);this.frame=0;this.render();}
  destroy() {this.clear();this.unbind?.();this.observer.disconnect();this.lightCanvas.remove();this.gl.deleteTexture(this.texture);this.gl.deleteBuffer(this.buffer);this.gl.deleteProgram(this.program);}
}
