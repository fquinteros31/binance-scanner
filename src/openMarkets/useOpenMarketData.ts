import { marketFeed } from '../services/marketFeed';
import { useEffect,useRef,useState } from 'react';
import { fetchCatalog,initialCatalog } from '../bstocks/catalog';
import { chileDate,chileTime,chileToUtc,addDays } from '../historical/time';
import type { Candle } from '../utils/analysis';
import { marketClient } from '../services/market';
import { historicalCandles } from '../historical/binance';
import { bounceWindowStart,bounceWindowEnd,nextBounceBoundary,defaultBounceWindow,type BounceWindowConfig } from './bounceWindow';
import { FRESHNESS_MS,isQuoteFresh } from '../utils/freshness';
import { marketSessionDefinition, OPENING_START, OPENING_END, OPENING_LAST_MINUTE } from './marketSession';

export { OPENING_START, OPENING_END, OPENING_LAST_MINUTE } from './marketSession';
export type OpenMarketTab='crypto'|'opening'|'bounce'|'asia';
export type MarketRow={symbol:string;price?:number;quoteAt?:number;bars:Candle[];updatedAt:number;error?:string};
const catalog=initialCatalog();
export const stockSymbols=catalog.assets.map(a=>a.symbol);
export const asiaDefaults=['BABABUSDT','KORUBUSDT','EWYBUSDT','SKHYBUSDT'];
const byTime=(bars:Candle[])=>[...new Map(bars.map(k=>[k.time,k])).values()].sort((a,b)=>a.time-b.time);

// La clave de dueño incluye pestaña, instantes y versión del catálogo para no mezclar filas de otra sesión.
export function marketOwnerKey(tab:OpenMarketTab,start:number,end:number,version=0){return `${tab}:${start}:${end}:v${version}`;}
// Un catálogo de fallback incompleto nunca reemplaza la lista completa ya conocida.
export function mergeCatalogSymbols(current:readonly string[],next:readonly string[],fallback:boolean){
  const unique=[...new Set(next.filter(symbol=>typeof symbol==='string'&&symbol.length>0))];
  if(fallback&&unique.length<current.length)return [...current];
  return unique;
}
export function newCatalogSymbols(previous:readonly string[],next:readonly string[]){
  const seen=new Set(previous);
  return next.filter(symbol=>!seen.has(symbol));
}

export function sessionStart(tab:OpenMarketTab,now:number,bounceWindow:BounceWindowConfig=defaultBounceWindow){
  if(tab==='bounce')return bounceWindowStart(now,bounceWindow);
  const definition=marketSessionDefinition(tab,bounceWindow),local=chileTime(now,false),date=definition.overnight&&local<definition.startTime?addDays(chileDate(now),-1):chileDate(now);
  return chileToUtc(date,definition.startTime);
}
export function sessionEnd(tab:OpenMarketTab,start:number,bounceWindow:BounceWindowConfig=defaultBounceWindow){
  if(tab==='bounce')return bounceWindowEnd(start,bounceWindow);
  const definition=marketSessionDefinition(tab,bounceWindow),date=addDays(chileDate(start),definition.crossesMidnight?1:0);
  return chileToUtc(date,definition.endTime)-1;
}
export function useOpenMarketData(active:boolean,tab:OpenMarketTab,asiaSymbols:string[],bounceWindow:BounceWindowConfig=defaultBounceWindow){
  const [rows,setRows]=useState<Record<string,MarketRow>>({}),[notice,setNotice]=useState(''),[progress,setProgress]=useState({done:0,total:0});
  const [availableStocks,setAvailableStocks]=useState(stockSymbols);
  const availableStocksRef=useRef<string[]>(stockSymbols);
  const catalogVersionRef=useRef(0);
  const sessionIdentityRef=useRef('');
  const [owner,setOwner]=useState<{tab:OpenMarketTab;start:number;end:number;version:number}|null>(null);
  const cache=useRef(new Map<string,Candle[]>());
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>,currentSession='',completedSession='';
    const version=catalogVersionRef.current;
    void fetchCatalog(controller.signal).then(next=>{
      const merged=mergeCatalogSymbols(availableStocksRef.current,next.assets.map(asset=>asset.symbol),next.fallback);
      const changed=merged.length!==availableStocksRef.current.length||merged.some((symbol,index)=>symbol!==availableStocksRef.current[index]);
      if(changed&&!controller.signal.aborted){
        const added=newCatalogSymbols(availableStocksRef.current,merged);
        availableStocksRef.current=merged;
        catalogVersionRef.current++;
        if(added.length)cache.current.forEach((bars,symbol)=>{if(added.includes(symbol))cache.current.delete(symbol);});
        setAvailableStocks(merged);
      }
    }).catch(()=>{});
    const run=async()=>{
      const signal=controller.signal,now=Date.now(),start=sessionStart(tab,now,bounceWindow),end=sessionEnd(tab,start,bounceWindow),identity=`${tab}:${start}:${end}`,sessionKey=marketOwnerKey(tab,start,end,version);
      if(completedSession===sessionKey){timer=setTimeout(run,Math.max(1000,nextBounceBoundary(now,bounceWindow)-now));return;}
      if(currentSession!==sessionKey){
        currentSession=sessionKey;
        if(sessionIdentityRef.current!==identity){sessionIdentityRef.current=identity;setRows({});}
        setOwner({tab,start,end,version});
      }
      if(now<start){setNotice(`Sesión pendiente de las ${marketSessionDefinition(tab,bounceWindow).startTime} (${marketSessionDefinition(tab,bounceWindow).label}, hora de Chile)`);timer=setTimeout(run,Math.max(1000,start-now));return;}
      const queryEnd=Math.min(now,end);
      try{
        const overlap=tab==='asia'&&now<=sessionEnd('asia',start);
        const fetchStart=overlap?sessionStart('crypto',now):start;
        const activeSymbols=mergedSymbolsSnapshot(availableStocksRef.current,availableStocks);
        const symbols=tab==='crypto'?[...activeSymbols,'BTCUSDT','ETHUSDT']:tab==='asia'?(overlap?[...activeSymbols,'BTCUSDT','ETHUSDT',...asiaSymbols]:asiaSymbols):activeSymbols;
        const [allowed,tickers]=await Promise.all([marketClient.symbols(signal),marketFeed.snapshot(signal)]);
        if(signal.aborted||version!==catalogVersionRef.current)return;
        const quotes=tickers;
        const requested=[...new Set(symbols)].filter(s=>allowed.has(s));setProgress({done:0,total:requested.length});
        let complete=true;
        let cursor=0,done=0,buffer:Record<string,MarketRow>={};
        const flush=()=>{if(signal.aborted||version!==catalogVersionRef.current||!Object.keys(buffer).length)return;const batch=buffer;buffer={};setRows(old=>({...old,...batch}));setProgress({done,total:requested.length});};
        await Promise.all(Array.from({length:3},async()=>{
          while(cursor<requested.length&&!signal.aborted&&version===catalogVersionRef.current){
            const symbol=requested[cursor++],prior=cache.current.get(symbol)??[];
            try{
              const cachedBars=prior.filter(c=>c.time>=fetchStart&&c.time<=queryEnd),covered=cachedBars.length>0&&cachedBars[0].time===fetchStart;
              const fetchFrom=covered?Math.max(fetchStart,cachedBars.at(-1)!.time):fetchStart;
              const incoming=fetchFrom<=queryEnd?await historicalCandles(symbol,'1m',fetchFrom,queryEnd,signal,undefined,0):[];
              if(signal.aborted||version!==catalogVersionRef.current)return;
              const merged=byTime([...prior,...incoming]);
              const bars=merged.filter(c=>c.time>=fetchStart&&c.time<=queryEnd),completeStart=bars[0]?.time===fetchStart,continuous=bars.every((bar,index)=>index===0||bar.time===bars[index-1].time+60000);
              if(!completeStart||!continuous||!bars.length||bars.at(-1)!.time<Math.floor(queryEnd/60000)*60000)complete=false;
              const quote=quotes.get(symbol),last=bars.at(-1),live=now<=queryEnd;
              const finalVerified=now<=end||!!(last&&marketClient.candleCache.read(symbol,'1m',last.time,0));
              if(!finalVerified)complete=false;
              const price=live&&quote&&isQuoteFresh(quote.closeTime,now,FRESHNESS_MS.quoteAcrossModules)?+quote.lastPrice:last&&(now>queryEnd||isQuoteFresh(last.closeTime,now,FRESHNESS_MS.quoteAcrossModules))?last.close:undefined;
              cache.current.set(symbol,merged.filter(c=>c.time>=now-2*86400000));
              buffer[symbol]={symbol,price,quoteAt:quote?.closeTime,bars:tab==='crypto'||tab==='asia'||completeStart&&continuous?bars:[],updatedAt:now,error:now>=start&&(!completeStart||!continuous||!finalVerified)?'Historial parcial de la sesión':undefined};
            }catch(error){if(signal.aborted)return;complete=false;buffer[symbol]={symbol,price:undefined,bars:prior.filter(c=>c.time>=fetchStart&&c.time<=queryEnd),updatedAt:now,error:error instanceof Error?error.message:'Consulta no disponible'};}
            done++;if(done%10===0)flush();
          }
        }));
        if(signal.aborted||version!==catalogVersionRef.current)return;
        flush();
        if(tab==='bounce'&&now>end&&complete&&requested.length)completedSession=sessionKey;
        if(!signal.aborted&&version===catalogVersionRef.current)setNotice(requested.length?`Datos actualizados ${new Date(now).toLocaleTimeString('es-CL')}`:'No hay pares Spot disponibles para esta selección');
      }catch(error){if(!signal.aborted&&version===catalogVersionRef.current)setNotice(error instanceof Error?error.message:'No se pudo consultar Binance');}
      finally{
        if(!signal.aborted&&version===catalogVersionRef.current){
          const next=completedSession===currentSession?nextBounceBoundary(Date.now(),bounceWindow)-Date.now():tab==='bounce'?(sessionStart(tab,Date.now(),bounceWindow)!==start?0:Math.min(20000,nextBounceBoundary(Date.now(),bounceWindow)-Date.now(),Date.now()<=end?end+1-Date.now():20000)):now>=end
            ?tab==='asia'||tab==='crypto'?chileToUtc(chileDate(now),'21:00')-Date.now():chileToUtc(addDays(chileDate(now),1),OPENING_START)-Date.now()
            :20000;
          timer=setTimeout(run,Math.max(1000,next));
        }
      }
    };
    void run();
    return()=>{controller.abort();clearTimeout(timer);};
  },[active,tab,asiaSymbols,bounceWindow.startTime,bounceWindow.endTime,bounceWindow.live,availableStocks]);
  return {rows:active&&owner?.tab===tab&&owner.version===catalogVersionRef.current&&owner.start===sessionStart(tab,Date.now(),bounceWindow)&&owner.end===sessionEnd(tab,owner.start,bounceWindow)?rows:{},notice,progress,availableStocks};
}
function mergedSymbolsSnapshot(refSymbols:string[],stateSymbols:string[]){
  return stateSymbols.length?stateSymbols:refSymbols;
}
