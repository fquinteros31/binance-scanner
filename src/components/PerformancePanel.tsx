import { useEffect,useState,useSyncExternalStore } from 'react';
import { marketClient } from '../services/market';
import type { DurationSummary } from '../services/performanceMetrics';
import { quoteStore } from '../services/quoteStore';

export function PerformancePanel(){
  const [open,setOpen]=useState(false),[stats,setStats]=useState(()=>marketClient.metrics.snapshot());
  const [storage,setStorage]=useState<number|undefined>();
  const [confirmClear,setConfirmClear]=useState(false),[clearNotice,setClearNotice]=useState('');
  const storeStatus=useSyncExternalStore(marketClient.storage.subscribe,marketClient.storage.getStatus,marketClient.storage.getStatus);
  useEffect(()=>{
    if(!open)return;
    const update=()=>setStats(marketClient.metrics.snapshot());update();
    const timer=setInterval(update,2000);
    void navigator.storage?.estimate().then(value=>setStorage(value.usage)).catch(()=>{});
    return()=>clearInterval(timer);
  },[open]);
  const heap=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize;
  const mb=(value:number)=>`${(value/1048576).toFixed(2)} MB`;
  const tickers=quoteStore.getSnapshot().timings;
  const oldestAt=tickers.size?Math.min(...[...tickers.values()].map(value=>value.eventAt)):undefined;
  const oldestAge=oldestAt===undefined?undefined:Math.max(0,marketClient.now()-oldestAt);
  const age=(value:number|undefined)=>value===undefined?'—':value<60000?`${(value/1000).toFixed(0)} s`:`${(value/60000).toFixed(1)} min`;
  const familyText=Object.entries(stats.byFamily).map(([family,count])=>`${family}: ${count}`).join(' · ')||'—';
  const familyDurationText=(Object.entries(stats.requestDurations) as Array<[string,DurationSummary]>).map(([family,duration])=>`${family} p95 ${duration.p95Ms.toFixed(0)} ms · media ${duration.averageMs.toFixed(0)} ms`).join(' · ')||'—';
  const errorText=Object.entries(stats.errorsByType).map(([kind,count])=>`${kind}: ${count}`).join(' · ')||'0';
  const cycleText=(Object.entries(stats.cycles) as Array<[string,DurationSummary]>).map(([family,duration])=>`${family} p95 ${duration.p95Ms.toFixed(0)} ms · última ${duration.lastMs.toFixed(0)} ms`).join(' · ')||'—';
  return <div>
    <button className="rounded-lg border border-slate-600 px-3 py-2 text-xs text-slate-300" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>Rendimiento</button>
    {open&&<section aria-label="Rendimiento de la aplicación" className="absolute right-3 z-50 mt-2 max-w-sm rounded-xl border border-slate-600 bg-slate-950 p-4 text-xs shadow-xl">
      <div className="mb-3 flex items-center justify-between gap-6"><strong>Rendimiento de esta pestaña</strong><button aria-label="Cerrar rendimiento" onClick={()=>setOpen(false)}>Cerrar</button></div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        <dt>Solicitudes / último minuto</dt><dd>{stats.requestsPerMinute}</dd>
        <dt>Solicitudes totales</dt><dd>{stats.requests}</dd>
        <dt>Consultas físicas por familia</dt><dd className="break-words">{familyText}</dd>
        <dt>Duración por familia</dt><dd className="break-words">{familyDurationText}</dd>
        <dt>Datos REST recibidos</dt><dd>{mb(stats.bytes)}</dd>
        <dt>Tiempo medio de consulta</dt><dd>{stats.averageRequestMs.toFixed(0)} ms</dd>
        <dt>En curso / en espera</dt><dd>{stats.active} / {stats.queued}</dd>
        <dt>Espera en cola media / p95 / máx</dt><dd>{stats.averageQueueWaitMs.toFixed(0)} / {stats.queueWaitP95Ms.toFixed(0)} / {stats.queueWaitMaxMs.toFixed(0)} ms</dd>
        <dt>Aciertos de caché HTTP</dt><dd>{stats.cacheHits}</dd>
        <dt>Descargas simultáneas compartidas</dt><dd>{stats.sharedRequests}</dd>
        <dt>Aciertos de memoria / disco (velas)</dt><dd>{stats.memoryHits} / {stats.diskHits}</dd>
        <dt>Velas reutilizadas en rangos</dt><dd>{stats.candleHits}</dd>
        <dt>Velas recuperadas del guardado local</dt><dd>{stats.restoredCandles}</dd>
        <dt>Velas guardadas en disco</dt><dd>{stats.storedCandles}</dd>
        <dt>Series / velas en memoria</dt><dd>{stats.series} / {marketClient.candleCache.size}</dd>
        <dt>Cálculos / resultados reutilizados</dt><dd>{stats.calculations} / {stats.reusedCalculations}</dd>
        <dt>Errores de consulta / guardado</dt><dd>{stats.failures} / {stats.storageErrors}</dd>
        <dt>Errores por tipo</dt><dd className="break-words">{errorText}</dd>
        <dt>Abortos voluntarios</dt><dd>{stats.aborted}</dd>
        <dt>Duración de ciclo</dt><dd className="break-words">{cycleText}</dd>
        <dt>Dato más antiguo</dt><dd>{age(oldestAge)}</dd>
        {heap!==undefined&&<><dt>Memoria JS informada por el navegador</dt><dd>{mb(heap)}</dd></>}
        {storage!==undefined&&<><dt>Almacenamiento de este sitio</dt><dd>{mb(storage)}</dd></>}
      </dl>
      {!storeStatus.available && <p role="status" data-testid="local-cache-unavailable" className="mt-3 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-amber-200">Caché local no disponible. El análisis continúa en memoria y las velas se vuelven a consultar a Binance.</p>}
      <div className="mt-3 space-y-2">
        {!confirmClear
          ? <button type="button" className="rounded-lg border border-slate-600 px-3 py-1.5 text-slate-200" onClick={()=>{setConfirmClear(true);setClearNotice('');}}>Borrar solo caché de velas</button>
          : <div role="alert" className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-amber-100">
              <p>¿Borrar {stats.storedCandles} velas guardadas en la caché local del navegador? No borra estrellas, horarios, diario, alertas ni archivos.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="rounded-lg border border-amber-400 px-3 py-1.5" onClick={async()=>{const ok=await marketClient.storage.clear();if(ok)marketClient.releaseHistoryData();setClearNotice(ok?'Caché de velas borrada.':'No se pudo borrar la caché local.');setConfirmClear(false);setStats(marketClient.metrics.snapshot());}}>Confirmar borrado de caché</button>
                <button type="button" className="rounded-lg border border-slate-600 px-3 py-1.5 text-slate-200" onClick={()=>setConfirmClear(false)}>Cancelar</button>
              </div>
            </div>}
        {clearNotice && <p role="status" className="text-slate-300">{clearNotice}</p>}
      </div>
      <p className="mt-3 text-slate-400">Contadores desde esta apertura. La transferencia corresponde al JSON REST sin comprimir; no incluye WebSocket. El almacenamiento del sitio incluye reportes y otras preferencias. Las duraciones usan performance.now() y conservan las últimas 200 muestras por familia.</p>
      <p className="mt-2 text-slate-400">Los límites de REST son independientes por pestaña y por worker: esta pestaña no comparte ni coordina su pausa con el worker de reportes.</p>
    </section>}
  </div>;
}
