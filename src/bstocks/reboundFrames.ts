import { drawdowns, reboundLifecycle } from './drawdown';
import { atr, type StockRow } from './analysis';
export const reboundPeriods = ['15m','30m','1h','2h','4h','8h','12h','24h','2d','4d','7d','14d'] as const;
export type ReboundPeriod = typeof reboundPeriods[number];
export function reboundFrames(row: StockRow, now: number, minDrop = .6, regular = true, feePct = .1) {
  const windows=drawdowns(row,now), fast=(row.bars?.fast??[]).filter(k=>k.closeTime<now), a=atr(fast);
  const last=fast.at(-1), previous=fast.at(-2), price=row.quote?.price;
  const fresh=!!(price && row.quote && now-row.quote.at<=30000 && row.bars && now-row.bars.fetchedAt<=180000 && last && now-last.closeTime<=360000 && !row.error);
  const spread=row.book ? (row.book.ask/row.book.bid-1)*100 : undefined;
  const liquid=spread!==undefined && spread<=.3 && now-(row.book?.at??0)<=30000;
  const frames=Object.fromEntries(reboundPeriods.map(period=>{
    const w=windows.find(w=>w.period===period);
    if(!w || !a || !price) return [period,undefined];
    const recovery=(price-w.low)/(w.peak.high-w.low), life=reboundLifecycle(windows,w,a);
    const older=[...(row.bars?.hourly??[]),...fast].filter(k=>k.closeTime<w.peak.time && now-k.time<=14*86400000);
    const broadLow=older.length?Math.min(...older.map(k=>k.low)):w.low;
    const riseBefore=(w.peak.high/broadLow-1)*100;
    const highPullback=riseBefore>=5 && (price/broadLow-1)*100>=3 && w.fall<Math.max(3,riseBefore*.35);
    const blocked=life.blocked||highPullback;
    const sufficient=w.fall>=Math.max(minDrop,1.5*a/w.low*100);
    const early=w.distance<3 && recovery<1/3;
    const rising=!!(last && previous && last.closeTime>w.lowAt && last.close>previous.close && last.close>last.open && price>=last.close && price>w.low);
    const minuteRising=!!(row.pace?.net && row.pace.net>0 && now-(row.pace.updatedAt??0)<=120000 && last && price>last.close && w.distance>=.1);
    const turning=minuteRising || (rising && (row.pace?.net??-1)>=0 && now-(row.pace?.updatedAt??0)<=120000);
    const tick=row.tickSize||0, round=(n:number,up:boolean)=>tick?(up?Math.ceil(n/tick):Math.floor(n/tick))*tick:n;
    const entry=round(w.low+Math.max(w.low*.001,a*.2),true), stop=round(w.low-Math.max(a*.1,tick*2),false),target=round(w.low+(w.peak.high-w.low)/3,false);
    const purchase=Math.max(price,row.book?.ask??price,entry), fee=feePct/100;
    const rr=(target*(1-fee)-purchase*(1+fee))/(purchase*(1+fee)-stop*(1-fee));
    const eligible=fresh && regular && liquid && sufficient && early && !blocked && turning && price>=entry && rr>=1.2;
    const label=blocked?'Rebote ya desarrollado':!sufficient?'Sin caída suficiente':!early?'Fuera de entrada temprana':!turning?'Esperar giro':!fresh?'Actualizar datos':!regular?'Fuera de sesión':!liquid?'Revisar spread':price<entry?'Esperar nivel de giro':rr<1.2?'Margen neto insuficiente':rising?'Giro con cierre 5m':'Giro temprano';
    const score=blocked||!sufficient||!early?0:Math.round(Math.max(0,Math.min(100,(eligible?75:turning?45:15)+(1-Math.max(0,recovery)*3)*15+(rising?10:0))));
    return [period,{...w,recovery,eligible,score,label,fresh,turning,blocked,entry,stop,target,rr}];
  })) as Partial<Record<ReboundPeriod, { period:string; low:number; lowAt:number; fall:number; distance:number; recovery:number; eligible:boolean; score:number; label:string; fresh:boolean; turning:boolean; blocked:boolean; entry:number;stop:number;target:number;rr:number }>>;
  const ranked=Object.values(frames).filter(Boolean).sort((a,b)=>b!.score-a!.score);
  const best=ranked[0];
  const aligned=Object.values(frames).filter(f=>f && f.score>0 && f.turning && f.recovery<1/3).length;
  const combined=best?{...best,score:best.eligible?Math.min(100,best.score+Math.min(5,aligned-1)):best.score,aligned}:undefined;
  return {frames,combined};
}
