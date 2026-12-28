import { useEffect,useMemo,useRef,useState } from 'react';
import { createPortal } from 'react-dom';
import { addDays,chileDate,validChileLocal } from '../historical/time';
import { reportDayStart } from '../historical/dayFilter';
import { downloadReport } from '../bstocks/report';
import { historicalZip } from '../historical/zip';
import { historicalFileByteLimit } from '../historical/markdownSize';
import { largeTimeframes } from './analysis';
import type { LargeProgress } from './service';
import { fetchCoinLowDistances } from './service';
import { lowDistanceHeaders,type CoinLowDistances } from './lowDistances';
import { LowDistanceCells } from './LowDistanceCells';
import { scanLargeDrops,type DropQuery } from './dropService';
import { dropOutcomeLabels,type DropOutcome,type DropSummary } from './drops';
import { dropEventCells,dropEventHeaders,dropLocal,dropReportExplanation,dropReportFiles } from './dropReport';
import { marketClient } from '../services/market';
import { isCancellation, isRateLimitError, pauseMessage, resumeDelay } from '../services/marketError';

type Form={thresholdPct:number;timeframe:DropQuery['timeframe'];period:number|'custom';start:string;end:string;reboundHours:number;scope:DropQuery['scope'];symbols:string;minVolumeUSDT:number};
const input='rounded border border-slate-700 bg-slate-950 p-2';
const button='rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm hover:border-rose-400 disabled:opacity-50';
const decimal=(value?:number)=>value===undefined?'—':value.toLocaleString('es-CL',{maximumFractionDigits:3});
const fullRecoveryRate=(row:DropSummary)=>{const finished=row.counts.full+row.counts.partial+row.counts.none;return finished?row.counts.full/finished*100:undefined};

export function LargeDropsModule({active}:{active:boolean}){
  const today=chileDate(Date.now());
  const [form,setForm]=useState<Form>({thresholdPct:5,timeframe:'5m',period:7,start:addDays(today,-6),end:today,reboundHours:24,scope:'crypto',symbols:'BTCUSDT',minVolumeUSDT:500000});
  const [rows,setRows]=useState<DropSummary[]>([]),[query,setQuery]=useState<DropQuery|null>(null),[running,setRunning]=useState(false),[exporting,setExporting]=useState(false),[error,setError]=useState(''),[pausedError,setPausedError]=useState(false);
  const [progress,setProgress]=useState<LargeProgress>({done:0,total:0,requests:0,message:''});
  const [filter,setFilter]=useState<'all'|DropOutcome>('all'),[search,setSearch]=useState(''),[sort,setSort]=useState<'events'|'full'|'partial'|'drop'|'rate'|'gap'|'fullRate'>('events'),[selected,setSelected]=useState<string|null>(null);
  const [lowDist,setLowDist]=useState<Map<string,CoinLowDistances>>(new Map()),[lowsLoading,setLowsLoading]=useState(false),lowsRun=useRef(0);
  const controller=useRef<AbortController>();
  const resumeTimer=useRef<ReturnType<typeof setTimeout>>();
  const clearResume=()=>{if(resumeTimer.current!==undefined){clearTimeout(resumeTimer.current);resumeTimer.current=undefined;}};
  useEffect(()=>()=>{controller.current?.abort();clearResume();},[]);
  useEffect(()=>{if(!active){controller.current?.abort();clearResume();setSelected(null);}},[active]);
  const ranked=useMemo(()=>rows.map(row=>({row,events:row.events.filter(event=>filter==='all'||event.outcome===filter)})).filter(value=>value.events.length&&value.row.symbol.includes(search.trim().toUpperCase())).sort((a,b)=>{
    const score=(value:typeof a)=>sort==='full'?value.row.counts.full:sort==='partial'?value.row.counts.partial:sort==='drop'?value.events.reduce((max,event)=>Math.max(max,event.dropPct),0):sort==='rate'?(value.row.eventsPerDay??-1):sort==='gap'?-(value.row.averageGapDays??Infinity):sort==='fullRate'?(fullRecoveryRate(value.row)??-1):value.events.length;
    return score(b)-score(a)||a.row.symbol.localeCompare(b.row.symbol);
  }),[rows,filter,search,sort]);
  const update=<K extends keyof Form>(key:K,value:Form[K])=>{clearResume();setForm(old=>({...old,[key]:value}));setRows([]);setQuery(null);setSelected(null);setError('');setPausedError(false);setProgress({done:0,total:0,requests:0,message:''});setLowDist(new Map());setLowsLoading(false);lowsRun.current++;};
  const generate=async()=>{
    const c=new AbortController();controller.current=c;setRunning(true);setRows([]);setError('');setPausedError(false);setSelected(null);setLowDist(new Map());
    const run=++lowsRun.current,seen:string[]=[];
    try{
      const end=form.period==='custom'?form.end:chileDate(Date.now()),start=form.period==='custom'?form.start:addDays(end,-form.period+1);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end||end>chileDate(Date.now())||!validChileLocal(start,'12:00')||!validChileLocal(end,'12:00'))throw new Error('Elige fechas válidas hasta hoy en Chile');
      const snapshot:DropQuery={...form,start:reportDayStart(start),end:reportDayStart(addDays(end,1)),symbols:form.symbols.split(/[\s,;]+/).filter(Boolean)};
      setQuery(snapshot);await scanLargeDrops(snapshot,row=>{if(row.events.length)seen.push(row.symbol);setRows(old=>[...old.filter(value=>value.symbol!==row.symbol),row]);},setProgress,c.signal);
      if(seen.length&&!c.signal.aborted){
        setLowsLoading(true);
        try{const distances=await fetchCoinLowDistances(seen,Date.now(),c.signal,()=>{});if(lowsRun.current===run)setLowDist(distances);}
        catch(cause){if(c.signal.aborted)throw cause;/* La distancia es opcional: el ranking ya está completo. */}
        finally{if(lowsRun.current===run)setLowsLoading(false);}
      }
    }catch(cause){
      if(c.signal.aborted||isCancellation(cause))setProgress(old=>({...old,message:'Análisis cancelado · resultados parciales'}));
      else if(isRateLimitError(cause)){
        const retryAt=cause.retryAt??Date.now()+60_000;
        setPausedError(true);
        setError(pauseMessage(retryAt,Date.now()));
        setProgress(old=>({...old,message:'Pausa de Binance · reanudación programada'}));
        clearResume();
        const runId=run;
        resumeTimer.current=setTimeout(()=>{
          resumeTimer.current=undefined;
          if(lowsRun.current===runId&&controller.current===undefined)void generate();
        },resumeDelay(cause,Date.now(),60_000));
      }
      else{setPausedError(false);setError(cause instanceof Error?cause.message:'No se pudieron analizar las caídas');c.abort();setProgress(old=>({...old,message:'Análisis interrumpido · resultados parciales'}));}
    }finally{if(controller.current===c)controller.current=undefined;setRunning(false);}
  };
  const exportResults=async()=>{
    if(!query)return;setExporting(true);setError('');
    try{
      const files=await dropReportFiles(ranked.map(value=>value.row),query,filter,Date.now(),historicalFileByteLimit,lowDist);
      if(files.length===1)downloadReport(files[0].content,files[0].name);
      else{
        const url=URL.createObjectURL(historicalZip(files)),anchor=document.createElement('a');anchor.href=url;anchor.download='caidas_grandes_reportes.zip';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo descargar el reporte');}finally{setExporting(false);}
  };
  if(!active)return null;
  const pause=marketClient.rateLimit(Date.now()),paused=pause.blocked;
  const shownError=pausedError&&paused&&pause.retryAt?pauseMessage(pause.retryAt,Date.now()):error;
  const detail=ranked.find(value=>value.row.symbol===selected);
  return <section aria-label="Caídas grandes" className="space-y-4">
    <div className="rounded-2xl border border-rose-700/50 bg-slate-900 p-5"><h2 className="text-xl font-semibold text-rose-300">Caídas grandes · caída y recuperación</h2><p className="mt-2 text-sm text-slate-400">Busca caídas desde la apertura hasta el mínimo de cada vela y observa cuánto recuperaron. Recuperación completa significa que volvió a tocar la apertura; el último precio muestra si la mantuvo. Solo criptomonedas Spot USDT.</p></div>
    <fieldset disabled={running||exporting||paused} className="flex flex-wrap gap-4 rounded-xl border border-slate-800 p-4 text-sm disabled:opacity-60">
      <label>Caída mayor que (%) <input aria-label="Umbral caídas grandes" type="number" min="0.01" max="99.99" step="0.1" value={form.thresholdPct} onChange={e=>update('thresholdPct',e.target.valueAsNumber)} className={`${input} w-24`}/></label>
      <label>Timeframe <select aria-label="Timeframe caídas grandes" value={form.timeframe} onChange={e=>update('timeframe',e.target.value as Form['timeframe'])} className={input}>{Object.keys(largeTimeframes).map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Observar rebote (horas) <input aria-label="Horas de rebote caídas grandes" type="number" min="1" max="168" step="1" value={form.reboundHours} onChange={e=>update('reboundHours',e.target.valueAsNumber)} className={`${input} w-24`}/></label>
      <label>Período <select aria-label="Período caídas grandes" value={form.period} onChange={e=>update('period',e.target.value==='custom'?'custom':Number(e.target.value))} className={input}>{[1,3,7,15,30,90].map(days=><option value={days} key={days}>{days===1?'Hoy':`Últimos ${days} días`}</option>)}<option value="custom">Fechas personalizadas</option></select></label>
      {form.period==='custom'&&<><label>Desde <input aria-label="Fecha inicial caídas grandes" type="date" value={form.start} max={today} onChange={e=>update('start',e.target.value)} className={input}/></label><label>Hasta <input aria-label="Fecha final caídas grandes" type="date" value={form.end} max={today} onChange={e=>update('end',e.target.value)} className={input}/></label></>}
      <label>Activos <select aria-label="Activos caídas grandes" value={form.scope} onChange={e=>update('scope',e.target.value as Form['scope'])} className={input}><option value="crypto">Criptomonedas Spot USDT</option><option value="custom">Mis símbolos</option></select></label>
      {form.scope==='custom'?<label>Símbolos <input aria-label="Símbolos caídas grandes" value={form.symbols} onChange={e=>update('symbols',e.target.value)} className={input}/></label>:<label>Volumen mínimo actual 24h (USDT) <input aria-label="Volumen mínimo caídas grandes" type="number" min="0" step="100000" value={form.minVolumeUSDT} onChange={e=>update('minVolumeUSDT',e.target.valueAsNumber)} className={input}/></label>}
    </fieldset>
    <p className="text-xs text-slate-400">La caída se busca en el período elegido, con fechas de Chile y velas de Binance alineadas en UTC. El seguimiento empieza en el cierre de cada vela y puede extenderse después de la fecha final, hasta las horas elegidas o el último minuto cerrado disponible. La recuperación ya presente al cierre también cuenta. Los datos faltantes y las ventanas en curso se distinguen de un rebote incompleto.</p>
    <div className="flex flex-wrap items-center gap-3"><button className={`${button} border-rose-500 text-rose-200`} disabled={running||exporting||paused} onClick={generate}>{running?'Analizando…':'Analizar caídas'}</button>{running&&<button className={button} onClick={()=>controller.current?.abort()}>Cancelar</button>}<span role="status" className="text-sm text-slate-300">{progress.message}{progress.total>0&&` · ${progress.done}/${progress.total} monedas · ${progress.requests} consultas`}</span>{ranked.length>0&&<button className={button} disabled={exporting} onClick={exportResults}>{exporting?'Preparando reporte…':'Descargar reporte de caídas .md'}</button>}</div>
    {progress.total>0&&<progress max={progress.total} value={progress.done} className="w-full"/>}{shownError&&<p role="alert" className="text-rose-300">{shownError}</p>}{lowsLoading&&<p className="text-xs text-slate-400">Calculando distancia al mínimo (7d–6M)…</p>}
    {query&&<p className="text-xs text-slate-400">Caídas: {dropLocal(query.start)} → {dropLocal(query.end)} (fin exclusivo) · {query.timeframe} · caída &gt;{query.thresholdPct}% · rebote durante {query.reboundHours}h. Cada vela que cumple se cuenta como un evento.</p>}
    <div className="flex flex-wrap items-center gap-3 text-sm"><label>Resultado <select aria-label="Resultado caídas grandes" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className={input}><option value="all">Todos</option>{Object.entries(dropOutcomeLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Ordenar <select aria-label="Orden caídas grandes" value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className={input}><option value="events">Más caídas</option><option value="full">Más recuperaciones completas</option><option value="partial">Más rebotes incompletos</option><option value="drop">Mayor caída</option><option value="rate">Más caídas por día verificado</option><option value="gap">Menor intervalo medio</option><option value="fullRate">Mayor % de recuperación completa</option></select></label><input aria-label="Buscar en caídas grandes" placeholder="Buscar moneda" value={search} onChange={e=>setSearch(e.target.value)} className={input}/></div>
    <div className="overflow-x-auto"><table aria-label="Ranking de caídas grandes" className="w-full text-xs"><thead className="bg-slate-900 text-slate-400"><tr>{['Moneda','Eventos filtrados / total','Recuperó completamente','Rebote incompleto','Sin rebote','En observación','Datos incompletos','% recuperación completa','Días con caídas','Intervalo medio (días)','Caídas/día verificado','Última caída','Rebote máximo desde mínimo de la vela','Caída recuperada máxima','Última fecha Chile','Cobertura de caídas',...lowDistanceHeaders,'Eventos'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{ranked.map(({row,events})=>{const last=events.at(-1)!;return <tr key={row.symbol} className="border-b border-slate-800"><td className="p-3 font-semibold text-rose-200"><a href={`https://www.binance.com/en/trade/${row.symbol.slice(0,-4)}_USDT?type=spot`} target="_blank" rel="noreferrer">{row.symbol}</a></td><td className="p-3">{events.length} / {row.events.length}</td>{(['full','partial','none','watching','incomplete'] as const).map(kind=><td className="p-3" key={kind}>{row.counts[kind]}</td>)}<td className="p-3">{fullRecoveryRate(row)===undefined?'—':`${decimal(fullRecoveryRate(row))}%`}</td><td className="p-3">{row.eventDays}</td><td className="p-3">{decimal(row.averageGapDays)}</td><td className="p-3">{decimal(row.eventsPerDay)}</td><td className="p-3 text-rose-300">−{decimal(last.dropPct)}%</td><td className="p-3">{decimal(last.reboundPct)}%</td><td className="p-3">{decimal(last.recoveredPct)}%</td><td className="p-3 whitespace-nowrap">{dropLocal(last.at)}</td><td className="p-3">{row.observed+row.screened}/{row.expected}{row.error&&<small className="block text-amber-300">{row.error}</small>}</td><LowDistanceCells coin={lowDist.get(row.symbol)} format={dropLocal}/><td className="p-3"><button className={button} onClick={()=>setSelected(row.symbol)}>Ver caídas {row.symbol}</button></td></tr>;})}</tbody></table></div>
    {!running&&query&&!ranked.length&&<p className="text-sm text-slate-400">No hay criptomonedas con caídas que cumplan el umbral y el filtro elegidos.</p>}
    <p className="text-xs text-slate-500">{dropReportExplanation} Los porcentajes describen el historial observado; no predicen el próximo rebote. El reporte incluye los eventos visibles y se divide por tamaño si supera 10 MiB. «% recuperación completa» = recuperaciones completas ÷ (completas + rebotes incompletos + sin rebote) del total de la moneda; las caídas en observación o con datos incompletos no cuentan ni como éxito ni como fracaso. «Días con caídas», «Intervalo medio» y «Caídas/día verificado» también son del total de la moneda, igual que los conteos por resultado. «Dist. mín.» = distancia del precio cotizado al calcularse al mínimo de las velas diarias de los últimos 7d, 14d, 30d (1M), 90d (3M) y 180d (6M); 0% = está en el mínimo de esa ventana. «—» si no hay cobertura diaria continua suficiente (p. ej., moneda listada hace menos tiempo que la ventana). Es una foto al momento del análisis, no se actualiza en vivo.</p>
    {detail&&<DropDetail symbol={detail.row.symbol} events={detail.events} onClose={()=>setSelected(null)}/>}
  </section>;
}

function DropDetail({symbol,events,onClose}:{symbol:string;events:DropSummary['events'];onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;dialog.current?.showModal();document.body.style.overflow='hidden';return()=>{dialog.current?.close();document.body.style.overflow=overflow;previous?.focus();};},[]);
  return createPortal(<dialog ref={dialog} aria-label={`Caídas ${symbol}`} onCancel={event=>{event.preventDefault();onClose();}} className="m-auto max-h-[90vh] w-[96vw] max-w-7xl overflow-auto rounded-2xl border border-rose-600/40 bg-slate-950 p-5 text-slate-100 backdrop:bg-black/75"><div className="mb-4 flex items-center justify-between gap-4"><h3 className="text-xl font-semibold text-rose-200">{symbol} · caída y recuperación</h3><button autoFocus aria-label="Cerrar detalle de caídas" className={button} onClick={onClose}>Cerrar</button></div><p className="mb-4 text-xs text-slate-400">100% de la caída recuperada = volvió a tocar la apertura. Puede haber bajado de nuevo después: revisa la recuperación al último cierre. El máximo se mide desde el cierre de la vela de caída, sin suponer cuándo ocurrió su HIGH.</p><table aria-label={`Detalle de caídas ${symbol}`} className="w-full text-xs"><thead><tr>{dropEventHeaders.map(label=><th className="p-2 text-left" key={label}>{label}</th>)}</tr></thead><tbody>{[...events].reverse().map(event=><tr className="border-t border-slate-800" key={event.at}>{dropEventCells(event).map((value,index)=><td key={index} className="whitespace-nowrap p-2">{value}</td>)}</tr>)}</tbody></table></dialog>,document.body);
}
