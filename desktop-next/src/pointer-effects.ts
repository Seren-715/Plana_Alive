import {useSyncExternalStore} from 'react';

const key='plana-pointer-effects',eventName='plana-pointer-effects-changed';
export const defaultPointerEffects={clickEnabled:true,clickRadius:48,trailEnabled:true,trailWidth:2.7,trailLifetime:300};
export type PointerEffects=typeof defaultPointerEffects;
let cachedRaw:string|null|undefined,cached=defaultPointerEffects;
const number=(value:unknown,fallback:number,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
export function readPointerEffects():PointerEffects{
  let raw:null|string=null;try{raw=localStorage.getItem(key);}catch{}
  if(raw===cachedRaw)return cached;
  cachedRaw=raw;
  let saved:any={};try{saved=JSON.parse(raw||'{}')||{};}catch{}
  cached={clickEnabled:saved.clickEnabled!==false,clickRadius:number(saved.clickRadius,48,20,110),trailEnabled:saved.trailEnabled!==false,trailWidth:number(saved.trailWidth,2.7,1,8),trailLifetime:number(saved.trailLifetime,300,100,800)};
  return cached;
}
export function subscribePointerEffects(listener:()=>void){
  const storage=(event:StorageEvent)=>{if(event.key===key||event.key===null)listener();};
  window.addEventListener('storage',storage);window.addEventListener(eventName,listener);
  return()=>{window.removeEventListener('storage',storage);window.removeEventListener(eventName,listener);};
}
export function savePointerEffects(patch:Partial<PointerEffects>){
  const next={...readPointerEffects(),...patch};
  localStorage.setItem(key,JSON.stringify(next));
  window.dispatchEvent(new Event(eventName));
}
export function usePointerEffects(){return useSyncExternalStore(subscribePointerEffects,readPointerEffects);}
