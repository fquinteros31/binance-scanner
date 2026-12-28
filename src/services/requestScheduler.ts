import type { PerformanceMetrics } from './performanceMetrics';
export type RequestPriority = 'live' | 'normal' | 'report';
const rank: Record<RequestPriority,number> = { live:0, normal:1, report:2 };
type Waiting = { key:string; priority:RequestPriority; signal?:AbortSignal; start:()=>void; reject:(reason:unknown)=>void; abort:()=>void };

export class RequestScheduler {
  private running = 0;
  private background = 0;
  private queue: Waiting[] = [];
  constructor(private metrics:PerformanceMetrics, private capacity=4) {}
  promote(key:string, priority:RequestPriority) {
    for(const item of this.queue)if(item.key===key&&rank[priority]<rank[item.priority])item.priority=priority;
    this.drain();
  }
  acquire(key:string,priority:RequestPriority,signal?:AbortSignal):Promise<()=>void> {
    signal?.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const item:Waiting={key,priority,signal,reject,abort:()=>{
        this.queue=this.queue.filter(entry=>entry!==item);this.update();reject(signal!.reason);
      },start:()=>{
        signal?.removeEventListener('abort',item.abort);
        this.running++;if(item.priority==='report')this.background++;this.update();
        let released=false;
        resolve(()=>{if(released)return;released=true;this.running--;if(item.priority==='report')this.background--;this.drain();});
      }};
      this.queue.push(item);signal?.addEventListener('abort',item.abort,{once:true});this.drain();
    });
  }
  private update(){this.metrics.active=this.running;this.metrics.queued=this.queue.length;}
  private drain() {
    this.queue.sort((a,b)=>rank[a.priority]-rank[b.priority]);
    while(this.running<this.capacity){
      // Reports never occupy the entire client: at least one slot remains for live data.
      const index=this.queue.findIndex(item=>item.priority!=='report'||this.background<this.capacity-1);
      if(index<0)break;
      this.queue.splice(index,1)[0].start();
    }
    this.update();
  }
}
