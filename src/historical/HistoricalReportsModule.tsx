import { useEffect,useLayoutEffect,useRef,useState } from 'react';
import { exposedReportTypes, historicalReportVariants, buildReportSummary, batchDiagnostic, orderBatchJobs, batchJobHasError } from './reportSummary';
import { fetchCatalog,initialCatalog } from '../bstocks/catalog';
import { reportStorage,reportDownloadUrl,ReportStorageError } from './storageClient';
import { AsyncState } from '../components/ui/AsyncState';
import { reportProgressDetail,reportStateLabels,type ReportStorageSnapshot } from './storageTypes';
import { addDays,chileDate,displayDate } from './time';
import type { HistoricalConfig,HistoricalReportType } from './types';
import { cryptoProxySymbols } from './cryptoProxies';
import { summaryHours } from './compactSummary';
import { currentReportConfig,dayFilterLabels,defaultDayFilter } from './dayFilter';
import type { HistoricalDayFilter } from './types';

const types = exposedReportTypes;
const defaults=[...cryptoProxySymbols];
const button='rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm hover:border-cyan-400 disabled:opacity-50';
const formatBytes=(bytes:number)=>bytes>=1048576?`${(bytes/1048576).toFixed(2)} MiB`:`${(bytes/1024).toFixed(1)} KiB`;
export function HistoricalReportsModule({active}:{active:boolean}){
  const today=chileDate(Date.now()),[catalog,setCatalog]=useState(initialCatalog),[snapshot,setSnapshot]=useState<ReportStorageSnapshot|null>(null),[error,setError]=useState(''),[loadError,setLoadError]=useState(''),[starting,setStarting]=useState(false),[cancelling,setCancelling]=useState(false),[confirmOpen,setConfirmOpen]=useState(false),mutation=useRef(false),sequence=useRef(0),restored=useRef(false),backRef=useRef<HTMLButtonElement>(null),generateRef=useRef<HTMLButtonElement>(null),pendingSymbols=useRef<string[]|null>(null),pendingBatchId=useRef<string|null>(null),userEdited=useRef(false);
  const batch=snapshot?.batch,running=starting||batch?.state==='running',progress=batch?.progress??{done:0,total:0,message:''};
  const saved=batch?.jobs.filter(job=>job.state==='saved'&&job.file)??[];
  const savedBytes=saved.reduce((total,job)=>total+(job.file?.bytes??0),0);
  const progressDetail=reportProgressDetail(progress,batch?.state==='running',saved.length);
  const [config,setConfig]=useState<HistoricalConfig>({dayFilters:{bstocks:'weekdays',bstocks_daily:'all',crypto:'all'},types:['bstocks'],periodDays:5,start:addDays(today,-4),end:today,weekends:1,openingStartTime:'10:30',openingEndTime:'10:35',bstocksIntervalSeconds:15,bstocksTimeRanges:[{start:'04:30',end:'18:00'}],allAssets:true,separateBySymbol:false,symbols:defaults,includeBTC:true,includeETH:true});
  const [symbols,setSymbols]=useState(defaults.join(', '));
  const [retry,setRetry]=useState(0);
  const [onlyErrors,setOnlyErrors]=useState(false);
  const [diagnosticNotice,setDiagnosticNotice]=useState('');
  const closeConfirm=()=>{setConfirmOpen(false);pendingSymbols.current=null;pendingBatchId.current=null;requestAnimationFrame(()=>generateRef.current?.focus());};
  useEffect(()=>{if(!active)return;const c=new AbortController();fetchCatalog(c.signal).then(setCatalog).catch(()=>{});return()=>c.abort();},[active]);
  const bootRef=useRef<{key:string;controller:AbortController;promise:Promise<ReportStorageSnapshot>}|null>(null),pollToken=useRef(0);
  useLayoutEffect(()=>{
    if(!active)return;
    const key=`${active}:${retry}`,token=++pollToken.current;
    let controller:AbortController,timer:ReturnType<typeof setTimeout>|undefined,cancelled=false;
    const shared=bootRef.current;
    if(shared&&shared.key===key&&!shared.controller.signal.aborted)controller=shared.controller;
    else{
      if(shared)shared.controller.abort();
      controller=new AbortController();
      const promise=reportStorage('',undefined,controller.signal),record={key,controller,promise};
      bootRef.current=record;
      const clear=()=>{if(bootRef.current===record)bootRef.current=null;};
      promise.then(clear,clear);
    }
    const initialPromise=bootRef.current?.controller===controller?bootRef.current.promise:undefined;
    const hidden=()=>typeof document!=='undefined'&&document.visibilityState==='hidden';
    const clearTimer=()=>{if(timer!==undefined){clearTimeout(timer);timer=undefined;}};
    const schedule=(delay:number)=>{
      clearTimer();
      if(cancelled||controller.signal.aborted||hidden())return;
      timer=setTimeout(()=>{timer=undefined;void poll();},delay);
    };
    const poll=async(first?:Promise<ReportStorageSnapshot>)=>{
      if(cancelled||controller.signal.aborted||hidden())return;
      if(mutation.current){schedule(1000);return;}
      let delay=30000;
      try{
        const request=++sequence.current,next=await (first??reportStorage('',undefined,controller.signal));
        if(cancelled||controller.signal.aborted||request!==sequence.current)return;
        setSnapshot(next);setLoadError('');
        if(!restored.current){restored.current=true;if(next.batch&&!userEdited.current){setConfig(currentReportConfig(next.batch.config));setSymbols(next.batch.config.symbols.join(', '));}}
        delay=next.batch?.state==='running'?1500:30000;
      }catch(cause){
        if(!cancelled&&!controller.signal.aborted){setLoadError(cause instanceof Error?cause.message:'No se pudo leer la carpeta de reportes');delay=30000;}
      }finally{if(!cancelled&&!controller.signal.aborted)schedule(delay);}
    };
    const onVisibility=()=>{
      if(hidden()){clearTimer();controller.abort();if(bootRef.current?.controller===controller)bootRef.current=null;}
      else setRetry(value=>value+1);
    };
    document.addEventListener('visibilitychange',onVisibility);
    if(!hidden())void poll(initialPromise);
    return()=>{
      cancelled=true;clearTimer();document.removeEventListener('visibilitychange',onVisibility);
      // StrictMode vuelve a montar el efecto en el mismo tick: setup2 reutiliza la primera petición; solo se aborta si nadie la reemplaza.
      setTimeout(()=>{if(pollToken.current===token){controller.abort();if(bootRef.current?.controller===controller)bootRef.current=null;}},0);
    };
  },[active,retry]);
  useEffect(()=>{
    if(!confirmOpen)return;
    backRef.current?.focus();
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();closeConfirm();}};
    document.addEventListener('keydown',onKey);
    return()=>document.removeEventListener('keydown',onKey);
  },[confirmOpen]);
  useEffect(()=>{if(!active)setConfirmOpen(false);},[active]);
  if(!active)return null;
  const update=<K extends keyof HistoricalConfig>(key:K,value:HistoricalConfig[K])=>{userEdited.current=true;setConfig(old=>({...old,[key]:value}));};
  const updateSymbols=(value:string)=>{userEdited.current=true;setSymbols(value);};
  const toggleType=(type:HistoricalReportType)=>{userEdited.current=true;return setConfig(old=>{const adding=!old.types.includes(type),types=adding?[...old.types,type]:old.types.filter(v=>v!==type);return {...old,types,...(adding&&(type==='bstocks_daily'||type==='bstocks_summary')&&(old.periodDays==='4h'||old.periodDays==='16h')?{periodDays:type==='bstocks_summary'?5 as const:1 as const}:{})};});};
  const parseDraft=():string[]|null=>{
    setError('');const parsed:string[]=[...new Set<string>(symbols.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
    const invalid=parsed.filter(symbol=>!/^[A-Z0-9]+USDT$/.test(symbol));
    if(invalid.length){setError(`Símbolos no válidos: ${invalid.join(', ')}`);return null;}
    if(!config.allAssets&&!parsed.length){setError('Escribe al menos un símbolo');return null;}
    return parsed;
  };
  const refreshAfterConflict=async()=>{
    try{const request=++sequence.current,next=await reportStorage('',undefined);if(request===sequence.current){setSnapshot(next);setLoadError('');}}catch{/* El error original sigue visible. */}
  };
  const startGeneration=async(parsedSymbols:string[],expectedBatchId:string|null)=>{
    if(mutation.current)return;
    mutation.current=true;++sequence.current;setStarting(true);
    try{setSnapshot(await reportStorage('start',{config:{...config,symbols:parsedSymbols},catalog,expectedBatchId}));restored.current=true;setLoadError('');}
    catch(cause){
      if(cause instanceof ReportStorageError&&cause.status===409)await refreshAfterConflict();
      setError(cause instanceof Error?cause.message:'No se pudo iniciar la generación');
    }
    finally{mutation.current=false;setStarting(false);}
  };
  const requestGenerate=()=>{
    if(mutation.current||confirmOpen||running||snapshot===null)return;
    const parsed=parseDraft();if(!parsed)return;
    if(saved.length>0){pendingSymbols.current=parsed;pendingBatchId.current=batch?.id??null;setConfirmOpen(true);return;}
    void startGeneration(parsed,batch?.id??null);
  };
  const confirmReplaceAndGenerate=()=>{
    if(mutation.current)return;
    const parsed=pendingSymbols.current,expected=pendingBatchId.current;
    setConfirmOpen(false);pendingSymbols.current=null;pendingBatchId.current=null;
    if(parsed)void startGeneration(parsed,expected);
  };
  const cancel=async()=>{
    if(mutation.current||!batch)return;
    mutation.current=true;++sequence.current;setCancelling(true);setError('');
    try{setSnapshot(await reportStorage('cancel',{batchId:batch.id}));setLoadError('');}
    catch(cause){if(cause instanceof ReportStorageError&&cause.status===409)await refreshAfterConflict();setError(cause instanceof Error?cause.message:'No se pudo cancelar el lote');}
    finally{mutation.current=false;setCancelling(false);}
  };

  const summary=buildReportSummary(config,catalog);
  const orderedJobs=batch?orderBatchJobs(batch.jobs):[];
  const visibleJobs=orderedJobs.filter(job=>!onlyErrors||batchJobHasError(job));
  const copyDiagnostic=async()=>{
    if(!batch)return;
    const text=batchDiagnostic(snapshot?.directory??'',batch);
    try{await navigator.clipboard?.writeText(text);setDiagnosticNotice('Diagnóstico copiado.');}
    catch{setDiagnosticNotice(text);}
  };  return <><section className="space-y-4" aria-label="Reportería histórica">
    <div className="rounded-2xl border border-cyan-700/50 bg-slate-900 p-5"><h2 className="text-xl font-semibold text-cyan-300">Reportería histórica</h2><p className="mt-2 text-sm text-slate-400">Genera datasets Markdown con datos históricos puros de Binance Spot. Sin señales ni recomendaciones. Los archivos se dividen por su tamaño real en UTF-8, hasta 10 MiB por parte, incluidos los encabezados. Pueden reunir todos los días que quepan. Las partes se numeran con ceros iniciales para conservar el orden, sin cortar filas y repitiendo los encabezados de tablas y activos cuando corresponde. Los tramos consecutivos completos sin movimiento de precio se compactan automáticamente: muestran inicio, fin y cantidad de intervalos, con volumen total. Si el precio se mueve y vuelve, se conservan sus máximos y mínimos; no se agrupa solo por coincidir el cierre. El filtro de días se configura por reporte. La generación continúa al cambiar de módulo o recargar la página mientras la aplicación local siga abierta. BTC y ETH cuentan como activos adicionales cuando se incluyen.</p></div>
    <fieldset disabled={running} className="space-y-4 disabled:opacity-70">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"><h3 className="font-semibold">1. Qué generar</h3><div className="flex flex-wrap gap-4">{types.map(([value,label])=><label key={value} className="flex gap-2"><input type="checkbox" checked={config.types.includes(value)} onChange={()=>toggleType(value)}/>{label}</label>)}</div></div>
        <p className="text-xs text-slate-500" data-testid="report-types-note">Opciones expuestas en el formulario: 4. El servidor también acepta variantes históricas: {historicalReportVariants.map(([,label])=>label).join('; ')}.</p>
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <h3 className="font-semibold">2. Fechas y horarios</h3>
        <h4 className="font-semibold text-sm">Días incluidos por reporte</h4>
        <div className="flex flex-wrap gap-4">{types.filter(([type])=>config.types.includes(type)).map(([type,label])=><label key={type} className="text-sm">{label}<select aria-label={`Días incluidos · ${label}`} className="ml-2 rounded border border-slate-700 bg-slate-950 p-2" value={config.dayFilters?.[type]??defaultDayFilter(type)} onChange={e=>update('dayFilters',{...config.dayFilters,[type]:e.target.value as HistoricalDayFilter})}>{Object.entries(dayFilterLabels).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>)}</div>
        <p className="text-xs text-slate-400">Fines de semana = sábado y domingo, en hora de Chile. Se usa la fecha inicial de cada ventana; los horarios nocturnos y el resumen diario se conservan completos. En «Últimas horas» se filtra cada día calendario dentro del tramo.</p>
        {config.types.includes('bstocks_summary')&&<fieldset className="space-y-3 rounded-lg border border-cyan-700 p-3">
          <legend className="px-2 font-semibold">Resumen rápido de bStocks</legend>
          <label>Duración de cada bloque <select aria-label="Duración del bloque del resumen (horas)" className="ml-2 rounded border border-slate-700 bg-slate-950 p-2" value={config.summaryBlockHours??config.summaryHours?.[0]??4} onChange={e=>update('summaryBlockHours',Number(e.target.value))}>{summaryHours.map(hours=><option key={hours} value={hours}>{hours} {hours===1?'hora':'horas'}</option>)}</select></label>
          <p className="text-xs text-slate-400">Elige varios días o un rango de fechas en «Período general». Selecciona una única duración de 1 a 24 horas. Cada día se divide desde medianoche en bloques de esa duración: por ejemplo, 4h = 00–04, 04–08, 08–12, etc. Si la duración no divide las 24 horas, el último bloque del día es más corto y se marca como parcial. Si el período incluye hoy, llega hasta el último minuto cerrado y marca el bloque en curso como parcial. Una fila por bStock y bloque: apertura, máximo, mínimo, cierre, variaciones y volumen. Usa velas de 1 minuto y omite el detalle de cada vela. Reúne todos los días, bloques y activos que quepan en cada archivo, con un límite de 10 MiB por parte, según su tamaño real y sin cortar filas. «Separar reportes por símbolos» no se aplica a este resumen.</p>
          <button type="button" className={button} onClick={()=>setConfig(old=>({...old,types:['bstocks_summary'],summaryMode:'blocks',periodDays:old.periodDays==='4h'||old.periodDays==='16h'?5:old.periodDays}))}>Seleccionar solo el resumen rápido</button>
        </fieldset>}
        <h4 className="font-semibold text-sm">Período y horarios</h4>
        <div className="flex flex-wrap gap-3 items-center">
          <label>Período general <select className="bg-slate-950 border border-slate-700 rounded p-2 ml-2" value={config.periodDays} onChange={e=>update('periodDays',e.target.value==='custom'||e.target.value==='4h'||e.target.value==='16h'?e.target.value:Number(e.target.value) as 1|2|5|10|15|20|30)}>
            <option value="4h" disabled={config.types.includes('bstocks_daily')||config.types.includes('bstocks_summary')}>Últimas 4 horas</option>
            <option value="16h" disabled={config.types.includes('bstocks_daily')||config.types.includes('bstocks_summary')}>Últimas 16 horas</option>
            {[1,2,5,10,15,20,30].map(v=><option key={v} value={v}>{v===1?'Último día':`Últimos ${v} días`}</option>)}<option value="custom">Rango personalizado</option>
          </select></label>

        </div>
        {config.types.includes('bstocks')&&<label className="block">Intervalo OHLC del reporte general (segundos) <input type="number" min="1" max="86400" step="1" aria-label="Intervalo OHLC bStocks en segundos" className="ml-2 w-28 rounded border border-slate-700 bg-slate-950 p-2" value={Number.isNaN(config.bstocksIntervalSeconds)?'':config.bstocksIntervalSeconds??15} onChange={e=>update('bstocksIntervalSeconds',e.target.value===''?NaN:Number(e.target.value))}/><span className="mt-2 block text-xs text-slate-400">Predeterminado: 15 segundos. Cada fila resume apertura, máximo, mínimo, cierre y volumen del intervalo: 15 genera cuatro filas por minuto; 60 genera una. Puedes escribir otro valor entero entre 1 y 86400. Todos los intervalos se construyen con datos de 1 segundo para mostrar la primera aparición del máximo y del mínimo y cuál se registró primero. Si coinciden en el mismo segundo o faltan datos, el orden no se puede verificar.</span></label>}
        {config.types.includes('bstocks')&&config.periodDays!=='4h'&&config.periodDays!=='16h'&&<fieldset className="space-y-3 rounded-lg border border-slate-700 p-3">
          <legend className="px-2 font-semibold">Horarios del reporte general de bStocks</legend>
          {(config.bstocksTimeRanges??[]).map((range,index)=><div key={index} className="flex flex-wrap items-center gap-3">
            <label>Desde <input type="time" step="60" aria-label={`Hora inicial bStocks ${index+1}`} className="bg-slate-950 border border-slate-700 rounded p-2 ml-2" value={range.start} onChange={e=>update('bstocksTimeRanges',config.bstocksTimeRanges!.map((v,i)=>i===index?{...v,start:e.target.value}:v))}/></label>
            <label>Hasta <input type="time" step="60" aria-label={`Hora final bStocks ${index+1}`} className="bg-slate-950 border border-slate-700 rounded p-2 ml-2" value={range.end} onChange={e=>update('bstocksTimeRanges',config.bstocksTimeRanges!.map((v,i)=>i===index?{...v,end:e.target.value}:v))}/></label>
            {range.end&&range.start&&range.end<range.start&&<span className="text-xs text-cyan-300">Hasta el día siguiente</span>}
            <button type="button" className={button} aria-label={`Eliminar horario bStocks ${index+1}`} disabled={config.bstocksTimeRanges!.length===1} onClick={()=>update('bstocksTimeRanges',config.bstocksTimeRanges!.filter((_,i)=>i!==index))}>Eliminar</button>
          </div>)}
          <button type="button" className={button} onClick={()=>update('bstocksTimeRanges',[...config.bstocksTimeRanges??[],{start:'10:30',end:'12:00'}])}>Agregar horario</button>
          <p className="text-xs text-slate-400">Hora de Chile (America/Santiago). Se aplican todos los rangos a cada fecha inicial seleccionada por el filtro de días. Se incluyen ambos minutos: 10:30 a 12:00 incluye la vela de las 12:00. Si la hora final es menor que la inicial, termina al día siguiente: 10:30 a 10:29. En tramos en curso se incluye solo hasta la última vela disponible; los rangos superpuestos no duplican filas.</p>
        </fieldset>}
        {config.types.includes('bstocks')&&(config.periodDays==='4h'||config.periodDays==='16h')&&<p className="text-xs text-slate-400">Para elegir horarios del reporte general de bStocks, selecciona un período en días o un rango de fechas personalizado. «Últimas horas» mantiene su ventana continua.</p>}
        {config.types.some(type=>type!=='bstocks_summary')&&<p className="text-xs text-slate-500">«Últimas 4 horas» y «Últimas 16 horas» abarcan ventanas continuas hasta el último minuto cerrado. El reporte general usa el intervalo OHLC elegido; crypto usa velas de 1 minuto. Para obtener datos segundo a segundo, usa el reporte general con intervalo 1. Para bStocks y crypto, «Último día» es hoy en America/Santiago desde las 00:00 hasta la última vela disponible; «Últimos 2 días» incluye ayer completo y hoy en curso. El resumen diario abarca desde las 10:30 de la fecha elegida hasta las 10:29 del día siguiente, en America/Santiago. Antes de las 10:30, «Último día» usa la ventana iniciada ayer. El tramo actual se marca en curso y llega solo hasta la última vela disponible. En fechas personalizadas, cada fecha corresponde al inicio de una ventana.</p>}
        {config.periodDays==='custom'&&<div className="flex gap-3"><label>Fecha inicial <input type="date" className="bg-slate-950 border border-slate-700 rounded p-2 ml-2" value={config.start} onChange={e=>update('start',e.target.value)}/></label><label>Fecha final <input type="date" className="bg-slate-950 border border-slate-700 rounded p-2 ml-2" value={config.end} onChange={e=>update('end',e.target.value)}/></label></div>}
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"><h3 className="font-semibold">3. Activos</h3><label className="flex gap-2"><input type="checkbox" checked={config.allAssets} onChange={e=>update('allAssets',e.target.checked)}/>Usar todos los activos correspondientes al reporte</label>{!config.allAssets&&<><label className="block">Símbolos separados por coma o espacio<textarea className="mt-2 block min-h-24 w-full rounded border border-slate-700 bg-slate-950 p-3 font-mono" value={symbols} onChange={e=>updateSymbols(e.target.value)} placeholder="INTWBUSDT, CRCLBUSDT, BTCUSDT"/></label><label className="flex gap-2"><input type="checkbox" checked={config.separateBySymbol??false} disabled={running||summary.jointOnly} onChange={e=>update('separateBySymbol',e.target.checked)}/>Separar reportes por símbolos</label>{summary.jointOnly&&<p className="text-xs text-amber-300" data-testid="report-separation-explanation">{summary.explanation}</p>}<p className="text-xs text-slate-400">Genera los reportes seleccionados para cada símbolo en archivos separados, con el símbolo al inicio del nombre. Cada parte admite hasta 10 MiB de Markdown UTF-8, sin límite fijo de días; los cortes conservan el orden por activo y fecha. El resumen rápido reúne los activos y se divide con el mismo límite de tamaño. Se respeta el filtro de días de cada reporte. BTC y ETH también tendrán archivos propios cuando se incluyan. Puedes descargar todos juntos en un ZIP.</p></>}<div className="flex gap-5"><label><input type="checkbox" checked={config.includeBTC} onChange={e=>update('includeBTC',e.target.checked)}/> Incluir BTCUSDT cuando corresponda</label><label><input type="checkbox" checked={config.includeETH} onChange={e=>update('includeETH',e.target.checked)}/> Incluir ETHUSDT cuando corresponda</label></div><p className="text-xs text-slate-500">Catálogo bStocks: {catalog.assets.length} activos · {catalog.fallback?'copia local verificada':'actualizado desde Binance'}.</p></div>
    </fieldset>
    <div className="rounded-xl border border-slate-800 p-4 space-y-3">
      <h3 className="font-semibold">4. Destino</h3>
      <p className="text-sm text-slate-300">Carpeta de salida: <code className="break-all">{snapshot?.directory??'reportes_historicos/actual'}</code></p>
      <p className="text-xs text-slate-400">Al iniciar un nuevo lote se reemplazan los archivos del lote anterior en esta carpeta. Descarga primero los que quieras conservar. Cambiar los filtros no borra los archivos guardados. Si se cierra la aplicación local, lo terminado se conserva y lo pendiente se marca como interrumpido al volver.</p>
      <div data-testid="report-summary" className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300 space-y-1">
        <p className="font-medium text-slate-100">Resumen antes de generar</p>
        <p data-testid="report-summary-headline">{summary.headline}</p>
        <p data-testid="report-summary-details">{summary.details}</p>
        {summary.explanation&&<p data-testid="report-summary-separation" className="text-amber-300">{summary.explanation}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button ref={generateRef} type="button" className={`${button} border-cyan-500 text-cyan-200`} disabled={running||cancelling||starting||snapshot===null} title={snapshot===null?'Esperando leer el estado de la carpeta de reportes':undefined} onClick={requestGenerate}>{running?'Generando reporte...':'Generar reporte'}</button>
        {batch?.state==='running'&&<button type="button" className={button} disabled={cancelling||starting} onClick={cancel}>{cancelling?'Cancelando...':'Cancelar'}</button>}
        <button type="button" className={button} disabled={starting||cancelling} onClick={()=>setRetry(value=>value+1)}>Actualizar estado</button>
      </div>
      <div role="status" className="text-sm text-slate-300">{starting?'Preparando lote...':progress.message}{progressDetail&&` · ${progressDetail}`}</div>
      {progress.total>0&&<progress className="w-full" max={progress.total} value={progress.done}/>}
      {loadError&&<AsyncState variant="storage" compact detail={loadError} actionLabel="Volver a comprobar" onAction={()=>setRetry(value=>value+1)}/>}
      {error&&<p role="alert" className="text-rose-300">{error}</p>}
      {batch?.error&&<p className="text-amber-300">{batch.error}</p>}
    </div>
    {!!batch?.jobs.length&&<div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4" aria-label="Estado de los reportes" data-testid="report-batch">
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100">Estado del lote · {saved.length}/{batch.jobs.length} guardados</h3>
            <p className="text-slate-400" data-testid="report-batch-meta">Lote <code>{batch.id}</code> · creado {new Date(batch.createdAt).toLocaleString('es-CL')} · estado {batch.state} · avance {batch.progress.done}/{batch.progress.total} · {formatBytes(savedBytes)} guardados</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {saved.length>0&&<a role="button" className={button} href={reportDownloadUrl(batch.id)} download>Descargar todos (.zip)</a>}
            <button type="button" className={button} onClick={copyDiagnostic}>Copiar diagnóstico</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-slate-300">
          <label className="flex items-center gap-1"><input type="checkbox" checked={onlyErrors} onChange={e=>setOnlyErrors(e.target.checked)}/>Solo errores</label>
          <span>La tarea sigue en el servidor aunque cambies de módulo o recargues esta pestaña; las partes guardadas siguen disponibles.</span>
        </div>
        {diagnosticNotice&&<p role="status" data-testid="diagnostic-status" className="break-all text-slate-400">{diagnosticNotice}</p>}
      </div>
      <p className="text-xs text-slate-400">✓ Guardado significa archivo terminado en disco. La descarga individual y el ZIP leen esa carpeta e incluyen solo archivos guardados, incluso mientras sigue el lote. Las advertencias indican datos parciales o faltantes. Los archivos utilizables se listan primero.</p>
      {visibleJobs.length===0&&<p className="text-sm text-slate-400">Sin errores en este lote.</p>}
      {visibleJobs.map(job=><article key={job.id} data-report-state={job.state} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><strong>{job.title}</strong><p className="text-sm text-slate-400">{displayDate(job.start)} → {displayDate(job.end)}</p></div><span className={job.state==='saved'?'text-emerald-300':job.state==='error'?'text-rose-300':'text-slate-300'}>{reportStateLabels[job.state]}</span>{job.state==='saved'&&job.file&&<a role="button" className={button} href={reportDownloadUrl(batch.id,job.id)} download={job.file.name}>Descargar .md</a>}</div>
        {job.file&&<small className="block break-all text-slate-500">{job.file.name} · {(job.file.bytes/1048576).toFixed(2)} MiB</small>}
        {job.error&&<p className="text-sm text-rose-300">{job.error}</p>}
        {job.assets.some(asset=>asset.warning)&&<p className="text-xs text-amber-300">Revisar cobertura: hay advertencias en el estado por activo.</p>}
        <details><summary className="cursor-pointer text-xs text-slate-400">Estado por activo ({job.assets.length})</summary><ul className="mt-2 space-y-1 text-xs">{job.assets.map(asset=><li key={asset.symbol}>{asset.symbol} · {reportStateLabels[asset.state]}{asset.reason&&<span className="text-slate-400"> · {asset.reason}</span>}{asset.warning&&<span className="text-amber-300"> · {asset.warning}</span>}</li>)}</ul></details>
      </article>)}
    </div>}
  </section>
  {confirmOpen&&batch&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)closeConfirm();}}>
    <div role="dialog" aria-modal="true" aria-labelledby="replace-report-title" aria-describedby="replace-report-desc" className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-400/50 bg-slate-900 p-5 shadow-2xl">
      <h3 id="replace-report-title" className="text-lg font-semibold text-amber-200">Reemplazar archivos del lote anterior</h3>
      <p id="replace-report-desc" className="text-sm text-slate-300">Se reemplazarán {saved.length} {saved.length===1?'archivo':'archivos'} del lote del {displayDate(chileDate(batch.createdAt))} ({formatBytes(savedBytes)}). Descárgalos antes si quieres conservarlos.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <a role="button" className={button} href={reportDownloadUrl(batch.id)} download>Descargar ZIP</a>
        <button ref={backRef} type="button" className={button} onClick={closeConfirm}>Volver</button>
        <button type="button" className={`${button} border-amber-400 text-amber-200`} onClick={confirmReplaceAndGenerate}>Reemplazar y generar</button>
      </div>
    </div>
  </div>}
  </>;
}
