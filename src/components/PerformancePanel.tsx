import { useEffect,useState } from 'react';
import { marketClient } from '../services/market';

export function PerformancePanel(){
  const [open,setOpen]=useState(false),[stats,setStats]=useState(()=>marketClient.metrics.snapshot());
  const [storage,setStorage]=useState<number|undefined>();
  useEffect(()=>{
    if(!open)return;
    const update=()=>setStats(marketClient.metrics.snapshot());update();
    const timer=setInterval(update,2000);
    void navigator.storage?.estimate().then(value=>setStorage(value.usage)).catch(()=>{});
    return()=>clearInterval(timer);
  },[open]);
  const heap=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize;
  const mb=(value:number)=>`${(value/1048576).toFixed(2)} MB`;
  return <div>
    <button className="rounded-lg border border-slate-600 px-3 py-2 text-xs text-slate-300" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>Rendimiento</button>
    {open&&<section aria-label="Rendimiento de la aplicación" className="absolute right-3 z-50 mt-2 max-w-sm rounded-xl border border-slate-600 bg-slate-950 p-4 text-xs shadow-xl">
      <div className="mb-3 flex items-center justify-between gap-6"><strong>Rendimiento de esta pestaña</strong><button aria-label="Cerrar rendimiento" onClick={()=>setOpen(false)}>Cerrar</button></div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        <dt>Solicitudes / último minuto</dt><dd>{stats.requestsPerMinute}</dd>
        <dt>Solicitudes totales</dt><dd>{stats.requests}</dd>
        <dt>Datos REST recibidos</dt><dd>{mb(stats.bytes)}</dd>
        <dt>Tiempo medio de consulta</dt><dd>{stats.averageRequestMs.toFixed(0)} ms</dd>
        <dt>En curso / en espera</dt><dd>{stats.active} / {stats.queued}</dd>
        <dt>Aciertos de caché HTTP</dt><dd>{stats.cacheHits}</dd>
        <dt>Descargas simultáneas compartidas</dt><dd>{stats.sharedRequests}</dd>
        <dt>Velas reutilizadas en rangos</dt><dd>{stats.candleHits}</dd>
        <dt>Velas recuperadas del guardado local</dt><dd>{stats.restoredCandles}</dd>
        <dt>Velas guardadas en disco</dt><dd>{stats.storedCandles}</dd>
        <dt>Velas en memoria</dt><dd>{marketClient.candleCache.size}</dd>
        <dt>Cálculos / resultados reutilizados</dt><dd>{stats.calculations} / {stats.reusedCalculations}</dd>
        <dt>Errores de consulta / guardado</dt><dd>{stats.failures} / {stats.storageErrors}</dd>
        {heap!==undefined&&<><dt>Memoria JS informada por el navegador</dt><dd>{mb(heap)}</dd></>}
        {storage!==undefined&&<><dt>Almacenamiento de este sitio</dt><dd>{mb(storage)}</dd></>}
      </dl>
      <p className="mt-3 text-slate-400">Contadores desde esta apertura. La transferencia corresponde al JSON REST sin comprimir; no incluye WebSocket. El almacenamiento del sitio incluye reportes y otras preferencias.</p>
      <p className="mt-2 text-slate-400">Los límites de REST son independientes por pestaña y por worker: esta pestaña no comparte ni coordina su pausa con el worker de reportes.</p>
    </section>}
  </div>;
}
