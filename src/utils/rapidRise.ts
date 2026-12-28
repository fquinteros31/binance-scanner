import type { RapidDropQuote } from './rapidDrop';

export type RapidRiseEvent={symbol:string;risePct:number;seconds:number;startPrice:number;price:number;at:number;priorRisePct?:number;priorMinutes?:number};
type Bucket={minute:number;firstAt:number;lastAt:number;min:number;max:number;maxRisePct:number};
type State={recent:Array<[number,number]>;history:Bucket[];firstAt:number;lastAt:number;lastAlertPrice?:number;lastAlertAt?:number};

// Prior upward movement is calculated only from observed prices before the rapid rise.
// Minute buckets bound memory and preserve the order of rises within each minute.
export class RapidRiseMonitor{
  private states=new Map<string,State>();
  private readonly rapidMs:number;
  private readonly priorMs:number;
  constructor(private thresholdPct=5,rapidMinutes=3,private priorMaxPct=2,private priorMinutes=60){
    if(!Number.isFinite(thresholdPct)||thresholdPct<.1||thresholdPct>99)throw new Error('Umbral de subida rápida inválido');
    if(!Number.isFinite(rapidMinutes)||rapidMinutes<1||rapidMinutes>60)throw new Error('Ventana de subida rápida inválida');
    if(!Number.isFinite(priorMaxPct)||priorMaxPct<0||priorMaxPct>99)throw new Error('Filtro previo inválido');
    if(!Number.isInteger(priorMinutes)||priorMinutes<0||priorMinutes>1440)throw new Error('Período previo inválido');
    this.rapidMs=rapidMinutes*60000;
    this.priorMs=priorMinutes*60000;
  }
  update(quote:RapidDropQuote,now:number):RapidRiseEvent|undefined{
    const {symbol,price,at}=quote;
    if(!/^[A-Z0-9]+USDT$/.test(symbol)||!Number.isFinite(price)||price<=0||!Number.isFinite(at)||at>now+1000||now-at>15000)return;
    const previous=this.states.get(symbol);
    if(previous&&at<=previous.lastAt)return;
    const usePrior=this.priorMinutes>0;
    // Without regular observations a quiet period cannot be verified.
    const state=previous&&at-previous.lastAt<=120000?previous:{recent:[],history:[],firstAt:at,lastAt:at} as State;
    while(state.recent.length&&state.recent[0][0]<at-this.rapidMs){
      const [time,value]=state.recent.shift()!;
      if(!usePrior)continue;
      const minute=Math.floor(time/60000),last=state.history.at(-1);
      if(last?.minute===minute){last.maxRisePct=Math.max(last.maxRisePct,(value/last.min-1)*100);last.min=Math.min(last.min,value);last.max=Math.max(last.max,value);last.lastAt=time;}
      else state.history.push({minute,firstAt:time,lastAt:time,min:value,max:value,maxRisePct:0});
    }
    if(usePrior){const cutoff=at-this.priorMs-this.rapidMs-60000;while(state.history.length&&state.history[0].lastAt<cutoff)state.history.shift();}
    const trough=state.recent.reduce<[number,number]|undefined>((best,sample)=>!best||sample[1]<=best[1]?sample:best,undefined);
    const risePct=trough?(price/trough[1]-1)*100:0;
    let event:RapidRiseEvent|undefined;
    if(trough&&risePct>=this.thresholdPct){
      const priorStart=trough[0]-this.priorMs;
      if(!usePrior||state.firstAt<=priorStart){
        let low=Infinity,priorRisePct=0;
        for(const bucket of usePrior?state.history:[])if(bucket.lastAt>=priorStart&&bucket.firstAt<=trough[0]){
          if(Number.isFinite(low))priorRisePct=Math.max(priorRisePct,(bucket.max/low-1)*100);
          priorRisePct=Math.max(priorRisePct,bucket.maxRisePct);
          low=Math.min(low,bucket.min);
        }
        for(const [time,value] of usePrior?state.recent:[])if(time>=priorStart&&time<=trough[0]){
          if(Number.isFinite(low))priorRisePct=Math.max(priorRisePct,(value/low-1)*100);
          low=Math.min(low,value);
        }
        const newLeg=state.lastAlertPrice===undefined||price>=state.lastAlertPrice*(1+this.thresholdPct/100)&&at-(state.lastAlertAt??0)>=30000;
        if((!usePrior||priorRisePct<=this.priorMaxPct)&&newLeg){
          event={symbol,risePct,seconds:Math.round((at-trough[0])/1000),startPrice:trough[1],price,at,...(usePrior?{priorRisePct,priorMinutes:this.priorMinutes}:{})};
          state.lastAlertPrice=price;state.lastAlertAt=at;
        }
      }
    }else if(!trough||risePct<this.thresholdPct/2)state.lastAlertPrice=undefined;
    state.recent.push([at,price]);state.lastAt=at;
    this.states.set(symbol,state);
    return event;
  }
}
