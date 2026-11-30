export type Bounds={x:number;y:number;width:number;height:number};
export function placeComposer(view:Bounds,model:Bounds|null,width:number,height:number,offsetX=0,offsetY=12){
 const margin=Math.min(12,view.width/4,view.height/4);
 const availableWidth=Math.max(1,view.width-margin*2),availableHeight=Math.max(1,view.height-margin*2);
 const w=Math.min(Math.max(1,width),availableWidth),h=Math.min(Math.max(1,height),availableHeight);
 const center=model&&Number.isFinite(model.x+model.width/2)?model.x+model.width/2:view.x+view.width/2;
 const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
 return {left:clamp(center+offsetX-w/2,view.x+margin,view.x+view.width-margin-w),top:clamp(view.y+view.height-Math.max(margin,offsetY)-h,view.y+margin,view.y+view.height-margin-h),width:w,maxHeight:availableHeight};
}
