// The connection panel is a small, temporary scene. Bound work independently
// of monitor refresh rate and desktop DPI without changing its wall-clock flow.
export const RENDER_FPS=30;
export const MAX_RENDER_WIDTH=1280;
export const CONTEXT_OPTIONS={alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power'};
export function renderSize(cssWidth,dpr=1){
  const width=Math.max(1,Math.min(MAX_RENDER_WIDTH,Math.round(cssWidth*Math.min(1.5,Math.max(1,dpr)))));
  return {width,height:Math.max(1,Math.round(width*1080/1892))};
}
export function createFrameGate(fps=RENDER_FPS){
  const interval=1000/fps;let next=-Infinity;
  return {reset(){next=-Infinity;},accept(now){
    if(now+.25<next)return false;
    next=Number.isFinite(next)&&now-next<interval?next+interval:now+interval;
    return true;
  }};
}
export function sceneMesh(nx=96,ny=54){
  const vertices=new Float32Array((nx+1)*(ny+1)*2),indices=new Uint16Array(nx*ny*6);
  let v=0,i=0;
  for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){vertices[v++]=x/nx;vertices[v++]=y/ny;}
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const a=y*(nx+1)+x,b=a+1,c=a+nx+1,d=c+1;
    indices.set([a,b,c,c,b,d],i);i+=6;
  }
  return {vertices,indices};
}
export function scannerBounds(crosses){
  const xs=[1068,1186,...crosses.map(p=>p[0])],ys=[437,557,...crosses.map(p=>p[1])];
  const x=Math.min(...xs)-32,y=Math.min(...ys)-32;
  return {x,y,width:Math.max(...xs)+32-x,height:Math.max(...ys)+32-y};
}
