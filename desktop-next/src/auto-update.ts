export const SMALL_PATCH_LIMIT=8*1024*1024;
export function formatBytes(value:unknown):string{
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)return '大小未知';
  if(value<1024)return `${value} B`;
  if(value<1048576)return `${(value/1024).toFixed(2)} KiB`;
  return `${(value/1048576).toFixed(2)} MiB`;
}
type State={enabled:boolean;release:any;busy:boolean;typing:boolean;live:boolean;approval:boolean};
export function smallPatchAvailable(release:any){return release?.available===true&&release?.patchAvailable===true&&release?.autoPatchAvailable===true&&Number.isSafeInteger(release.patchSize)&&release.patchSize>0&&release.patchSize<=SMALL_PATCH_LIMIT;}
export function createAutomaticUpdater(options:{read:()=>State;install:(version:string)=>Promise<void>;started:()=>void;failed:(error:unknown)=>void;finished:()=>void;now?:()=>number}){
  let running=false,stopped=false;const attempted=new Map<string,number>();
  const now=options.now??Date.now;
  return {stop(){stopped=true;},async tick(){
    const state=options.read(),release=state.release;
    if(stopped||running||!state.enabled||!smallPatchAvailable(release)||state.busy||state.typing||state.live||state.approval)return;
    if(now()-(attempted.get(release.version)??-Infinity)<600000)return;
    running=true;attempted.set(release.version,now());options.started();
    try{await options.install(release.version);}catch(error){if(!stopped)options.failed(error);}
    finally{running=false;if(!stopped)options.finished();}
  }};
}
