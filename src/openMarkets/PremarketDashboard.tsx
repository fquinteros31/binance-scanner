import { useEffect,useMemo,useRef,useState,type MutableRefObject,type ReactNode } from 'react';
import { cryptoProxySymbols } from '../historical/cryptoProxies';
import { LastDropCell } from '../components/LastDropCell';
import type { LastDrop } from '../utils/lastUnusualDrop';
import { chileDate,chileToUtc } from '../historical/time';
import type { Candle } from '../utils/analysis';
import { asRecord, readPreference, writePreference } from '../services/preferences';
import type { MarketRow } from './useOpenMarketData';
import { sessionEnd,sessionStart } from './useOpenMarketData';
import { evaluateSessionMetrics,compareSortValues,type SessionMetrics,type SortDirection,type SortValue } from './sessionMetrics';
import { evaluateCryptoContext,evaluatePremarket,type CryptoContext,type CryptoReference,type PremarketReading } from './premarket';
import { advancePremarketAlerts,premarketPriority,premarketStatus,type PremarketAlertConfig,type PremarketAlertKind,type PremarketAlertState } from './premarketAlerts';
import { downloadVisibleTable } from '../utils/tableMarkdown';
import { starColumn } from './starColumn';
import { meetsMinimumMovement } from './minimumMovement';
import { accumulatedColumn,type AccumulatedSnapshot } from './accumulatedDays';

type Group='CRYPTO'|'BSTOCKS';
type Row={symbol:string;reading?:PremarketReading;session?:SessionMetrics;error?:string};
type Column={key:string;label:string;value:(row:Row)=>SortValue;render:(row:Row)=>ReactNode};
export type PremarketNotice={symbol:string;source:'Premarket';type:PremarketAlertKind;value:number;text:string;price?:number;quoteAt?:number;observedAt?:number;episode?:string};
type RecentAlert={symbol:string;source:string;at:number};
const button='rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:border-amber-400';
const pct=(value?:number)=>value===undefined||!Number.isFinite(value)?'—':`${value>=0?'+':''}${value.toFixed(2)}%`;
const numeric=(value?:number,digits=2)=>value===undefined||!Number.isFinite(value)?'—':value.toLocaleString('en-US',{maximumFractionDigits:digits});
const time=(at?:number)=>at===undefined?'—':new Date(at).toLocaleTimeString('es-CL',{timeZone:'America/Santiago',hour12:false});
const link=(symbol:string)=>`https://www.binance.com/en/trade/${symbol.slice(0,-4)}_USDT?type=spot`;
const isReference=(value:unknown):value is CryptoReference=>value==='BTC'||value==='ETH'||value==='BTC_ETH'||value==='NONE';
const validSymbol=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z0-9]+USDT$/.test(value);
function parseCryptoSymbols(value:unknown):string[]|undefined{return Array.isArray(value)?[...new Set(value.filter(validSymbol))]:undefined;}
function parseReferences(value:unknown):Record<string,CryptoReference>|undefined{
  const record=asRecord(value);if(!record)return undefined;
  const result:Record<string,CryptoReference>={MSTRBUSDT:'BTC',COINBUSDT:'BTC_ETH'};
  for(const [symbol,reference] of Object.entries(record))if(validSymbol(symbol)&&isReference(reference))result[symbol]=reference;
  return result;
}
const parseBounded=(min:number,max:number)=>(value:unknown):number|undefined=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:undefined;
function save(key:string,value:unknown){writePreference(key,value);}
function lowBand(at?:number){if(at===undefined)return '—';const local=time(at),[hour,minute]=local.split(':').map(Number),half=minute<30?'00–29':'30–59';return `${String(hour).padStart(2,'0')}:${half}`;}
const contextText=(context?:CryptoContext)=>context?`${pct(context.change30mPct)} 30m · recupera ${pct(context.recoveryPct)}`:'—';

export function PremarketDashboard({rows,availableStocks,now,lastDrops,alertStates,onAlert,recentAlerts,visible=true,pins,togglePin,minimumMovementPct,accumulated}:{
  rows:Record<string,MarketRow>;availableStocks:string[];now:number;alertStates:MutableRefObject<Map<string,PremarketAlertState>>;
  lastDrops:Map<string,LastDrop|undefined>;onAlert:(alert:PremarketNotice)=>void;recentAlerts:RecentAlert[];visible?:boolean;pins:string[];togglePin:(symbol:string)=>void;minimumMovementPct:number;accumulated:AccumulatedSnapshot;
}){
  const [cryptoSymbols,setCryptoSymbols]=useState<string[]>(()=>readPreference('premarket_crypto_symbols',parseCryptoSymbols,[...cryptoProxySymbols]));
  const [references,setReferences]=useState<Record<string,CryptoReference>>(()=>readPreference('premarket_references',parseReferences,{MSTRBUSDT:'BTC',COINBUSDT:'BTC_ETH'}));
  const [trackingDrop,setTrackingDrop]=useState(()=>readPreference('premarket_tracking_drop',parseBounded(0,100),.5));
  const [dropAlert,setDropAlert]=useState(()=>readPreference('premarket_drop_alert',parseBounded(Number.MIN_VALUE,100),1));
  const [recoveryAlert,setRecoveryAlert]=useState(()=>readPreference('premarket_recovery_alert',parseBounded(Number.MIN_VALUE,100),.5));
  const [dropFilter,setDropFilter]=useState(0),[recoveryFilter,setRecoveryFilter]=useState(0);
  const [stateFilter,setStateFilter]=useState<'all'|'active'|'newLow'|'failed'|'recovering'|'inactive'>('all');
  const [referenceFilter,setReferenceFilter]=useState<CryptoReference|'ALL'>('ALL');
  const [showBand,setShowBand]=useState(false),[selected,setSelected]=useState<string|null>(null);
  const [sorts,setSorts]=useState<Record<Group,{key:string;direction:SortDirection}|null>>({CRYPTO:null,BSTOCKS:null});
  const calculationCache=useRef(new Map<string,{bars:Candle[];price:number;start:number;minute:number;drop:number;reading?:PremarketReading;session?:SessionMetrics}>());
  const tableRefs=useRef<Record<Group,HTMLTableElement|null>>({CRYPTO:null,BSTOCKS:null});
  const start=sessionStart('crypto',now),end=sessionEnd('crypto',start),asOf=Math.min(now,end+1),config:PremarketAlertConfig={dropPct:dropAlert,recoveryPct:recoveryAlert};
  const cryptoSet=useMemo(()=>new Set(cryptoSymbols),[cryptoSymbols]);
  const contexts=useMemo(()=>{
    const read=(symbol:'BTCUSDT'|'ETHUSDT')=>{const row=rows[symbol],bars=row?.bars.filter(bar=>bar.time>=start&&bar.time<=end)??[];
      return row?.price&&bars.length?{context:evaluateCryptoContext(symbol,bars,row.price,asOf),session:evaluateSessionMetrics(bars,row.price,start,end)}:undefined;};
    return {BTC:read('BTCUSDT'),ETH:read('ETHUSDT')};
  },[rows,start,end,asOf]);
  const allRows=useMemo(()=>availableStocks.map(symbol=>{
    const row=rows[symbol],price=row?.price,minute=Math.floor(asOf/60_000),cached=calculationCache.current.get(symbol);
    if(!row?.bars.length||!price)return {symbol,error:row?.error};
    let evaluated:PremarketReading|undefined,session:SessionMetrics|undefined;
    if(cached&&cached.bars===row.bars&&cached.price===price&&cached.start===start&&cached.minute===minute&&cached.drop===trackingDrop){
      evaluated=cached.reading&&{...cached.reading,
        minutesSinceDynamicLow:cached.reading.dynamicLowTime===undefined?undefined:(asOf-cached.reading.dynamicLowTime)/60_000,
        minutesSinceEventPeak:cached.reading.eventPeakTime===undefined?undefined:(asOf-cached.reading.eventPeakTime)/60_000};
      session=cached.session;
    }else{
      const bars=row.bars.filter(bar=>bar.time>=start&&bar.time<=end);
      evaluated=bars.length?evaluatePremarket(symbol,bars,price,asOf,trackingDrop):undefined;
      session=bars.length?evaluateSessionMetrics(bars,price,start,end):undefined;
      calculationCache.current.set(symbol,{bars:row.bars,price,start,minute,drop:trackingDrop,reading:evaluated,session});
    }
    return {symbol,reading:evaluated&&now>end?{...evaluated,eventActive:false}:evaluated,session,error:row.error};
  }),[availableStocks,rows,start,end,asOf,trackingDrop]);
  const bySymbol=useMemo(()=>new Map(allRows.map(row=>[row.symbol,row])),[allRows]);

  const priorConfig=useRef(`${trackingDrop}:${dropAlert}:${recoveryAlert}`);
  useEffect(()=>{const signature=`${trackingDrop}:${dropAlert}:${recoveryAlert}`;if(priorConfig.current===signature)return;
    priorConfig.current=signature;for(const key of alertStates.current.keys())if(key.startsWith(`${start}:`))alertStates.current.delete(key);
  },[trackingDrop,dropAlert,recoveryAlert,start,alertStates]);

  useEffect(()=>{
    if(!visible||now<start||now>end)return;
    for(const row of allRows){if(!row.reading)continue;
      const key=`${start}:${row.symbol}`,previous=alertStates.current.get(key),result=advancePremarketAlerts(previous,row.reading,config);
      alertStates.current.set(key,result.state);
      for(const kind of result.alerts){const value=kind==='caída'?row.reading.dropFromEventPeakPct??0:kind==='recuperación'?row.reading.recoveryPct??0:row.reading.dynamicLowPrice??0;
        const text=kind==='caída'?`${row.symbol} - caída relevante ${pct(value)} - VIGILAR`:kind==='recuperación'?`${row.symbol} - recuperación ${pct(value)} desde mínimo - REVISAR ENTRADA`:`${row.symbol} - nuevo mínimo - recuperación reiniciada`;
        const marketRow=rows[row.symbol];
        onAlert({symbol:row.symbol,source:'Premarket',type:kind,value,text,price:marketRow?.price,quoteAt:marketRow?.quoteAt??marketRow?.updatedAt,observedAt:now,episode:`Premarket:${kind}`});
      }
    }
  },[allRows,start,end,now,dropAlert,recoveryAlert,alertStates,onAlert,visible,rows]);

  const saveCrypto=(symbols:string[])=>{setCryptoSymbols(symbols);save('premarket_crypto_symbols',symbols);};
  const saveReference=(symbol:string,reference:CryptoReference)=>setReferences(old=>{const next={...old,[symbol]:reference};save('premarket_references',next);return next;});
  const changeSort=(group:Group,key:string)=>setSorts(old=>{const current=old[group],next=current?.key===key?current.direction==='desc'?{key,direction:'asc' as const}:null:{key,direction:'desc' as const};return {...old,[group]:next};});
  const ctx=(symbol:string,kind:'BTC'|'ETH')=>{const ref=references[symbol]??'NONE';return ref===kind||ref==='BTC_ETH'?contexts[kind]?.context:undefined;};
  const columns=(group:Group):Column[]=>[
    {key:'symbol',label:'Símbolo',value:r=>r.symbol,render:r=><a className="font-semibold text-amber-200" target="_blank" rel="noreferrer" href={link(r.symbol)} onClick={event=>event.stopPropagation()}>{r.symbol}</a>},
    starColumn<Row>(r=>r.symbol,pins,togglePin),
    {key:'status',label:'Estado',value:r=>premarketPriority(r.reading,asOf,config),render:r=>{const state=premarketStatus(r.reading,asOf,config),score=premarketPriority(r.reading,asOf,config);return score===undefined?'—':<><strong className="text-amber-300">{score}/100</strong><small className="block text-slate-400">{state.status}</small></>;}},
    {key:'action',label:'Acción',value:r=>premarketPriority(r.reading,asOf,config),render:r=>{const state=premarketStatus(r.reading,asOf,config),score=premarketPriority(r.reading,asOf,config);return score===undefined?'—':<><strong className="text-amber-300">{score}/100</strong><small className="block text-slate-400">{state.action}</small></>;}},
    {key:'lastDrop',label:'Última caída inusual',value:r=>lastDrops.get(r.symbol)?.at,render:r=><LastDropCell drop={lastDrops.get(r.symbol)} now={now}/>},
    {key:'changePct',label:'Ahora %',value:r=>r.session?.changePct,render:r=>pct(r.session?.changePct)},
    accumulatedColumn<Row>(r=>r.symbol,accumulated),
    {key:'highPct',label:'Máx subida %',value:r=>r.session?.highPct,render:r=>pct(r.session?.highPct)},
    {key:'lowPct',label:'Máx caída %',value:r=>r.session?.lowPct,render:r=>pct(r.session?.lowPct)},
    {key:'sessionRecovery',label:'Desde mínimo %',value:r=>r.session?.recoveryPct,render:r=>pct(r.session?.recoveryPct)},
    {key:'belowHigh',label:'Bajo máximo %',value:r=>r.session?.belowHighPct,render:r=>pct(r.session?.belowHighPct)},
    {key:'dropFromEventPeakPct',label:'Caída evento %',value:r=>r.reading?.dropFromEventPeakPct,render:r=>pct(r.reading?.dropFromEventPeakPct)},
    {key:'eventRecovery',label:'Recuperación evento %',value:r=>r.reading?.recoveryPct,render:r=>pct(r.reading?.recoveryPct)},
    {key:'lowTime',label:'Hora mínimo',value:r=>r.session?.lowTime,render:r=>time(r.session?.lowTime)},
    {key:'highTime',label:'Hora máximo',value:r=>r.session?.highTime,render:r=>time(r.session?.highTime)},
    {key:'minutesLow',label:'Minutos desde mínimo',value:r=>r.reading?.minutesSinceDynamicLow,render:r=>numeric(r.reading?.minutesSinceDynamicLow,1)},
    {key:'failedMax',label:'Máx rebote fallido',value:r=>r.reading?.maxFailedRecoveryPct,render:r=>pct(r.reading?.maxFailedRecoveryPct)},
    {key:'newLows',label:'Nuevos mínimos',value:r=>r.reading?.numberOfNewLows,render:r=>r.reading?.eventActive?r.reading.numberOfNewLows:'—'},
    {key:'failedCount',label:'Rebotes fallidos',value:r=>r.reading?.numberOfFailedRecoveries,render:r=>r.reading?.eventActive?r.reading.numberOfFailedRecoveries:'—'},
    {key:'active5',label:'Actividad 5m',value:r=>r.reading?.activeMinutesLast5,render:r=>r.reading?`${r.reading.activeMinutesLast5}/5 · ${r.reading.observedMinutesLast5} obs.`:'—'},
    {key:'active30',label:'Actividad 30m',value:r=>r.reading?.activeMinutesLast30,render:r=>r.reading?`${r.reading.activeMinutesLast30}/30 · ${r.reading.observedMinutesLast30} obs.`:'—'},
    {key:'volumeRatio',label:'Volumen relativo',value:r=>r.reading?.volumeRatio,render:r=>r.reading?.volumeRatio===undefined?'N/A':`${numeric(r.reading.volumeRatio)}×`},
    ...(group==='CRYPTO'?[
      {key:'reference',label:'Referencia crypto',value:(r:Row)=>references[r.symbol]??'NONE',render:(r:Row)=><select className="rounded border border-slate-700 bg-slate-900 p-1" value={references[r.symbol]??'NONE'} onClick={event=>event.stopPropagation()} onChange={event=>saveReference(r.symbol,event.target.value as CryptoReference)}>{(['BTC','ETH','BTC_ETH','NONE'] as const).map(ref=><option key={ref}>{ref}</option>)}</select>},
      {key:'btc',label:'BTC contexto',value:(r:Row)=>ctx(r.symbol,'BTC')?.change30mPct,render:(r:Row)=>contextText(ctx(r.symbol,'BTC'))},
      {key:'eth',label:'ETH contexto',value:(r:Row)=>ctx(r.symbol,'ETH')?.change30mPct,render:(r:Row)=>contextText(ctx(r.symbol,'ETH'))},
    ] as Column[]:[]),
    {key:'potential',label:'Potencial %',value:r=>r.reading?.potentialToEventPeakPct,render:r=>pct(r.reading?.potentialToEventPeakPct)},
    {key:'price',label:'Precio actual',value:r=>r.reading?.currentPrice,render:r=>numeric(r.reading?.currentPrice,8)},
    ...(showBand?[{key:'band',label:'Franja mínimo',value:(r:Row)=>r.reading?.dynamicLowTime,render:(r:Row)=>lowBand(r.reading?.dynamicLowTime)}] as Column[]:[]),
  ];
  const table=(group:Group)=>{
    const cols=columns(group),sort=sorts[group],sortColumn=sort&&cols.find(column=>column.key===sort.key);
    const filtered=allRows.filter(row=>group==='CRYPTO'?cryptoSet.has(row.symbol):!cryptoSet.has(row.symbol)).filter(row=>{
      const reading=row.reading,reference=references[row.symbol]??'NONE';
      return pins.includes(row.symbol)||(dropFilter===0||reading?.dropFromEventPeakPct!==undefined&&-reading.dropFromEventPeakPct>=dropFilter)
        &&(recoveryFilter===0||reading?.recoveryPct!==undefined&&reading.recoveryPct>=recoveryFilter)
        &&(stateFilter==='all'||stateFilter==='active'&&!!reading?.eventActive||stateFilter==='newLow'&&!!reading?.numberOfNewLows||stateFilter==='failed'&&!!reading?.numberOfFailedRecoveries||stateFilter==='recovering'&&premarketStatus(reading,asOf,config).status==='RECUPERANDO'||stateFilter==='inactive'&&!!reading&&reading.observedMinutesLast5===5&&reading.activeMinutesLast5===0)
        &&(group!=='CRYPTO'||referenceFilter==='ALL'||reference===referenceFilter)
        &&meetsMinimumMovement(row.session,minimumMovementPct);
    });
    filtered.sort((a,b)=>{
      if(sortColumn){const compared=compareSortValues(sortColumn.value(a),sortColumn.value(b),sort!.direction);if(compared)return compared;}
      else{const active=Number(!!b.reading?.eventActive)-Number(!!a.reading?.eventActive);if(active)return active;const drop=-(b.reading?.dropFromEventPeakPct??0)+(a.reading?.dropFromEventPeakPct??0);if(drop)return drop;const recovery=(b.reading?.recoveryPct??0)-(a.reading?.recoveryPct??0);if(recovery)return recovery;}
      return a.symbol.localeCompare(b.symbol);
    });
    return <section className="space-y-2" aria-label={group==='CRYPTO'?'CRYPTO BSTOCKS':'BSTOCKS'}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-amber-200">{group==='CRYPTO'?'CRYPTO BSTOCKS':'BSTOCKS'} · {filtered.length}</h3><button className={button} onClick={()=>downloadVisibleTable(tableRefs.current[group],group==='CRYPTO'?'Tabla CRYPTO BSTOCKS':'Tabla BSTOCKS premarket',group==='CRYPTO'?'tabla_premarket_crypto_bstocks':'tabla_premarket_bstocks')}>Descargar .md tabla</button></div><div className="overflow-x-auto"><table ref={element=>{tableRefs.current[group]=element;}} className="w-full text-left text-xs border-collapse" aria-label={group==='CRYPTO'?'Tabla CRYPTO BSTOCKS':'Tabla BSTOCKS premarket'}><thead className="bg-slate-900"><tr>{cols.map(column=><th key={column.key} className="p-2 whitespace-nowrap" aria-sort={sort?.key===column.key?sort.direction==='asc'?'ascending':'descending':'none'}><button onClick={()=>changeSort(group,column.key)} className="hover:text-amber-200">{column.label} {sort?.key===column.key?sort.direction==='asc'?'↑ ASC':'↓ DESC':''}</button></th>)}</tr></thead><tbody>{filtered.map(row=><tr key={row.symbol} className={`cursor-pointer border-b border-slate-800 hover:bg-slate-800 ${recentAlerts.some(alert=>alert.source==='Premarket'&&alert.symbol===row.symbol&&now-alert.at<20_000)?'bg-amber-900/30':''}`} onClick={()=>setSelected(row.symbol)} title={row.error}>{cols.map(column=><td key={column.key} className="p-2 whitespace-nowrap">{column.render(row)}</td>)}</tr>)}</tbody></table>{!filtered.length&&<p className="p-4 text-sm text-slate-400">No hay activos que cumplan los filtros.</p>}</div></section>;
  };
  const selectedRow=selected?bySymbol.get(selected):undefined,selectedIsCrypto=selected?cryptoSet.has(selected):false;
  const summary=selectedRow?.session?`Cayó ${numeric(-selectedRow.session.lowPct)}% | recupera ${numeric(selectedRow.session.recoveryPct)}% | mínimo ${time(selectedRow.session.lowTime)} | ${selectedRow.reading?.numberOfNewLows??0} nuevos mínimos${selectedIsCrypto&&contexts.BTC?.context?` | BTC recupera ${pct(contexts.BTC.context.recoveryPct)}`:''}`:undefined;
  const cryptoRows=allRows.filter(row=>cryptoSet.has(row.symbol)),activeAlerts=new Set(recentAlerts.filter(alert=>alert.source==='Premarket'&&now-alert.at<20_000).map(alert=>alert.symbol));
  return <div className={`space-y-4 ${visible?'':'hidden'}`}>
    <p className="text-xs text-slate-400">21:00 del día anterior–10:29 · America/Santiago · datos descriptivos; REVISAR ENTRADA indica un umbral configurado, no una orden.</p>
    <div className="flex flex-wrap gap-3 items-center text-xs"><span>Hora Chile {time(now)}</span><label>Seguimiento desde <input aria-label="tracking_drop_pct" className="ml-1 w-16 rounded bg-slate-900 p-1" type="number" min="0" max="100" step="0.05" value={trackingDrop} onChange={e=>{const value=+e.target.value;if(Number.isFinite(value)&&value>=0&&value<=100){setTrackingDrop(value);save('premarket_tracking_drop',value);}}}/>%</label><label>Alerta caída <input aria-label="premarket_drop_alert_pct" className="ml-1 w-16 rounded bg-slate-900 p-1" type="number" min="0.01" max="100" step="0.05" value={dropAlert} onChange={e=>{const value=+e.target.value;if(Number.isFinite(value)&&value>0&&value<=100){setDropAlert(value);save('premarket_drop_alert',value);}}}/>%</label><label>Alerta recuperación <input aria-label="premarket_recovery_alert_pct" className="ml-1 w-16 rounded bg-slate-900 p-1" type="number" min="0.01" max="100" step="0.05" value={recoveryAlert} onChange={e=>{const value=+e.target.value;if(Number.isFinite(value)&&value>0&&value<=100){setRecoveryAlert(value);save('premarket_recovery_alert',value);}}}/>%</label><button className={button} disabled={!selectedRow?.reading} onClick={()=>{if(selectedRow?.reading){const key=`${start}:${selectedRow.symbol}`,result=advancePremarketAlerts(alertStates.current.get(key),selectedRow.reading,config,true);alertStates.current.set(key,result.state);}}}>Rearmar alerta{selected?` ${selected}`:''}</button></div>
    <div className="flex flex-wrap gap-2 text-xs"><label>Caída <select className="ml-1 rounded bg-slate-900 p-1" value={dropFilter} onChange={e=>setDropFilter(+e.target.value)}>{[0,.5,1,1.5,2,3].map(n=><option key={n} value={n}>{n===0?'TODOS':`≥${n.toFixed(1)}%`}</option>)}</select></label><label>Recuperación <select className="ml-1 rounded bg-slate-900 p-1" value={recoveryFilter} onChange={e=>setRecoveryFilter(+e.target.value)}>{[0,.3,.5,.8,1,1.5].map(n=><option key={n} value={n}>{n===0?'Cualquiera':`≥${n.toFixed(1)}%`}</option>)}</select></label><label>Estado <select className="ml-1 rounded bg-slate-900 p-1" value={stateFilter} onChange={e=>setStateFilter(e.target.value as typeof stateFilter)}><option value="all">Todos</option><option value="active">Evento activo</option><option value="newLow">Nuevo mínimo</option><option value="failed">Rebote fallido</option><option value="recovering">Recuperando</option><option value="inactive">Sin actividad reciente</option></select></label><label>Referencia <select className="ml-1 rounded bg-slate-900 p-1" value={referenceFilter} onChange={e=>setReferenceFilter(e.target.value as typeof referenceFilter)}><option value="ALL">Todas</option><option value="BTC">BTC</option><option value="ETH">ETH</option><option value="BTC_ETH">BTC + ETH</option><option value="NONE">Sin referencia</option></select></label><label><input type="checkbox" checked={showBand} onChange={e=>setShowBand(e.target.checked)}/> Franja mínimo</label></div>
    <div className="grid gap-2 sm:grid-cols-2">{(['BTC','ETH'] as const).map(kind=>{const item=contexts[kind],c=item?.context,s=item?.session;return <div key={kind} className="rounded-xl border border-slate-700 bg-slate-900/70 p-3 text-xs"><strong className="text-amber-200">{kind} · referencia</strong><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1"><span>Precio {numeric(c?.currentPrice,8)}</span><span>Ahora {pct(s?.changePct)}</span><span>Máx caída {pct(s?.lowPct)}</span><span>Desde mínimo {pct(s?.recoveryPct)}</span><span>5m {pct(c?.change5mPct)}</span><span>15m {pct(c?.change15mPct)}</span><span>30m {pct(c?.change30mPct)}</span><span>60m {pct(c?.change60mPct)}</span></div></div>;})}</div>
    <p className="text-xs text-slate-300">Crypto-bStocks: {cryptoRows.filter(row=>(row.session?.changePct??0)<0).length} en caída · {cryptoRows.filter(row=>(row.reading?.recoveryPct??0)>0).length} recuperando · {cryptoRows.filter(row=>premarketStatus(row.reading,asOf,config).status==='NUEVO MINIMO').length} con nuevo mínimo · {cryptoRows.filter(row=>activeAlerts.has(row.symbol)).length} con alerta activa</p>
    {table('CRYPTO')}
    {table('BSTOCKS')}
    {selected&&<div className="rounded-xl border border-amber-500/40 bg-slate-900 p-4 text-xs space-y-3"><div className="flex justify-between gap-2"><strong>{selected} · detalle premarket</strong><button className={button} onClick={()=>setSelected(null)}>Cerrar</button></div><p>{summary??'Datos todavía no disponibles.'}</p><div className="flex flex-wrap gap-2"><button className={button} onClick={()=>saveCrypto(selectedIsCrypto?cryptoSymbols.filter(symbol=>symbol!==selected):[...new Set([...cryptoSymbols,selected])])}>{selectedIsCrypto?'Mover a BSTOCKS':'Mover a CRYPTO'}</button>{selectedIsCrypto&&<label>Referencia <select className="ml-1 rounded bg-slate-950 p-1" value={references[selected]??'NONE'} onChange={e=>saveReference(selected,e.target.value as CryptoReference)}>{(['BTC','ETH','BTC_ETH','NONE'] as const).map(ref=><option key={ref}>{ref}</option>)}</select></label>}</div>{selectedRow?.session&&<div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-4"><span>Temporalidad: 21:00 del día anterior–10:29</span><span>Precio inicio: {numeric(selectedRow.session.startPrice,8)}</span><span>Precio actual: {numeric(selectedRow.session.currentPrice,8)}</span><span>Máximo: {numeric(selectedRow.session.highPrice,8)} · {time(selectedRow.session.highTime)}</span><span>Mínimo: {numeric(selectedRow.session.lowPrice,8)} · {time(selectedRow.session.lowTime)}</span><span>Ahora: {pct(selectedRow.session.changePct)}</span><span>Máx subida: {pct(selectedRow.session.highPct)}</span><span>Máx caída: {pct(selectedRow.session.lowPct)}</span><span>Desde mínimo: {pct(selectedRow.session.recoveryPct)}</span><span>Bajo máximo: {pct(selectedRow.session.belowHighPct)}</span></div>}{selectedRow?.reading&&<div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-4">{Object.entries({rolling_high_60m:selectedRow.reading.rollingHigh60,event_peak_price:selectedRow.reading.eventPeakPrice,dynamic_low_price:selectedRow.reading.dynamicLowPrice,drop_from_event_peak_pct:selectedRow.reading.dropFromEventPeakPct,recovery_pct:selectedRow.reading.recoveryPct,max_recovery_pct:selectedRow.reading.maxRecoveryPctSinceDynamicLow,last_failed_recovery_pct:selectedRow.reading.lastFailedRecoveryPct,max_failed_recovery_pct:selectedRow.reading.maxFailedRecoveryPct,number_of_new_lows:selectedRow.reading.numberOfNewLows,number_of_failed_recoveries:selectedRow.reading.numberOfFailedRecoveries,volume_ratio:selectedRow.reading.volumeRatio}).map(([key,value])=><span key={key}>{key}: {numeric(value)}</span>)}</div>}{selectedIsCrypto&&<div className="flex flex-wrap gap-4">{(['BTC','ETH'] as const).map(kind=><span key={kind}>{kind}: precio {numeric(contexts[kind]?.context?.currentPrice,8)} · caída {pct(contexts[kind]?.context?.dropFromPeakPct)} · recuperación {pct(contexts[kind]?.context?.recoveryPct)} · 15m {pct(contexts[kind]?.context?.change15mPct)} · 30m {pct(contexts[kind]?.context?.change30mPct)} · 60m {pct(contexts[kind]?.context?.change60mPct)}</span>)}</div>}</div>}
  </div>;
}
