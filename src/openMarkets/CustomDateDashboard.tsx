import { useEffect,useMemo,useRef,useState } from 'react';
import type { Candle } from '../utils/analysis';
import { initialCatalog } from '../bstocks/catalog';
import { historicalCandles } from '../historical/binance';
import { chileDate,chileTime,displayDate } from '../historical/time';
import { marketClient } from '../services/market';
import { parseObjectArray } from '../services/marketQuote';
import type { LastDrop } from '../utils/lastUnusualDrop';
import { latestMinuteDrop } from './lastMinuteDrop';
import { SortableMarketTable,type MarketColumn } from './SortableMarketTable';
import { starColumn } from './starColumn';
import { compareSortValues } from './sessionMetrics';
import { CustomDateDetailModal } from './CustomDateDetailModal';
import { evaluateNextWindow,usRegularWindow,type NextWindowReading } from './customForecast';
import { averageCustomDays,averageExtremeMinute,filterCustomDays,customWindows,customQuerySummary,shouldShowCustomRow,summarizeCustomDay,type CustomDateConfig,type CustomDay,type CustomPreset,type CustomWindow } from './customDate';
import { DEFAULT_SECONDS_CHUNK_MS, MAX_SECONDS_CANDLES, fetchSecondBars } from './customDateFetch';
import { meetsMinimumMovement } from './minimumMovement';
import { accumulatedColumn,type AccumulatedSnapshot } from './accumulatedDays';

type Quote={price:number;change24h:number};
type CustomRow={symbol:string;days:CustomDay[];regularDays:CustomDay[];lastDrops:Record<string,LastDrop|undefined>;quote?:Quote};
const catalog=initialCatalog(),symbols=catalog.assets.map(asset=>asset.symbol),names=new Map(catalog.assets.map(asset=>[asset.symbol,asset.underlying]));
const presetButtons:[CustomPreset,string][]=[['today','Hoy'],['last','Último día hábil'],['3','3 días hábiles'],['5','5 días hábiles'],['10','10 días hábiles'],['15','15 días hábiles'],['single','Fecha específica'],['range','Rango de fechas']];
const button='rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs hover:border-amber-400';
const pct=(n?:number)=>n===undefined||!Number.isFinite(n)?'—':`${n>=0?'+':''}${n.toFixed(2)}%`;
const price=(n?:number)=>n===undefined?'—':n.toLocaleString('en-US',{maximumFractionDigits:8});
const stamp=(n?:number)=>n===undefined?'—':new Date(n).toLocaleString('es-CL',{timeZone:'America/Santiago',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const clock=(n?:number,date?:string,seconds=false)=>{if(n===undefined)return '—';const days=date?Math.round((Date.parse(`${chileDate(n)}T00:00:00Z`)-Date.parse(`${date}T00:00:00Z`))/86400000):0;return `${chileTime(n,seconds)}${days>0?` (+${days} ${days===1?'día':'días'})`:''}`;};
const averageClock=(minute?:number)=>minute===undefined?'—':`${String(Math.floor(minute/60)%24).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}${minute>=1440?' (+1 día)':''}`;
const windowLabel=(window:CustomWindow)=>{const seconds=window.resolution==='1s',end=seconds?window.end+1:window.end;return `${displayDate(window.date)} ${chileTime(window.start,seconds)}–${chileDate(end)===window.date?'':`${displayDate(chileDate(end))} `}${chileTime(end,seconds)}${seconds?` (${window.durationSeconds} s)`:''}`;};
const progressLabel=(days:CustomDay[],total:number)=>days.filter(day=>day.changePct!==undefined).length+'/'+total;
const readingCell=(reading:NextWindowReading,kind:'horario'|'sesión')=>{
  if(reading.status!=='READY'||!reading.scores)return <span className="text-slate-500">{reading.status==='IN_PROGRESS'?`${kind==='horario'?'Horario':'Sesión'} en curso`:reading.status==='INCOMPLETE'?'Datos incompletos':'Muestra insuficiente'}<small className="block">{reading.sample} transiciones · {reading.similar} similares · {reading.evidence.toLowerCase()}</small></span>;
  const bias=reading.bias==='UP'?'Sesgo al alza':reading.bias==='DOWN'?'Sesgo a la baja':reading.bias==='FLAT'?'Sesgo lateral':'Sin dirección clara';
  const evidence=reading.evidence==='ESCASA'?'muestra escasa':reading.evidence==='LIMITADA'?'muestra limitada':'muestra moderada';
  return <div title={`Score histórico suavizado, no probabilidad predictiva. ${reading.sample} transiciones, ${reading.similar} después de días similares. Lateral = cambio entre ±${reading.flatBandPct?.toFixed(2)}%.`} className="min-w-36"><strong className="text-amber-200">{bias}</strong><small className="block text-emerald-300">Score alza {reading.scores.UP}/100</small><small className="block text-rose-300">Score baja {reading.scores.DOWN}/100</small><small className="block text-slate-300">Score lateral {reading.scores.FLAT}/100</small><small className="block text-slate-500">{reading.sample} casos · {reading.similar} similares · {evidence}</small><small className="block text-slate-500">Próx. {reading.targetDate?displayDate(reading.targetDate):'—'}</small></div>;
};
const initialConfig=():CustomDateConfig=>({preset:'today',date:chileDate(Date.now()),fromDate:chileDate(Date.now()),toDate:chileDate(Date.now()),weekdaysOnly:true,startTime:'10:30',endTime:'13:30',live:false,secondsMode:false,durationSeconds:60});

export function CustomDateDashboard({pins,togglePin,minimumMovementPct,accumulated}:{pins:string[];togglePin:(symbol:string)=>void;minimumMovementPct:number;accumulated:AccumulatedSnapshot}){
  const [draft,setDraft]=useState<CustomDateConfig>(initialConfig),[applied,setApplied]=useState<CustomDateConfig>(initialConfig),[snapshotAt,setSnapshotAt]=useState(Date.now()),[formError,setFormError]=useState('');
  const [rows,setRows]=useState<CustomRow[]>([]),[progress,setProgress]=useState({done:0,total:0}),[loadError,setLoadError]=useState('');
  const [selected,setSelected]=useState<{symbol:string;day:CustomDay;window:CustomWindow}|null>(null);
  const [secondsProgress,setSecondsProgress]=useState({done:0,total:0});
  const [maximumDropInput,setMaximumDropInput]=useState('0');
  const [minimumRecoveryInput,setMinimumRecoveryInput]=useState('0');
  const maximumDropPct=Number(maximumDropInput),minimumRecoveryPct=Number(minimumRecoveryInput);
  const filteredRows=useMemo(()=>rows.map(row=>{
    const days=filterCustomDays(row.days,maximumDropPct,minimumRecoveryPct);
    const excluded=new Set(days.filter(day=>day.quality==='FILTRADO').map(day=>day.date));
    return {...row,days,regularDays:row.regularDays.filter(day=>!excluded.has(day.date))};
  }).filter(row=>{
    if(!shouldShowCustomRow(row.days,maximumDropPct,minimumRecoveryPct))return false;
    return pins.includes(row.symbol)||minimumMovementPct<=0||row.days.some(day=>day.changePct!==undefined&&meetsMinimumMovement(day,minimumMovementPct));
  }),[rows,maximumDropPct,minimumRecoveryPct,pins,minimumMovementPct]);
  const candleCache=useRef(new Map<string,Candle[]>());
  const windows=useMemo(()=>customWindows(applied,snapshotAt),[applied,snapshotAt]);
  const querySummary=useMemo(()=>customQuerySummary(windows),[windows]);
  const dirty=useMemo(()=>(Object.keys(draft) as (keyof CustomDateConfig)[]).some(key=>draft[key]!==applied[key]),[draft,applied]);
  const apply=()=>{const at=Date.now();try{customWindows(draft,at);setFormError('');setSelected(null);candleCache.current.clear();setRows([]);setApplied({...draft});setSnapshotAt(at);}catch(error){setFormError(error instanceof Error?error.message:'Selección inválida');}};
  useEffect(()=>{if(!applied.live)return;const timer=setInterval(()=>{const now=Date.now();if(Math.floor(now/60000)!==Math.floor(snapshotAt/60000)){
    if(chileDate(now)!==chileDate(snapshotAt)){candleCache.current.clear();setRows([]);}
    setSnapshotAt(now);
  }},5000);return()=>clearInterval(timer);},[applied.live,snapshotAt]);
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;
    if(!applied.live)setRows([]);
    setProgress({done:0,total:0});setLoadError('');
    const secondsChunkSize=DEFAULT_SECONDS_CHUNK_MS/1000;
    const secondsTotal=windows.reduce((sum,window)=>window.resolution==='1s'?sum+Math.max(1,Math.ceil((window.durationSeconds??0)/secondsChunkSize)):sum,0);
    setSecondsProgress({done:0,total:0});
    void (async()=>{
      try{
        const allowed=await marketClient.symbols(signal);
        let quotes=new Map<string,Quote>();
        try{
          const raw=parseObjectArray(await marketClient.cached('/ticker/24hr',10000,signal));
          if(raw)quotes=new Map(raw.flatMap(item=>{const symbol=typeof item.symbol==='string'?item.symbol:'',last=Number(item.lastPrice);return symbol&&Number.isFinite(last)&&last>0?[[symbol,{price:last,change24h:Number(item.priceChangePercent)}] as const]:[];}));
        }catch{ /* Historical data remain available if the spot quote endpoint fails. */ }
        const selected=symbols.filter(symbol=>allowed.has(symbol));
        const jobs=selected.flatMap(symbol=>windows.map(window=>({symbol,window})));
        if(signal.aborted)return;
        setProgress({done:0,total:jobs.length});
        setSecondsProgress({done:0,total:secondsTotal*selected.length});
        let secondsCandlesFetched=0;
        const collected=new Map<string,CustomDay[]>(),collectedRegular=new Map<string,CustomDay[]>(),collectedDrops=new Map<string,Record<string,LastDrop|undefined>>(),result=new Map<string,CustomRow>();
        let cursor=0,done=0;
        const flush=()=>{if(!signal.aborted)setRows(old=>applied.live?[...new Map([...old,...result.values()].map(row=>[row.symbol,row])).values()]:[...result.values()]);};
        await Promise.all(Array.from({length:4},async()=>{
          while(cursor<jobs.length&&!signal.aborted){
            const {symbol,window}=jobs[cursor++];
            const regular=applied.live?undefined:usRegularWindow(window.date),queryStart=regular?Math.min(window.start,regular.start):window.start;
            const queryEnd=regular?Math.max(window.end,regular.end):window.end;
            const effectiveEnd=Math.min(queryEnd,Math.floor(snapshotAt/60000)*60000-1);
            let day:CustomDay,regularDay:CustomDay,lastDrop:LastDrop|undefined;
            try{
              if(window.resolution==='1s'){
                const lastSecond=Math.min(window.end,Math.floor(snapshotAt/1000)*1000-1);
                const bars=lastSecond>=window.start?await fetchSecondBars(symbol,window.start,lastSecond,signal,{onProgress:()=>{if(!signal.aborted)setSecondsProgress(old=>({...old,done:old.done+1}));}}):[];
                if(signal.aborted)return;
                secondsCandlesFetched+=bars.length;
                if(secondsCandlesFetched>MAX_SECONDS_CANDLES)throw new RangeError(`La descarga de segundos supera el tope de memoria de ${MAX_SECONDS_CANDLES.toLocaleString('es-CL')} velas.`);
                day=summarizeCustomDay(window,bars,snapshotAt);
                if(regular&&windows.length>1){
                  const regularEnd=Math.min(regular.end,Math.floor(snapshotAt/60000)*60000-1);
                  const regularBars=regularEnd>=regular.start?await historicalCandles(symbol,'1m',regular.start,regularEnd,signal):[];
                  regularDay=summarizeCustomDay(regular,regularBars,snapshotAt);
                }else regularDay={...(regular??window),quality:'SIN_DATOS'};
              }
              else if(effectiveEnd<queryStart){day=summarizeCustomDay(window,[],snapshotAt);regularDay=regular?summarizeCustomDay(regular,[],snapshotAt):{...window,quality:'SIN_DATOS'};}
              else{
                const cacheKey=`${symbol}:${window.date}:${queryStart}`;
                const previous=applied.live?candleCache.current.get(cacheKey)??[]:[];
                const from=previous.length?previous.at(-1)!.time+60000:queryStart;
                const incoming=from<=effectiveEnd?await historicalCandles(symbol,'1m',from,effectiveEnd,signal,undefined,applied.live?0:queryEnd<snapshotAt-60000?300000:0):[];
                const bars=[...previous,...incoming];
                day=summarizeCustomDay(window,bars,snapshotAt);
                regularDay=regular?summarizeCustomDay(regular,bars,snapshotAt):{...window,quality:'SIN_DATOS'};
                if(day.changePct!==undefined)lastDrop=latestMinuteDrop(bars.filter(bar=>bar.time>=window.start&&bar.time<=window.end),snapshotAt);
                if(applied.live){if(day.quality==='GAP_API'||regularDay.quality==='GAP_API')candleCache.current.delete(cacheKey);else candleCache.current.set(cacheKey,bars);}
              }
            }catch(error){if(signal.aborted)return;if(error instanceof Error&&error.message.includes('tope de memoria')){setLoadError(error.message);controller.abort();return;}day={...window,quality:'ERROR'};regularDay={...(regular??window),quality:'ERROR'};}
            if(signal.aborted)return;
            const days=[...(collected.get(symbol)??[]),day].sort((a,b)=>a.start-b.start);
            const regularDays=[...(collectedRegular.get(symbol)??[]),regularDay].sort((a,b)=>a.date.localeCompare(b.date));
            const lastDrops={...(collectedDrops.get(symbol)??{}),[window.date]:lastDrop};
            collected.set(symbol,days);collectedRegular.set(symbol,regularDays);collectedDrops.set(symbol,lastDrops);result.set(symbol,{symbol,days,regularDays,lastDrops,quote:quotes.get(symbol)});
            done++;if(done%8===0||done===jobs.length){flush();setProgress({done,total:jobs.length});}
          }
        }));
      }catch(error){if(!signal.aborted)setLoadError(error instanceof Error?error.message:'No se pudieron consultar los datos de Binance');}
    })();
    return()=>controller.abort();
  },[windows,snapshotAt,applied.live]);
  const dayFor=(row:CustomRow,date:string)=>row.days.find(day=>day.date===date);
  const singleDay=(row:CustomRow)=>windows.length===1?dayFor(row,windows[0].date):undefined;
  const potential=(row:CustomRow)=>{const day=singleDay(row);return day?.highPrice&&day.endPrice&&day.highPrice>day.endPrice?(day.highPrice/day.endPrice-1)*100:day?.changePct!==undefined?0:undefined;};
  const extremes=(row:CustomRow)=>{const valid=row.days.filter(day=>day.changePct!==undefined);return {high:valid.reduce<CustomDay|undefined>((best,day)=>!best||day.highPrice!>best.highPrice!?day:best,undefined),low:valid.reduce<CustomDay|undefined>((best,day)=>!best||day.lowPrice!<best.lowPrice!?day:best,undefined)};};
  const columns:MarketColumn<CustomRow>[]=[
    {key:'symbol',label:'Símbolo',value:r=>r.symbol,render:r=><a target="_blank" rel="noreferrer" href={`https://www.binance.com/en/trade/${r.symbol.slice(0,-4)}_USDT?type=spot`} className="font-semibold text-amber-200">{r.symbol}<small className="block font-normal text-slate-400">{names.get(r.symbol)}</small></a>},
    starColumn<CustomRow>(r=>r.symbol,pins,togglePin),
    accumulatedColumn<CustomRow>(r=>r.symbol,accumulated),
    ...(windows.length===1?[
      {key:'nowPct',label:'Ahora %',value:(r:CustomRow)=>singleDay(r)?.changePct,render:(r:CustomRow)=>pct(singleDay(r)?.changePct)},
      {key:'highPct',label:'Máx subida %',value:(r:CustomRow)=>singleDay(r)?.highPct,render:(r:CustomRow)=>pct(singleDay(r)?.highPct)},
      {key:'lowPct',label:'Máx caída %',value:(r:CustomRow)=>singleDay(r)?.lowPct,render:(r:CustomRow)=>pct(singleDay(r)?.lowPct)},
      {key:'fromLow',label:'Desde mínimo %',value:(r:CustomRow)=>singleDay(r)?.recoveryPct,render:(r:CustomRow)=>pct(singleDay(r)?.recoveryPct)},
      {key:'lastDrop',label:'Última caída inusual',value:(r:CustomRow)=>r.lastDrops[windows[0].date]?.at,render:(r:CustomRow)=>{const drop=r.lastDrops[windows[0].date];return drop?<span className="text-rose-300">{pct(drop.change)} · {drop.period}<small className="block text-slate-400">{clock(drop.at,windows[0].date)} · hasta mínimo</small>{applied.live&&snapshotAt-drop.at<120000&&<small className="block font-bold text-rose-200">Nueva · en vivo</small>}</span>:'—';}},
      {key:'potential',label:'Potencial',value:(r:CustomRow)=>potential(r),render:(r:CustomRow)=><span title="Distancia desde el precio final observado hasta el máximo alcanzado en este horario; no es una predicción.">{pct(potential(r))}</span>},
    ] as MarketColumn<CustomRow>[]:[
    {key:'mean',label:windows.length>1?'Promedio del horario':'Cambio del horario',value:r=>averageCustomDays(r.days).changePct,render:r=>{const mean=averageCustomDays(r.days).changePct;return <><strong className={mean===undefined?'text-slate-400':mean>=0?'text-emerald-300':'text-rose-300'}>{pct(mean)}</strong><small className="block text-slate-400">{progressLabel(r.days,windows.length)} días válidos</small>{windows.length>1&&<><small className="block text-rose-200">Hora prom. mínimo: {averageClock(averageExtremeMinute(r.days,'lowTime'))}</small><small className="block text-emerald-200">Hora prom. máximo: {averageClock(averageExtremeMinute(r.days,'highTime'))}</small></>}</>;}},
    {key:'meanLowTime',label:'Hora prom. mínimo',value:r=>averageExtremeMinute(r.days,'lowTime'),render:r=><strong className="text-rose-200">{averageClock(averageExtremeMinute(r.days,'lowTime'))}</strong>},
    {key:'meanHighTime',label:'Hora prom. máximo',value:r=>averageExtremeMinute(r.days,'highTime'),render:r=><strong className="text-emerald-200">{averageClock(averageExtremeMinute(r.days,'highTime'))}</strong>},
    ] as MarketColumn<CustomRow>[]),
    ...[...windows].reverse().map((window):MarketColumn<CustomRow>=>({key:`day:${window.date}`,label:windowLabel(window),value:r=>dayFor(r,window.date)?.changePct,render:r=>{const day=dayFor(r,window.date);return day?.quality==='FILTRADO'?<span className="text-slate-500" title="No cumple los filtros de caída máxima y desde mínimo para esta fecha">NA</span>:<button disabled={!day} onClick={()=>day&&setSelected({symbol:r.symbol,day,window})} className="min-w-52 rounded p-1 text-left hover:bg-slate-700 disabled:cursor-default disabled:hover:bg-transparent" aria-label={`Ver detalle ${r.symbol} ${displayDate(window.date)}`}>
      {day?.changePct===undefined?<span className="text-slate-500">{day?.quality??'Cargando'}</span>:<><strong className={day.changePct>=0?'text-emerald-300':'text-rose-300'}>{pct(day.changePct)}</strong><small className="block text-slate-400">{price(day.startPrice)} → {price(day.endPrice)}</small><small className="block text-rose-300">Caída máxima {pct(day.lowPct)}</small><small className="block font-semibold text-rose-200">Hora mínimo: {clock(day.lowTime,window.date,window.resolution==='1s')}</small><small className="block text-emerald-300">Subida máxima {pct(day.highPct)}</small><small className="block font-semibold text-emerald-200">Hora máximo: {clock(day.highTime,window.date,window.resolution==='1s')}</small><small className="block text-slate-400">{day.extremeOrder==='MIN_THEN_MAX'?'Mín → Máx':day.extremeOrder==='MAX_THEN_MIN'?'Máx → Mín':'Orden no verificable'}</small><small className="block text-sky-300">Desde mín {pct(day.recoveryPct)}</small><small className="block text-amber-300">Ver velas {window.resolution==='1s'?'1s':'1m'} ↗</small>{day.quality==='EN_CURSO'&&<small className="block text-slate-500">En curso</small>}</>}
    </button>;}})),
    ...(windows.length>1?[{key:'positive',label:'Días al alza',value:(r:CustomRow)=>{const a=averageCustomDays(r.days);return a.valid?a.up/a.valid:undefined;},render:(r:CustomRow)=>{const a=averageCustomDays(r.days);return a.valid?`${a.up}/${a.valid}`:'—';}}] as MarketColumn<CustomRow>[]:[]),
    {key:'price',label:'Precio Spot ahora',value:r=>r.quote?.price,render:r=>price(r.quote?.price)},
    {key:'change24h',label:'Spot 24h %',value:r=>r.quote?.change24h,render:r=>pct(r.quote?.change24h)},
    ...(windows.length>1?[
      {key:'meanHigh',label:'Prom. máx subida %',value:(r:CustomRow)=>averageCustomDays(r.days).highPct,render:(r:CustomRow)=>pct(averageCustomDays(r.days).highPct)},
      {key:'meanLow',label:'Prom. máx caída %',value:(r:CustomRow)=>averageCustomDays(r.days).lowPct,render:(r:CustomRow)=>pct(averageCustomDays(r.days).lowPct)},
    ] as MarketColumn<CustomRow>[]:[]),
    {key:'high',label:'Máximo del período',value:r=>extremes(r).high?.highPrice,render:r=>{const day=extremes(r).high;return <>{price(day?.highPrice)}<small className="block text-slate-500">{stamp(day?.highTime)}</small></>;}},
    {key:'low',label:'Mínimo del período',value:r=>extremes(r).low?.lowPrice,render:r=>{const day=extremes(r).low;return <>{price(day?.lowPrice)}<small className="block text-slate-500">{stamp(day?.lowTime)}</small></>;}},
    {key:'data',label:'Datos',value:r=>averageCustomDays(r.days).valid,render:r=>{const a=averageCustomDays(r.days),pending=r.days.some(day=>day.quality==='EN_CURSO');return <>{a.valid}/{windows.length}<small className="block text-slate-500">{r.days.length<windows.length?'Cargando':r.days.some(day=>!['OK','EN_CURSO','FILTRADO'].includes(day.quality))?'Hay días sin datos':r.days.some(day=>day.quality==='FILTRADO')?'Hay días fuera del filtro':pending?'Hoy en curso':'Días completos'}</small></>;}},
    {key:'nextWindow',label:'Próx. mismo horario · score',value:r=>{if(r.days.length<windows.length)return;const result=evaluateNextWindow(r.days);return result.scores?result.scores.UP-result.scores.DOWN:undefined;},render:r=>r.days.length<windows.length?<span className="text-slate-500">Cargando historial</span>:readingCell(evaluateNextWindow(r.days),'horario')},
    {key:'nextRegular',label:'Próx. sesión NY · score',value:r=>{if(r.days.length<windows.length)return;const result=evaluateNextWindow(r.days,r.regularDays);return result.scores?result.scores.UP-result.scores.DOWN:undefined;},render:r=>r.days.length<windows.length?<span className="text-slate-500">Cargando historial</span>:readingCell(evaluateNextWindow(r.days,r.regularDays),'sesión')},
  ];
  return <div className="space-y-4">
    <div className="rounded-xl border border-amber-500/30 bg-slate-900 p-4 space-y-3">
      <h3 className="font-semibold text-amber-300">Custom-date · días y horario de Chile</h3>
      <div className="flex flex-wrap gap-2">{presetButtons.map(([preset,label])=><button key={preset} className={`${button} ${draft.preset===preset?'border-amber-400 text-amber-200':''}`} aria-pressed={draft.preset===preset} onClick={()=>setDraft(old=>({...old,preset}))}>{label}</button>)}</div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {draft.preset==='single'&&<label>Fecha <input aria-label="Fecha específica" type="date" value={draft.date} max={chileDate(Date.now())} className="ml-1 rounded bg-slate-800 p-2" onChange={e=>setDraft(old=>({...old,date:e.target.value}))}/></label>}
        {draft.preset==='range'&&<><label>Desde <input aria-label="Fecha inicial" type="date" value={draft.fromDate} max={chileDate(Date.now())} className="ml-1 rounded bg-slate-800 p-2" onChange={e=>setDraft(old=>({...old,fromDate:e.target.value}))}/></label><label>Hasta <input aria-label="Fecha final" type="date" value={draft.toDate} max={chileDate(Date.now())} className="ml-1 rounded bg-slate-800 p-2" onChange={e=>setDraft(old=>({...old,toDate:e.target.value}))}/></label><label className="flex items-center gap-1"><input type="checkbox" checked={draft.weekdaysOnly} onChange={e=>setDraft(old=>({...old,weekdaysOnly:e.target.checked}))}/>Solo lunes a viernes</label></>}
        <label>Desde <input aria-label="Hora inicial custom-date" type="time" value={draft.startTime} className="ml-1 rounded bg-slate-800 p-2" onChange={e=>setDraft(old=>({...old,startTime:e.target.value}))}/></label>
        <label className="flex items-center gap-1"><input aria-label="Activar segundos" type="checkbox" checked={!!draft.secondsMode} onChange={e=>setDraft(old=>({...old,secondsMode:e.target.checked,live:e.target.checked?false:old.live}))}/>Activar segundos</label>
        {draft.secondsMode?<label>Duración <input aria-label="Duración en segundos custom-date" type="number" min="1" max="600" step="1" value={draft.durationSeconds??60} className="ml-1 w-20 rounded bg-slate-800 p-2" onChange={e=>setDraft(old=>({...old,durationSeconds:e.target.valueAsNumber}))}/> s</label>:<label>Hasta <input aria-label="Hora final custom-date" type="time" value={draft.endTime} disabled={draft.live} className="ml-1 rounded bg-slate-800 p-2 disabled:opacity-50" onChange={e=>setDraft(old=>({...old,endTime:e.target.value}))}/></label>}
        {!draft.secondsMode&&<label className="flex items-center gap-1"><input aria-label="Hasta hora actual en vivo" type="checkbox" checked={!!draft.live} onChange={e=>setDraft(old=>({...old,live:e.target.checked}))}/>Hasta hora actual · en vivo</label>}
        {!draft.secondsMode&&!draft.live&&<button className={button} onClick={()=>setDraft(old=>({...old,endTime:chileTime(Date.now(),false)}))}>Hora actual fija</button>}
        <button className="rounded-lg border border-amber-400 bg-amber-500/10 px-4 py-2 text-xs text-amber-200" onClick={apply}>Aplicar</button>
        <span role="status" data-testid="custom-draft-status" className={dirty?'text-amber-300':'text-emerald-300'}>{dirty?'Cambios sin aplicar':'Cambios aplicados'}</span>
      </div>
      {formError&&<p role="alert" className="text-xs text-rose-300">{formError}</p>}
      <p className="text-xs text-slate-500">Si «Hasta» es anterior a «Desde», la ventana termina al día siguiente; cada fecha seleccionada corresponde al inicio del rango. En vivo usa la primera fecha seleccionada como inicio y una sola ventana continua hasta ahora; no promedia días. Segundos usa velas 1s y una duración de 1 a 600 s; 10:30 + 60 s incluye 10:30:00–10:30:59. Días hábiles = lunes a viernes; los feriados se distinguen por ausencia de velas. Los promedios excluyen días con datos incompletos; las horas promedio usan la hora local de Chile y se redondean al minuto. La última vela abierta no se usa. Los dos scores muestran frecuencias históricas suavizadas del siguiente día hábil, no probabilidades calibradas ni señales de compra. Sesión NY = 09:30 hasta cierre regular de Nueva York, con cambio de hora y cierres anticipados.</p>
    </div>
    <div className="flex flex-wrap gap-2 text-xs text-slate-400"><span>Horario aplicado: {applied.secondsMode?`${applied.startTime} + ${applied.durationSeconds} s · 1s`:applied.live?`${displayDate(windows[0].date)} ${applied.startTime} → ${displayDate(chileDate(snapshotAt))} ${chileTime(snapshotAt,false)} · en vivo`:`${applied.startTime}–${applied.endTime}${applied.endTime<applied.startTime?' (+1 día)':''}`} · America/Santiago</span><span>·</span><span>{windows.length} fecha{windows.length===1?'':'s'}</span><span>·</span><span role="status">Consultas {progress.done}/{progress.total}</span>{applied.live&&<span>· Última vela cerrada: {chileTime(Math.floor(snapshotAt/60000)*60000-60000,false)}</span>}{applied.secondsMode&&<span data-testid="custom-seconds-progress">· Segmentos 1s {secondsProgress.done}/{secondsProgress.total}</span>}</div>
    <p className="text-xs text-slate-300" data-testid="custom-query-info">Consulta aproximada: {querySummary.label}</p>
    {windows.length===1&&<p className="text-xs text-slate-400">«Ahora %» usa el último cierre de {applied.secondsMode?'1 s':'1 min'} consultado para {applied.live?'el período':'esa fecha'}. «Potencial» es la distancia desde ese cierre hasta el máximo observado en el horario; no pronostica una subida. {applied.secondsMode?'La última caída inusual de 1m no se calcula con velas 1s.':'La caída inusual se busca solo dentro del horario seleccionado.'}</p>}
    <label className="flex flex-wrap items-center gap-2 text-xs text-slate-300">Caída máxima ≤ <input aria-label="Caída máxima en Custom-date (%)" type="number" min="-100" max="0" step="0.1" value={maximumDropInput} className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" onBlur={()=>{if(maximumDropInput==='')setMaximumDropInput('0');}} onChange={event=>{const value=event.target.valueAsNumber;if(event.target.value===''||Number.isFinite(value)&&value>=-100&&value<=0){setMaximumDropInput(event.target.value);setSelected(null);}}}/>% <span className="text-slate-500">0% sin filtro. −3% muestra caídas de 3% o más desde el OPEN de cada fecha en el horario aplicado. Los días que no cumplen muestran NA y se excluyen de promedios, extremos y puntuaciones. Solo se muestran acciones con al menos un día que cumpla, incluidas las estrellas. Se aplica al editar sin repetir consultas.</span></label>
    <label className="flex flex-wrap items-center gap-2 text-xs text-slate-300">Desde mínimo ≥ <input aria-label="Desde mínimo en Custom-date (%)" type="number" min="0" step="0.1" value={minimumRecoveryInput} className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" onBlur={()=>{if(minimumRecoveryInput==='')setMinimumRecoveryInput('0');}} onChange={event=>{const value=event.target.valueAsNumber;if(event.target.value===''||Number.isFinite(value)&&value>=0){setMinimumRecoveryInput(event.target.value);setSelected(null);}}}/>% <span className="text-slate-500">0% sin filtro. 2% muestra recuperaciones de al menos 2% desde el mínimo hasta el último cierre observado de cada fecha en el horario aplicado. Se combina con caída máxima: ambos filtros deben cumplirse el mismo día. Los demás días muestran NA.</span></label>
    {loadError&&<p role="alert" className="text-xs text-rose-300">{loadError}</p>}
    <SortableMarketTable name="Tabla Custom-date" rows={filteredRows} columns={columns} rowKey={r=>r.symbol} summaryKeys={windows.length===1?['symbol','star','nowPct','potential']:['symbol','star','mean','data']} exportContext={[`Fechas: ${windows.map(window=>displayDate(window.date)).join(', ')}.`,`Horario: ${applied.secondsMode?`${applied.startTime} + ${applied.durationSeconds} s · velas 1s`:`${applied.startTime}–${applied.live?chileTime(snapshotAt,false):applied.endTime}` } (America/Santiago)${applied.secondsMode?' · hora final exclusiva':applied.live?' · hasta última vela cerrada':applied.endTime<applied.startTime?' · termina al día siguiente':''}.`,`Ventanas: ${windows.map(windowLabel).join(', ')} (America/Santiago).`,`Consultas completadas: ${progress.done}/${progress.total}.`,`Movimiento mínimo mostrado: ${minimumMovementPct}%.`,`Caída máxima por fecha: ${maximumDropPct}%; 0 desactiva el filtro. NA = fuera del filtro; excluido de promedios, extremos y puntuaciones.`,`Desde mínimo por fecha: al menos ${minimumRecoveryPct}%; 0 desactiva el filtro. Ambos filtros deben cumplirse en la misma fecha.`]} defaultCompare={(a,b)=>compareSortValues(averageCustomDays(a.days).changePct,averageCustomDays(b.days).changePct,'desc')||a.symbol.localeCompare(b.symbol)}/>
    {selected&&<CustomDateDetailModal symbol={selected.symbol} day={selected.day} window={selected.window} snapshotAt={snapshotAt} onClose={()=>setSelected(null)}/>}
  </div>;
}
