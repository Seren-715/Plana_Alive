// Keep a small forgiving edge around the rendered model, independent of window size.
export function withinCharacter(x:number,y:number,encoded?:string,padding=8):boolean{
  try{
    const r=JSON.parse(encoded||'null');
    return !!r&&[r.x,r.y,r.width,r.height,x,y].every(Number.isFinite)&&r.width>0&&r.height>0&&x>=r.x-padding&&x<=r.x+r.width+padding&&y>=r.y-padding&&y<=r.y+r.height+padding;
  }catch{return false;}
}
