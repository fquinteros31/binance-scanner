import { rollingBase, type Candle } from './analysis';
import { unusualCapabilities, type UnusualCapabilityProfile, type UnusualReading, type UnusualWindow } from './unusual';
const periods = { '1m':1, '5m':5, '15m':15, '30m':30, '1h':60, '2h':120, '4h':240 } as const;
type Window = UnusualWindow & { previousChange?: number; recentChange: number };
export function watchChanges(candles: Candle[] | undefined, price: number, quoteAt: number, fetchedAt: number, threshold: number, now: number, maxMinutes=120, profile?: UnusualCapabilityProfile): Window[] {
  if(!candles || !(price>0) || !(threshold>0) || now-quoteAt>30000 || quoteAt>now || now-fetchedAt>90000) return [];
  const closed=candles.filter(k=>k.closeTime<now), last=closed.at(-1);
  if(!last || now-last.closeTime>90000) return [];
  const capabilities=unusualCapabilities(profile ?? (maxMinutes<=60?'watch-stocks':'watch-crypto'));
  return Object.entries(periods).flatMap(([period,minutes])=>{
    if(minutes>maxMinutes || !capabilities.windows.includes(period as keyof typeof periods))return [];
    const sample=closed.filter(k=>k.closeTime>=now-(minutes+2)*60000);
    if(sample.some((k,i)=>i>0&&k.time-sample[i-1].time!==60000)) return [];
    const base=rollingBase(closed,now,minutes,60000), previousBase=rollingBase(closed,last.closeTime,minutes,60000);
    if(!base) return [];
    const change=(price/base-1)*100,limit=period==='1m'?2:threshold;
    return [{period:period as keyof typeof periods,change,ratio:Math.abs(change)/limit,direction:change>=0?'up' as const:'down' as const,unusual:false,threshold:limit,typical:0,samples:sample.length,profile:capabilities.profile,previousChange:previousBase?(last.close/previousBase-1)*100:undefined,recentChange:(price/last.close-1)*100}];
  });
}

// Track threshold crossings, not historical maximum-to-minimum drawdowns.
// Already-exceeded thresholds at startup are not replayed as new events.
export class WatchUnusual {
  private states=new Map<string,{armed:boolean;direction:string;until:number;seenAt:number}>();
  private last=new Map<string,UnusualWindow[]>();
  reset(){this.states.clear();this.last.clear();}
  update(symbol:string,windows:Window[],now:number,profile?:UnusualCapabilityProfile):UnusualReading {
    const previous=this.last.get(symbol)??[];
    const capabilities=unusualCapabilities(profile ?? windows[0]?.profile ?? previous[0]?.profile ?? 'watch-crypto');
    if(!windows.length) {
      for(const key of this.states.keys()) if(key.startsWith(symbol+':'))this.states.delete(key);
      return {windows:previous.map(w=>({...w,unusual:false})),events:[],maxRatio:undefined,stale:true,reason:'Última lectura; falta una cotización o referencia reciente. Sin señal activa.',profile:capabilities.profile};
    }
    const result=windows.map(w=>{
      const key=`${symbol}:${w.period}:${w.threshold}`;
      let state=this.states.get(key);
      if(!state || now-state.seenAt>30000) state={armed:w.previousChange!==undefined&&Math.abs(w.previousChange)<w.threshold,direction:w.previousChange!==undefined&&w.previousChange<0?'down':'up',until:0,seenAt:now};
      if(w.ratio<.7 || state.direction!==w.direction) {state.armed=true;state.until=0;}
      if(state.armed && w.ratio>=1 && w.recentChange*(w.direction==='up'?1:-1)>0) {state.armed=false;state.until=now+300000;}
      state.direction=w.direction;state.seenAt=now;this.states.set(key,state);
      return {...w,unusual:state.until>now&&w.ratio>=1};
    });
    this.last.set(symbol,result);
    const events=result.filter(w=>w.unusual);
    const missing=capabilities.windows.filter(period=>!result.some(window=>window.period===period));
    return {windows:result,events,maxRatio:events.length?Math.max(...events.map(w=>w.ratio)):0,reason:`Cambio del precio en ventanas móviles con resolución de 1 min. Se marca solo un cruce nuevo y se conserva 5 min. No se repiten movimientos anteriores al seguimiento.${missing.length?` Midiendo ${missing.join(', ')}: faltan muestras.`:''}`,profile:capabilities.profile};
  }
}
