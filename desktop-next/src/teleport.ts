// Adapted to the desktop silhouettes from the supplied teleport study:
// white silhouette flash, pink fragments, delayed blue fragments, then arrival.
export const TELEPORT_OUT_MS=1400;
export const TELEPORT_IN_MS=1400;
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const ease=(n:number)=>{n=clamp(n);return n*n*(3-2*n);};
// Timing follows the supplied Sit effect: 0.5 s silhouette, pink at 0.1 s,
// smaller blue at 0.2 s; later emissions survive after the silhouette is gone.
export function teleportFrame(progress:number,arriving:boolean){
  const seconds=clamp(progress)*1.4;
  return {
    body:arriving?ease(seconds/.24):1-ease(seconds/.067),
    flash:(1-ease((seconds-.179)/.321))*ease(seconds/.035),
    fragments:1-ease((seconds-1.3)/.1),
  };
}
export function teleportFragments(height:number){
  let seed=719;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const particles=[];
  for(const blue of [false,true]){
    const births=blue?[.2,.2,.2,.2,.2,.4,.6]:[.1,.1,.1,.1,.1,.2,.3,.4,.5];
    for(const birth of births){
      const angle=random()*Math.PI*2,radius=Math.sqrt(.16+.84*random());
      particles.push({blue,birth,life:blue?.5+random()*.3:.3+random()*.3,
        // Larger pink shards gather around the body; blue flecks sit farther out.
        x:Math.cos(angle)*radius*(blue?.64:.4),y:Math.sin(angle)*radius*.47,
        size:height*(blue?.04+random()*.026:.13+random()*.09),
        vx:Math.cos(angle)*.025,vy:Math.sin(angle)*.025,
        rotation:(random()-.5)*.28,tile:random()>.5?1:0});
    }
  }
  return particles;
}
export function teleportShardScale(age:number){
  const u=clamp((age-.154450953)/.845549047);
  // Original Hermite size curve: hold full size, then shrink to zero.
  return Math.max(0,(2*u**3-3*u*u+1)+(u**3-u*u)*(-2.162150145*.845549047));
}
export function nextPaint(signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const abort=()=>{cancelAnimationFrame(frame);signal.removeEventListener('abort',abort);reject(new DOMException('Cancelled','AbortError'));};
    const frame=requestAnimationFrame(()=>{signal.removeEventListener('abort',abort);resolve();});
    signal.addEventListener('abort',abort,{once:true});
  });
}
export class TeleportEffect {
  private context:CanvasRenderingContext2D;
  private triangle?:HTMLCanvasElement;
  private loading?:Promise<void>;
  constructor(private canvas:HTMLCanvasElement){
    const context=canvas.getContext('2d');if(!context)throw Error('切换动画画布不可用');this.context=context;
  }
  async prepare(){
    this.loading??=(async()=>{
      try{
        const image=new Image();image.src='/assets/teleport/triangle.png';await image.decode();
        const mask=document.createElement('canvas');mask.width=image.width;mask.height=image.height;
        const ctx=mask.getContext('2d')!;ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,mask.width,mask.height);
        for(let i=0;i<pixels.data.length;i+=4){pixels.data[i+3]=pixels.data[i];pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=255;}
        ctx.putImageData(pixels,0,0);this.triangle=mask;
      }catch{/* A simple triangle remains available if the optional texture fails. */}
    })();return this.loading;
  }
  clear(){this.context.clearRect(0,0,this.canvas.width,this.canvas.height);}
  async play(source:HTMLCanvasElement,arriving:boolean,signal:AbortSignal,animated=true,onCaptured:()=>void=()=>{}){
    await this.prepare();signal.throwIfAborted();
    const rect=source.getBoundingClientRect(),parent=this.canvas.getBoundingClientRect();
    const w=Math.max(1,parent.width),h=Math.max(1,parent.height),scale=Math.min(devicePixelRatio||1,2);
    this.canvas.width=Math.round(w*scale);this.canvas.height=Math.round(h*scale);
    const snapshot=document.createElement('canvas');snapshot.width=this.canvas.width;snapshot.height=this.canvas.height;
    const ctx=snapshot.getContext('2d')!;ctx.scale(scale,scale);
    ctx.drawImage(source,rect.left-parent.left,rect.top-parent.top,rect.width,rect.height);
    // Crop particles to the visible model, rather than its transparent window.
    const data=ctx.getImageData(0,0,snapshot.width,snapshot.height);let x0=snapshot.width,y0=snapshot.height,x1=0,y1=0;
    for(let y=0;y<snapshot.height;y+=3)for(let x=0;x<snapshot.width;x+=3)if(data.data[(y*snapshot.width+x)*4+3]>60){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
    const bounds=x1>x0?{x:x0/scale,y:y0/scale,w:(x1-x0)/scale,h:(y1-y0)/scale}:{x:w*.2,y:h*.2,w:w*.6,h:h*.6};
    const silhouette=document.createElement('canvas');silhouette.width=snapshot.width;silhouette.height=snapshot.height;
    const mask=silhouette.getContext('2d')!;mask.drawImage(snapshot,0,0);mask.globalCompositeOperation='source-in';mask.fillStyle='#fffaff';mask.fillRect(0,0,silhouette.width,silhouette.height);
    const fragments=teleportFragments(bounds.h);
    // Keep each original texture tile; tint only the halo, leaving its hot core white.
    const tiles=[0,1].map(index=>{
      if(!this.triangle)return null;
      const tile=document.createElement('canvas');tile.width=tile.height=this.triangle.height;
      tile.getContext('2d')!.drawImage(this.triangle,index*this.triangle.width/2,0,this.triangle.width/2,this.triangle.height,0,0,tile.width,tile.height);
      return tile;
    });
    onCaptured();
    const duration=animated?(arriving?TELEPORT_IN_MS:TELEPORT_OUT_MS):140,start=performance.now();
    const context=this.context;
    try{
      do{
        signal.throwIfAborted();const p=clamp((performance.now()-start)/duration),phase=teleportFrame(p,arriving);
        // Draw the current live frame, not the pose captured at transition start.
        // Both the body and its glow follow blinking, breathing and moving hair.
        ctx.clearRect(0,0,w,h);
        ctx.drawImage(source,rect.left-parent.left,rect.top-parent.top,rect.width,rect.height);
        if(animated&&phase.flash>0){
          mask.globalCompositeOperation='source-over';mask.clearRect(0,0,silhouette.width,silhouette.height);
          mask.drawImage(snapshot,0,0);mask.globalCompositeOperation='source-in';
          mask.fillStyle='#fffaff';mask.fillRect(0,0,silhouette.width,silhouette.height);
        }
        context.setTransform(1,0,0,1,0,0);this.clear();context.globalAlpha=animated?phase.body:(arriving?p:1-p);context.drawImage(snapshot,0,0);context.globalAlpha=1;
        if(animated){
          context.save();context.globalAlpha=phase.flash;context.shadowColor='#ed8bff';context.shadowBlur=18*scale;context.drawImage(silhouette,0,0);context.shadowBlur=5*scale;context.drawImage(silhouette,0,0);context.restore();
          context.save();context.scale(scale,scale);
          for(const f of fragments){const age=((performance.now()-start)/1000-f.birth)/f.life;if(age<0||age>=1)continue;
            const size=f.size*teleportShardScale(age);if(size<.5)continue;
            context.save();
            context.translate(Math.max(size/2,Math.min(w-size/2,bounds.x+bounds.w*(.5+f.x)+f.vx*bounds.h*age)),Math.max(size/2,Math.min(h-size/2,bounds.y+bounds.h*(.5+f.y)+f.vy*bounds.h*age)));
            context.rotate(f.rotation);context.globalAlpha=Math.min(1,age/.025)*phase.fragments;
            context.shadowColor=f.blue?'#7792ff':'#e54896';context.shadowBlur=f.blue?9:15;
            context.fillStyle='#fffaff';const tile=tiles[f.tile];
            if(tile){context.drawImage(tile,-size/2,-size/2,size,size);}
            else{context.beginPath();context.moveTo(0,-size/2);context.lineTo(size/2,size/2);context.lineTo(-size/2,size/2);context.closePath();context.fill();}
            context.restore();
          }context.restore();
        }
        if(p>=1)break;await nextPaint(signal);
      }while(true);
    }finally{this.clear();}
  }
}
