export type Observation = {symbol:string;price:number;at:number;fresh:boolean;kind?:string;score?:number;low?:number;period?:string;weak?:boolean;early?:boolean;spread?:number;volume?:number;minuteBars?:{time:number;closeTime:number;open:number;close:number}[];minuteFetchedAt?:number;min4h?:number;min24h?:number};
export type Episode = {since:number;lastSeen:number;kind:string;score:number;low?:number;warning?:string;warningAt?:number;notified?:string[];armed?:boolean;peak?:number;min4h?:number;min24h?:number};
export type Outcome = {at:number;price?:number;net?:number};
export type SignalRecord = {id:string;scope:string;symbol:string;kind:string;score?:number;period?:string;low?:number;spread?:number;volume?:number;at:number;price:number;fee:number;high:number;lowObserved:number;lastAt:number;gap:boolean;outcomes:Record<string,Outcome>};
export type Position = {price:number;openedAt:number;fee:number;high:number;lastAt:number};
const horizons=[5,15,30,60];
export const netReturn=(entry:number,exit:number,fee:number)=>(exit*(1-fee/100)/(entry*(1+fee/100))-1)*100;
export type JournalStats={records:number;samples:number;completeEpisodes:number;pendingEpisodes:number;interruptedEpisodes:number;positiveSamples:number;negativeSamples:number;observedFrom?:number;observedTo?:number};
export function journalStats(records:SignalRecord[]):JournalStats{
  let samples=0,completeEpisodes=0,pendingEpisodes=0,interruptedEpisodes=0,positiveSamples=0,negativeSamples=0,observedFrom=Infinity,observedTo=-Infinity;
  for(const record of records){
    observedFrom=Math.min(observedFrom,record.at);observedTo=Math.max(observedTo,record.lastAt||record.at);
    const netValues=horizons.map(month=>record.outcomes?.[month]?.net).filter((value):value is number=>typeof value==='number'&&Number.isFinite(value));
    const missing=horizons.some(month=>!record.outcomes?.[month]);
    const incomplete=horizons.some(month=>record.outcomes?.[month]&&record.outcomes[month].net===undefined);
    if(record.gap||incomplete)interruptedEpisodes++;
    else if(missing)pendingEpisodes++;
    else completeEpisodes++;
    if(!record.gap){samples+=netValues.length;positiveSamples+=netValues.filter(value=>value>0).length;negativeSamples+=netValues.filter(value=>value<0).length;}
  }
  return {records:records.length,samples,completeEpisodes,pendingEpisodes,interruptedEpisodes,positiveSamples,negativeSamples,observedFrom:observedFrom===Infinity?undefined:observedFrom,observedTo:observedTo===-Infinity?undefined:observedTo};
}
export class TradeJournal {
  episodes=new Map<string,Episode>(); records:SignalRecord[]=[]; positions:Record<string,Position>={}; fee=.1;
  listeners=new Set<()=>void>(); version=0; private savedAt=0;
  constructor(private storage?:Storage){
    try {const v=JSON.parse(storage?.getItem('scanner_trade_journal_v1')??'null');
      if(v){this.records=Array.isArray(v.records)?v.records.filter((r:any)=>r&&r.price>0&&Number.isFinite(r.at)&&r.outcomes&&typeof r.outcomes==='object').slice(0,500):[];
        this.positions=Object.fromEntries(Object.entries(v.positions??{}).filter(([s,p]:[string,any])=>/^[A-Z0-9]+USDT$/.test(s)&&Number.isFinite(p.price)&&p.price>0&&Number.isFinite(p.openedAt)&&Number.isFinite(p.high)&&p.high>=0&&Number.isFinite(p.fee)&&p.fee>=0&&p.fee<=2)) as Record<string,Position>;
        if(Array.isArray(v.episodes))this.episodes=new Map(v.episodes.filter((e:any)=>Array.isArray(e)&&typeof e[0]==='string'&&Number.isFinite(e[1]?.since)&&Number.isFinite(e[1]?.lastSeen)&&typeof e[1]?.kind==='string').slice(-1000));
        if(Number.isFinite(v.fee)&&v.fee>=0&&v.fee<=2)this.fee=v.fee;}
    }catch{}
  }
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn);};};
  snapshot=()=>this.version;
  save=()=>{try{this.storage?.setItem('scanner_trade_journal_v1',JSON.stringify({records:this.records,positions:this.positions,fee:this.fee,episodes:[...this.episodes]}));}catch{}};
  private publish(now:number){this.version++;for(const fn of this.listeners)fn();if(now-this.savedAt>=10000){this.save();this.savedAt=now;}}
  setFee(fee:number){if(Number.isFinite(fee)&&fee>=0&&fee<=2){this.fee=fee;this.save();this.publish(Date.now());}}
  stats(){return journalStats(this.records);}
  clearHistory(){this.records=[];this.save();this.publish(Date.now());}
  setPosition(symbol:string,price:number|undefined,now:number,current?:number){
    if(price===undefined)delete this.positions[symbol];
    else if(Number.isFinite(price)&&price>0)this.positions[symbol]={price,openedAt:now,fee:this.fee,high:current&&Number.isFinite(current)&&current>0?current:0,lastAt:now};
    this.save();this.publish(now);
  }
  observe(scope:string,rows:Observation[],now:number,options:{weaknessAlerts?:boolean;minimumMode?:'stock'}={}):string[]{
    const alerts:string[]=[];
    for(const row of rows){
      if(!row.fresh||!(row.price>0)||row.at>now+1000||now-row.at>30000)continue;
      const key=`${scope}:${row.symbol}`;let ep=this.episodes.get(key);
      if(ep&&now-ep.lastSeen>3600000){this.episodes.delete(key);ep=undefined;}
      let warning:string|undefined,warningKey:string|undefined;
      if(ep&&now-ep.lastSeen<=120000&&ep.kind!=='Inusual'){
        if(options.minimumMode==='stock'&&ep.low&&ep.low>0){
          ep.peak=Math.max(ep.peak??row.price,row.price);
          const recentMinutes=now-(row.minuteFetchedAt??0)<=120000
            ?(row.minuteBars??[]).filter(b=>b.closeTime>ep!.since&&b.closeTime<=now&&now-b.closeTime<=120000).sort((a,b)=>a.closeTime-b.closeTime):[];
          const last=recentMinutes.at(-1),previous=recentMinutes.at(-2);
          const greenTurn=!!(last&&previous&&last.time-previous.time===60000&&last.open<last.close&&previous.open<previous.close&&last.close>=ep.low*1.003);
          if(ep.peak>=ep.low*1.006||greenTurn)ep.armed=true;
          const buffer=Math.max(.15,Number.isFinite(row.spread)?Math.max(0,row.spread!)*2:0);
          const boundary=ep.low*(1-buffer/100);
          if(ep.armed&&row.price<boundary){
            const confirmed=!!last&&last.close<boundary;
            warningKey=confirmed?'stock-minimum-confirmed':'stock-minimum-provisional';
            const context=[ep.min4h&&row.price<ep.min4h?'mínimo 4 h':undefined,ep.min24h&&row.price<ep.min24h?'mínimo 24 h':undefined].filter(Boolean).join(' y ');
            warning=`Mínimo perdido · ${confirmed?'confirmado cierre 1m':'provisional'} (nivel ${ep.low.toPrecision(7)}; rebote +${((ep.peak/ep.low-1)*100).toFixed(2)}%${context?`; también ${context}`:''})`;
          }
        }else if(ep.low&&row.price<ep.low){warning='Mínimo perdido';warningKey=warning;}
        if(!warning&&options.weaknessAlerts!==false&&row.weak&&Number.isFinite(row.score)&&(row.score??0)<=ep.score-15){warning='Rebote pierde fuerza';warningKey=warning;}
      }
      if(ep&&warning){ep.warning=warning;ep.warningAt=now;if(warningKey&&!ep.notified?.includes(warningKey)){alerts.push(`${row.symbol}: ${warning}`);ep.notified=[...(ep.notified??[]),warningKey];}}
      const pendingStockBreak=options.minimumMode==='stock'&&ep?.armed&&ep.kind!=='Inusual'&&ep.notified?.includes('stock-minimum-provisional')&&!ep.notified?.includes('stock-minimum-confirmed')&&now-ep.lastSeen<=120000;
      const starts=!!row.kind&&(!ep||now-ep.lastSeen>120000||ep.kind!==row.kind&&!pendingStockBreak);
      if(starts){
        ep={since:now,lastSeen:now,kind:row.kind!,score:row.score??0,low:row.low,peak:row.price,armed:options.minimumMode==='stock'&&!!row.low&&row.price>=row.low*1.006,min4h:row.min4h,min24h:row.min24h,warning,warningAt:warning?now:undefined};this.episodes.set(key,ep);
        if(!this.records.some(r=>r.scope===scope&&r.symbol===row.symbol&&r.kind===row.kind&&now-r.at<600000)){
          this.records.unshift({id:`${key}:${now}`,scope,symbol:row.symbol,kind:row.kind!,score:row.score,period:row.period,low:row.low,spread:row.spread,volume:row.volume,at:now,price:row.price,fee:this.fee,high:row.price,lowObserved:row.price,lastAt:now,gap:false,outcomes:{}});
          this.records=this.records.slice(0,500);
        }
      }else if(ep&&row.kind){ep.lastSeen=now;}
      if(ep&&!warning&&ep.warningAt&&now-ep.warningAt>120000){ep.warning=undefined;}
    }
    this.publish(now);return alerts;
  }
  quotes(rows:{symbol:string;price:number;at:number}[],now:number){
    const quotes=new Map(rows.filter(q=>q.price>0&&Number.isFinite(q.price)&&now-q.at<=30000&&q.at<=now+1000).map(q=>[q.symbol,q]));
    for(const r of this.records){
      if(Object.keys(r.outcomes).length===horizons.length)continue;
      const q=quotes.get(r.symbol);
      if(q&&q.at>r.lastAt&&q.at<=r.at+3600000){if(q.at-r.lastAt>30000)r.gap=true;r.high=Math.max(r.high,q.price);r.lowObserved=Math.min(r.lowObserved,q.price);r.lastAt=q.at;}
      for(const m of horizons){const due=r.at+m*60000;if(r.outcomes[m]||now<due)continue;
        if(q&&q.at>=due&&q.at<=due+30000)r.outcomes[m]={at:q.at,price:q.price,net:netReturn(r.price,q.price,r.fee)};
        else if(now>due+30000){r.outcomes[m]={at:due};r.gap=true;}
      }
    }
    for(const [symbol,p] of Object.entries(this.positions)){const q=quotes.get(symbol);if(q&&q.at>p.lastAt){p.high=Math.max(p.high,q.price);p.lastAt=q.at;}}
    this.publish(now);
  }
}
let storage:Storage|undefined;try{storage=globalThis.localStorage;}catch{}
export const tradeJournal=new TradeJournal(storage);
