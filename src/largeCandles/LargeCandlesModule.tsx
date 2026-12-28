import { LargeDropsModule } from './LargeDropsModule';
import { useEffect,useMemo,useRef,useState } from 'react';
import { createPortal } from 'react-dom';
import { X,TrendingUp,CalendarDays } from 'lucide-react';
import { addDays,chileDate,chileTime,chileToUtc,displayDate,validChileLocal } from '../historical/time';
import { downloadReport } from '../bstocks/report';
import { filteredEvents,largeTimeframes,outcomeLabels,summarizeLargeCandles,type CandleOutcome,type LargeSettings,type LargeSummary } from './analysis';
import { generateLargeCandleReport } from './report';
import { fetchCoinLowDistances,scanLargeCandles,type LargeProgress,type LargeQuery } from './service';
import { marketClient } from '../services/market';
import { isCancellation, isRateLimitError, pauseMessage, resumeDelay } from '../services/marketError';
import { lowDistanceHeaders,lowDistanceWindows,type CoinLowDistances } from './lowDistances';
import { LowDistanceCells } from './LowDistanceCells';

type Form=LargeSettings&{period:'custom'|number;start:string;end:string;scope:LargeQuery['scope'];symbols:string;minVolumeUSDT:number};
const decimal=(value?:number)=>value===undefined?'—':value.toLocaleString('es-CL',{maximumFractionDigits:3});
const local=(at:number)=>`${displayDate(chileDate(at))} ${chileTime(at)}`;
const inputClass='rounded border border-slate-700 bg-slate-950 p-2';
const button='rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm disabled:opacity-50 hover:border-orange-400';
function chileDayStart(date:string){
  let at=chileToUtc(date,'12:00');
  while(chileDate(at-3600000)===date)at-=3600000;
  return at;
}

function LargeRisesModule({active}:{active:boolean}){
  const today=chileDate(Date.now());
  const [form,setForm]=useState<Form>({thresholdPct:5,retentionPct:50,basis:'open',timeframe:'1m',period:7,start:addDays(today,-6),end:today,scope:'crypto',symbols:'BTCUSDT',minVolumeUSDT:500000});
  const [rows,setRows]=useState<LargeSummary[]>([]),[running,setRunning]=useState(false),[error,setError]=useState(''),[pausedError,setPausedError]=useState(false);
  const [progress,setProgress]=useState<LargeProgress>({done:0,total:0,requests:0,message:''});
  const [outcome,setOutcome]=useState<'all'|CandleOutcome>('all'),[search,setSearch]=useState(''),[selected,setSelected]=useState<string|null>(null);
  const [sort,setSort]=useState<'count'|'rate'|'gap'|'consumed'|'maintained'>('count');
  const [query,setQuery]=useState<LargeQuery|null>(null),controller=useRef<AbortController>();
  const [reportSymbol,setReportSymbol]=useState<string|null>(null),[reportMessage,setReportMessage]=useState(''),[reportError,setReportError]=useState(''),reportController=useRef<AbortController>();
  const [lowDist,setLowDist]=useState<Map<string,CoinLowDistances>>(new Map()),[lowsLoading,setLowsLoading]=useState(false),lowsRun=useRef(0);
  const resumeTimer=useRef<ReturnType<typeof setTimeout>>();
  const clearResume=()=>{if(resumeTimer.current!==undefined){clearTimeout(resumeTimer.current);resumeTimer.current=undefined;}};
  useEffect(()=>()=>{controller.current?.abort();reportController.current?.abort();clearResume();},[]);
  useEffect(()=>{if(!active){controller.current?.abort();reportController.current?.abort();clearResume();}},[active]);
  useEffect(()=>{clearResume();setReportMessage('');setReportError('');setRows([]);setSelected(null);setQuery(null);setProgress({done:0,total:0,requests:0,message:''});setError('');setPausedError(false);setLowDist(new Map());setLowsLoading(false);lowsRun.current++;},[form]);
  const ranked=useMemo(()=>rows.map(row=>({row,reading:summarizeLargeCandles(row.symbol,filteredEvents(row,outcome),row.observed,row.expected,form.timeframe,row.error,row.screened)})).filter(({row,reading})=>row.symbol.includes(search.toUpperCase().trim())&&reading.events.length>0).sort((a,b)=>{
    const score=({row,reading}:typeof a)=>sort==='rate'?(reading.eventsPerDay??-1):sort==='gap'?-(reading.averageGapDays??Infinity):sort==='consumed'?row.counts.consumed:sort==='maintained'?row.counts.maintained+row.counts.atHigh:reading.events.length;
    return score(b)-score(a)||a.row.symbol.localeCompare(b.row.symbol);
  }),[rows,outcome,search,sort,form.timeframe]);
  if(!active)return null;
  const pause=marketClient.rateLimit(Date.now()),paused=pause.blocked;
  const shownError=pausedError&&paused&&pause.retryAt?pauseMessage(pause.retryAt,Date.now()):error;
  const update=<K extends keyof Form>(key:K,value:Form[K])=>setForm(old=>({...old,[key]:value}));
  const generate=async()=>{
    setError('');setPausedError(false);setRows([]);setSelected(null);setRunning(true);setLowDist(new Map());
    const c=new AbortController();controller.current=c;
    const run=++lowsRun.current,seen:string[]=[];
    try{
      const endDate=form.period==='custom'?form.end:chileDate(Date.now()),startDate=form.period==='custom'?form.start:addDays(endDate,-form.period+1);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||startDate>endDate)throw new Error('El rango de fechas no es válido');
      if(!validChileLocal(startDate,'12:00')||!validChileLocal(endDate,'12:00'))throw new Error('Las fechas no son válidas');
      const snapshot:LargeQuery={...form,start:chileDayStart(startDate),end:chileDayStart(addDays(endDate,1)),symbols:form.symbols.split(/[\s,;]+/).filter(Boolean)};
      setQuery(snapshot);
      await scanLargeCandles(snapshot,row=>{if(row.events.length)seen.push(row.symbol);setRows(old=>[...old.filter(value=>value.symbol!==row.symbol),row]);},setProgress,c.signal);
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
      else{setPausedError(false);setError(cause instanceof Error?cause.message:'No se pudo analizar el historial');c.abort();setProgress(old=>({...old,message:'Análisis interrumpido · resultados parciales'}));}
    }finally{if(controller.current===c)controller.current=undefined;setRunning(false);}
  };
  const generateEventReport=async(row:LargeSummary)=>{
    if(!query||reportController.current)return;
    const c=new AbortController();reportController.current=c;setReportSymbol(row.symbol);setReportError('');setReportMessage('Consultando datos de 1 segundo...');
    try{
      const file=await generateLargeCandleReport(row.symbol,row.events,query,c.signal,setReportMessage);
      c.signal.throwIfAborted();downloadReport(file.content,file.name);setReportMessage(`${row.symbol}: reporte descargado con ${row.events.length} eventos`);
    }catch(cause){if(c.signal.aborted)setReportMessage('Reporte cancelado');else setReportError(cause instanceof Error?cause.message:'No se pudo generar el reporte');}
    finally{if(reportController.current===c)reportController.current=undefined;setReportSymbol(null);}
  };
  const exportResults=()=>{
    if(!query)return;
    const out=['# Velas grandes · historial Binance Spot','',`Período solicitado: ${local(query.start)} → ${local(query.end)} (final exclusivo).`,`Timeframe: ${query.timeframe}. Subida estrictamente >${query.thresholdPct}% desde ${query.basis==='open'?'apertura':'mínimo'} hasta máximo. Mantenida: conserva al menos ${query.retentionPct}% al cierre.`,`Filtro visible: ${outcome==='all'?'Todas':outcomeLabels[outcome]}. Estado: ${progress.message}; ${progress.done}/${progress.total} pares analizados.`,`Universo: ${query.scope}; volumen mínimo actual 24h: ${query.scope==='custom'?'no aplicado':query.minVolumeUSDT} USDT. Solo pares actualmente disponibles.`, 'Se cuentan velas cerradas, con volumen positivo. Cada vela es un evento; varias velas seguidas pueden pertenecer al mismo impulso. No se infiere el orden mínimo→máximo dentro de una vela. Frecuencias históricas observadas; no predicen una nueva subida. Distancia al mínimo (7d/14d/1M/3M/6M): precio al analizar vs mínimo de velas diarias; — = sin cobertura diaria suficiente.','',`| Moneda | Eventos filtrados | Total | Consumidas | Mantenidas (incl. máximo) | En máximo | Días con eventos filtrados | Intervalo medio días | Eventos por día verificado | Última subida % | Última fecha Chile | ${lowDistanceHeaders.map(header=>`${header} %`).join(' | ')} | Velas directas + descartadas/esperadas | Error |`,'|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---|'];
    for(const {row,reading} of ranked){
      out.push(`| ${row.symbol} | ${reading.events.length} | ${row.events.length} | ${row.counts.consumed} | ${row.counts.maintained+row.counts.atHigh} | ${row.counts.atHigh} | ${reading.eventDays} | ${decimal(reading.averageGapDays)} | ${decimal(reading.eventsPerDay)} | ${decimal(row.events.at(-1)?.risePct)} | ${row.events.at(-1)?local(row.events.at(-1)!.at):'—'} | ${lowDistanceWindows.map(({label})=>{const value=lowDist.get(row.symbol)?.windows[label];return value?`+${value.distance.toFixed(2)}%`:'—';}).join(' | ')} | ${row.observed}+${row.screened}/${row.expected} | ${row.error??'—'} |`);
    }
    for(const {row,reading} of ranked){
      out.push('',`## ${row.symbol}`,'| Inicio Chile | Cierre Chile | Subida al máximo % | Cambio apertura→cierre % | Conservación % | Resultado | Open | High | Low | Close | Volumen USDT |','|---|---|---:|---:|---:|---|---:|---:|---:|---:|---:|');
      for(const event of reading.events)out.push(`| ${local(event.at)} | ${local(event.closeAt)} | ${event.risePct} | ${event.closePct} | ${event.retainedPct} | ${outcomeLabels[event.outcome]} | ${event.open} | ${event.high} | ${event.low} | ${event.close} | ${event.volumeUSDT} |`);
    }
    downloadReport(out.join('\n'),`velas_grandes_${query.timeframe}_${new Date().toISOString().replace(/[:.]/g,'-')}.md`);
  };
  return <section aria-label="Velas grandes" className="space-y-4">
    <div className="rounded-2xl border border-orange-700/50 bg-slate-900 p-5"><h2 className="text-xl font-semibold text-orange-300">Velas grandes · frecuencia histórica</h2><p className="mt-2 text-sm text-slate-400">Solo criptomonedas. El ranking muestra únicamente monedas con eventos. Primero se descartan días cuyo rango completo no puede superar el umbral; los demás se revisan en el timeframe elegido. Las consultas terminadas se reutilizan al repetir la búsqueda.</p></div>
    <fieldset disabled={running||!!reportSymbol||paused} className="rounded-xl border border-slate-800 p-4 flex flex-wrap gap-4 text-sm disabled:opacity-60">
      <label>Subida mayor que (%) <input aria-label="Umbral velas grandes" type="number" min="0.01" step="0.1" className={`${inputClass} w-24`} value={form.thresholdPct} onChange={e=>update('thresholdPct',Number(e.target.value))}/></label>
      <label>Timeframe <select aria-label="Timeframe velas grandes" className={inputClass} value={form.timeframe} onChange={e=>update('timeframe',e.target.value as Form['timeframe'])}>{Object.keys(largeTimeframes).map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Medir subida <select aria-label="Base de subida velas grandes" className={inputClass} value={form.basis} onChange={e=>update('basis',e.target.value as Form['basis'])}><option value="open">Apertura → máximo</option><option value="low">Mínimo → máximo</option></select></label>
      <label>Período <select aria-label="Período velas grandes" className={inputClass} value={form.period} onChange={e=>update('period',e.target.value==='custom'?'custom':Number(e.target.value))}>{[1,3,7,15,30,90].map(days=><option key={days} value={days}>{days===1?'Hoy':`Últimos ${days} días`}</option>)}<option value="custom">Fechas personalizadas</option></select></label>
      {form.period==='custom'&&<><label>Desde <input aria-label="Fecha inicial velas grandes" type="date" className={inputClass} value={form.start} onChange={e=>update('start',e.target.value)}/></label><label>Hasta <input aria-label="Fecha final velas grandes" type="date" className={inputClass} value={form.end} onChange={e=>update('end',e.target.value)}/></label></>}
      <label>Activos <select aria-label="Activos velas grandes" className={inputClass} value={form.scope} onChange={e=>update('scope',e.target.value as Form['scope'])}><option value="crypto">Criptomonedas Spot USDT</option><option value="custom">Mis símbolos</option></select></label>
      {form.scope==='custom'?<label>Símbolos USDT <input aria-label="Símbolos velas grandes" className={inputClass} value={form.symbols} placeholder="BTCUSDT, SOLUSDT" onChange={e=>update('symbols',e.target.value)}/></label>:<label>Volumen mínimo actual 24h (USDT) <input aria-label="Volumen mínimo velas grandes" type="number" min="0" step="100000" className={`${inputClass} w-36`} value={form.minVolumeUSDT} onChange={e=>update('minVolumeUSDT',Number(e.target.value))}/></label>}
      <label>Mantenida si conserva al menos (%) <input aria-label="Conservación mínima velas grandes" type="number" min="0" max="100" className={`${inputClass} w-24`} value={form.retentionPct} onChange={e=>update('retentionPct',Number(e.target.value))}/></label>
    </fieldset>
    <p className="text-xs text-slate-400">Períodos en hora de Chile; timeframes alineados a las velas de Binance en UTC. Solo velas cerradas completas dentro del período, con volumen positivo. Consumida = conserva menos del porcentaje elegido al cerrar; mantenida = conserva ese porcentaje o más; «cerró en máximo» = conserva al menos 99,9%. La clasificación describe el cierre de esa vela, no lo que ocurrió después. Mínimo → máximo mide el rango; no demuestra que el mínimo ocurrió primero.</p>
    <div className="flex flex-wrap items-center gap-3"><button className={`${button} border-orange-500 text-orange-200`} disabled={running||!!reportSymbol||paused} onClick={generate}>{running?'Analizando…':'Analizar historial'}</button>{running&&<button className={button} onClick={()=>controller.current?.abort()}>Cancelar</button>}<span role="status" className="text-sm text-slate-300">{progress.message}{progress.total>0&&` · ${progress.done}/${progress.total} monedas · ${progress.requests} consultas`}</span>{rows.length>0&&<button className={button} onClick={exportResults}>Descargar historial .md</button>}</div>
    {progress.total>0&&<progress className="w-full" max={progress.total} value={progress.done}/>} {shownError&&<p role="alert" className="text-rose-300">{shownError}</p>}{lowsLoading&&<p className="text-xs text-slate-400">Calculando distancia al mínimo (7d–6M)…</p>}
    {query&&<p className="text-xs text-slate-400">Consulta: {local(query.start)} → {local(query.end)} (final exclusivo) · {query.timeframe} · subida &gt;{query.thresholdPct}%. Cada vela cuenta una vez; varias consecutivas pueden ser el mismo impulso. Se consultan pares actualmente listados; el volumen usado para elegirlos es el de hoy.</p>}
    <div className="flex flex-wrap gap-3 items-center text-sm"><label>Mostrar <select aria-label="Resultado velas grandes" className={inputClass} value={outcome} onChange={e=>setOutcome(e.target.value as typeof outcome)}><option value="all">Todas las velas</option><option value="consumed">Consumidas</option><option value="maintained">Mantenidas (incluye máximo)</option><option value="atHigh">Cerraron en máximo</option></select></label><label>Ordenar <select aria-label="Orden velas grandes" className={inputClass} value={sort} onChange={e=>setSort(e.target.value as typeof sort)}><option value="count">Más eventos</option><option value="rate">Más eventos por día observado</option><option value="gap">Menor intervalo medio</option><option value="consumed">Más consumidas</option><option value="maintained">Más mantenidas</option></select></label><input aria-label="Buscar en velas grandes" placeholder="Buscar moneda" className={inputClass} value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <p className="text-xs text-slate-500">Intervalo medio = tiempo entre eventos consecutivos; requiere al menos dos. Eventos/día usa el tiempo verificado: velas descargadas y días descartados por su rango diario. Los filtros y el orden se aplican al instante. Datos incompletos pueden subestimar el total y alterar la frecuencia. Las frecuencias observadas sirven para comparar el historial; no son una probabilidad de repetición futura. «Dist. mín.» = distancia del precio cotizado al calcularse al mínimo de las velas diarias de los últimos 7d, 14d, 30d (1M), 90d (3M) y 180d (6M); 0% = está en el mínimo de esa ventana. «—» si no hay cobertura diaria continua suficiente (p. ej., moneda listada hace menos tiempo que la ventana). Es una foto al momento del análisis, no se actualiza en vivo.</p>
    <div className="overflow-x-auto"><table aria-label="Ranking de velas grandes" className="w-full text-xs border-collapse"><thead className="bg-slate-900 text-slate-400"><tr>{['Moneda','Eventos filtrados / total','Consumidas','Mantenidas','En máximo','Días con eventos','Intervalo medio (días)','Eventos/día verificado','Cobertura verificada','Última subida','Última fecha',...lowDistanceHeaders,'Eventos','Reporte 1s'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{ranked.map(({row,reading})=><tr key={row.symbol} className="border-b border-slate-800"><td className="p-3 font-semibold text-orange-200"><a href={`https://www.binance.com/en/trade/${row.symbol.slice(0,-4)}_USDT?type=spot`} target="_blank" rel="noreferrer">{row.symbol}</a></td><td className="p-3">{reading.events.length} / {row.events.length}</td><td className="p-3">{row.counts.consumed}</td><td className="p-3">{row.counts.maintained+row.counts.atHigh}</td><td className="p-3">{row.counts.atHigh}</td><td className="p-3">{reading.eventDays}</td><td className="p-3">{decimal(reading.averageGapDays)}</td><td className="p-3">{decimal(reading.eventsPerDay)}</td><td className="p-3">{row.observed+row.screened}/{row.expected}<small className="block text-slate-400">{row.expected?`${decimal((row.observed+row.screened)/row.expected*100)}%`:'Sin ventana cerrada'}{row.error?` · ${row.error}`:row.observed+row.screened<row.expected?' · Incompleto':''}</small>{row.screened>0&&<small className="block text-slate-500">{row.screened} descartadas por rango diario</small>}</td><td className="p-3 font-semibold text-emerald-300">+{decimal(row.events.at(-1)?.risePct)}%</td><td className="p-3 whitespace-nowrap">{row.events.at(-1)?local(row.events.at(-1)!.at):'—'}</td><LowDistanceCells coin={lowDist.get(row.symbol)} format={local}/><td className="p-3"><button className="rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-orange-200 hover:bg-orange-500/20" aria-haspopup="dialog" onClick={()=>setSelected(row.symbol)}>Ver eventos {row.symbol}</button></td><td className="p-3"><button className={button} disabled={running||!!reportSymbol||paused} aria-label={`Generar reporte ${row.symbol}`} onClick={()=>generateEventReport(reading)}>{reportSymbol===row.symbol?'Generando...':'Generar reporte'}</button></td></tr>)}</tbody></table></div>
    <p className="text-xs text-slate-400">Generar reporte descarga un Markdown por moneda con todos sus eventos del filtro visible: datos segundo a segundo desde 10 minutos antes hasta 10 minutos después del inicio de cada vela. Cada evento tiene su propia sección y control de cobertura.</p>
    {reportMessage&&<div className="flex items-center gap-3"><span role="status" className="text-sm text-slate-300">{reportMessage}</span>{reportSymbol&&<button className={button} onClick={()=>reportController.current?.abort()}>Cancelar reporte</button>}</div>}
    {reportError&&<p role="alert" className="text-rose-300">{reportError}</p>}
    {!running&&query&&!ranked.length&&<p className="text-sm text-slate-400">No hay criptomonedas con velas que superen el umbral y los filtros elegidos.</p>}
    {selected&&<EventDetail row={ranked.find(value=>value.row.symbol===selected)?.reading} timeframe={form.timeframe} onClose={()=>setSelected(null)}/>}
  </section>;
}

function EventDetail({row,timeframe,onClose}:{row?:LargeSummary;timeframe:Form['timeframe'];onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(!row)return;
    const element=dialog.current,previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
    element?.showModal();document.body.style.overflow='hidden';
    return()=>{element?.close();document.body.style.overflow=overflow;previous?.focus();};
  },[row?.symbol]);
  if(!row)return null;
  const latest=row.events.at(-1);
  return createPortal(<dialog ref={dialog} aria-label={`Eventos ${row.symbol}`} onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===event.currentTarget){const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)onClose();}}} className="m-auto w-[96vw] max-w-6xl max-h-[90vh] overflow-y-auto rounded-2xl border border-orange-500/30 bg-slate-950 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm">
    <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/95 px-5 py-4"><div><p className="text-xs uppercase tracking-widest text-orange-300">Historial de velas · {timeframe}</p><h3 className="mt-1 text-2xl font-semibold">{row.symbol}</h3></div><button autoFocus aria-label="Cerrar detalle" className="rounded-full border border-slate-700 p-2 hover:bg-slate-800" onClick={onClose}><X size={20}/></button></div>
    <div className="p-5 space-y-5"><div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[['Eventos',row.events.length],['Consumidas',row.counts.consumed],['Mantenidas',row.counts.maintained+row.counts.atHigh],['Intervalo medio',`${decimal(row.averageGapDays)} días`]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-3"><span className="text-xs text-slate-400">{label}</span><strong className="mt-1 block text-xl text-orange-200">{value}</strong></div>)}</div>
      {latest&&<div className="flex flex-wrap gap-4 rounded-xl border border-emerald-600/30 bg-emerald-500/5 px-4 py-3 text-sm"><span className="flex items-center gap-2 text-emerald-300"><TrendingUp size={18}/>Última subida <strong>+{decimal(latest.risePct)}%</strong></span><span className="flex items-center gap-2 text-slate-300"><CalendarDays size={17}/>{local(latest.at)} · Chile</span></div>}
      <p className="text-xs text-slate-400">Del evento más reciente al más antiguo. Conservación = avance que quedó al cerrar respecto de la subida al máximo.</p>
      <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full text-xs" aria-label={`Detalle de eventos ${row.symbol}`}><thead className="bg-slate-900 text-slate-400"><tr>{['Fecha y hora Chile','Subida máxima','Cambio al cierre','Conservación','Resultado','Open / High / Low / Close','Volumen USDT'].map(label=><th className="p-3 text-left" key={label}>{label}</th>)}</tr></thead><tbody>{[...row.events].reverse().map(event=><tr className="border-t border-slate-800 hover:bg-slate-900/60" key={event.at}><td className="p-3 whitespace-nowrap"><strong>{local(event.at)}</strong><small className="block text-slate-500">Cierre {local(event.closeAt)}</small></td><td className="p-3 text-base font-semibold text-emerald-300">+{decimal(event.risePct)}%</td><td className={`p-3 ${event.closePct<0?'text-rose-300':'text-emerald-300'}`}>{decimal(event.closePct)}%</td><td className="p-3">{decimal(event.retainedPct)}%</td><td className="p-3"><span className={`inline-block whitespace-nowrap rounded-full px-2 py-1 ${event.outcome==='consumed'?'bg-rose-500/10 text-rose-300':event.outcome==='atHigh'?'bg-amber-500/10 text-amber-200':'bg-emerald-500/10 text-emerald-300'}`}>{outcomeLabels[event.outcome]}</span></td><td className="p-3 font-mono">{event.open} / {event.high} / {event.low} / {event.close}</td><td className="p-3">{decimal(event.volumeUSDT)}</td></tr>)}</tbody></table></div>
    </div>
  </dialog>,document.body);
}


export function LargeCandlesModule({active}:{active:boolean}){
  const [mode,setMode]=useState<'rise'|'drop'>('rise');
  return <div className="space-y-4">
    {active&&<div role="tablist" aria-label="Tipo de velas grandes" className="flex flex-wrap gap-2">
      {([['rise','Subidas grandes'],['drop','Caídas grandes']] as const).map(([value,label])=><button key={value} role="tab" aria-selected={mode===value} onClick={()=>setMode(value)} className={`${button} ${mode===value?'border-orange-400 text-orange-200':'text-slate-400'}`}>{label}</button>)}
    </div>}
    <LargeRisesModule active={active&&mode==='rise'}/>
    <LargeDropsModule active={active&&mode==='drop'}/>
  </div>;
}
