export const STANDBY_TAP_GAP_MS=1500;
type Timer=ReturnType<typeof setTimeout>;
type Clock={schedule:(fn:()=>void,delay:number)=>Timer;cancel:(timer:Timer)=>void};
// Expire progress even when no further pointer event arrives.
export class StandbyTaps {
  count=0;
  private last:number|undefined;
  private timer:Timer|undefined;
  private generation=0;
  constructor(private changed:(count:number)=>void=()=>{},private clock:Clock={schedule:(fn,delay)=>setTimeout(fn,delay),cancel:timer=>clearTimeout(timer)}){}
  private cancelTimer(){this.generation++;if(this.timer!==undefined)this.clock.cancel(this.timer);this.timer=undefined;}
  reset(){this.cancelTimer();this.count=0;this.last=undefined;this.changed(0);}
  dispose(){this.cancelTimer();this.count=0;this.last=undefined;}
  tap(now=performance.now()){
    this.cancelTimer();
    this.count=this.last===undefined||now<this.last||now-this.last>=STANDBY_TAP_GAP_MS?1:this.count+1;
    this.last=now;
    if(this.count>=5){this.reset();return true;}
    this.changed(this.count);
    const generation=this.generation;
    this.timer=this.clock.schedule(()=>{if(generation===this.generation)this.reset();},STANDBY_TAP_GAP_MS);
    return false;
  }
}
