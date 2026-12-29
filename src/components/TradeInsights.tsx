import { useRef, useState, useSyncExternalStore } from 'react';
import { tradeJournal, netReturn, journalStats } from '../utils/tradeJournal';
import { formatPrice } from '../utils/binance';
import { downloadVisibleTable } from '../utils/tableMarkdown';
export const useJournal=()=>useSyncExternalStore(tradeJournal.subscribe,tradeJournal.snapshot);
const pct=(v?:number)=>v===undefined?'—':`${v>=0?'+':''}${v.toFixed(2)}%`;
export function SignalTiming({scope,symbol,now}:{scope:string;symbol:string;now:number}){
  useJournal();const e=tradeJournal.episodes.get(`${scope}:${symbol}`);
  if(!e)return <span className="text-slate-500">0/100 · Sin señal reciente</span>;
  const seconds=Math.max(0,Math.floor((now-e.since)/1000));
  return <div className="min-w-32 text-xs"><strong>{e.score}/100 · {e.kind}</strong><span className="block">observada hace {seconds<60?`${seconds} s`:`${Math.floor(seconds/60)} min`}</span>{now-e.lastSeen>30000&&<small className="block text-slate-500">Última señal observada</small>}{e.warning&&e.warningAt&&now-e.warningAt<120000&&<strong className="block text-rose-300">{e.warning}</strong>}</div>;
}
export function LiquidityBadge({volume,spread}:{volume?:number;spread?:number}){
  const thin=volume!==undefined&&volume<500000,wide=spread!==undefined&&spread>.3;
  return <div className={`min-w-28 text-xs ${thin||wide?'text-amber-300':'text-slate-400'}`} title="Volumen 24 h menor a 500.000 USDT o spread mayor a 0,30%. No mide profundidad ni deslizamiento.">{wide?'Spread alto':thin?'Volumen bajo':'Revisar ejecución'}<small className="block">Spread {spread===undefined?'no verificado':`${spread.toFixed(3)}%`}</small><small className="block">Vol. 24h {volume===undefined?'pendiente':`${Math.round(volume).toLocaleString('es-CL')} USDT`}</small></div>;
}
export function PositionCell({symbol,price,at,now}:{symbol:string;price:number;at:number;now:number}){
  useJournal();const p=tradeJournal.positions[symbol];const [editing,setEditing]=useState(false),[draft,setDraft]=useState(''),[inputError,setInputError]=useState(false);
  const fresh=price>0&&now-at<=30000;
  return <div className="min-w-40 text-xs"><button className="text-cyan-200 underline" onClick={()=>{setDraft(p?String(p.price):'');setInputError(false);setEditing(true);}}>{p?`Compra ${formatPrice(p.price)}`:'Registrar compra'}</button>{p&&<><div>Neto estimado {price>0?pct(netReturn(p.price,price,p.fee)):'cotización pendiente'}</div><small className="block">Máx. observado {p.high>0?formatPrice(p.high):'pendiente'}</small><small className="block">Retroceso {price>0&&p.high>0?pct((price/p.high-1)*100):'—'}</small><small className="block text-slate-500">Desde registro · comisión {p.fee}% por lado</small>{!fresh&&<small className="block text-amber-300">Última cotización disponible</small>}</>}{editing&&<div role="dialog" aria-modal="true" onKeyDown={e=>{if(e.key==='Escape')setEditing(false);}} aria-label={`Compra real ${symbol}`} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center"><form className="bg-slate-900 p-5 rounded-xl space-y-3" onSubmit={e=>{e.preventDefault();const n=Number(draft.replace(',','.'));if(Number.isFinite(n)&&n>0){tradeJournal.setPosition(symbol,n,Date.now(),fresh?price:undefined);setEditing(false);}else setInputError(true);}}><strong>{symbol}: precio real de compra</strong><input autoFocus required aria-label="Precio real de compra" className="block bg-slate-800 p-2" inputMode="decimal" value={draft} onChange={e=>{setDraft(e.target.value);setInputError(false);}}/>{inputError&&<p role="alert">Ingresa un precio mayor que cero.</p>}<p className="max-w-sm text-slate-400">Editar inicia un nuevo seguimiento del máximo desde ahora. No envía órdenes.</p><div className="flex gap-4"><button type="submit">Guardar</button><button type="button" onClick={()=>setEditing(false)}>Cancelar</button>{p&&<button type="button" onClick={()=>{tradeJournal.setPosition(symbol,undefined,Date.now());setEditing(false);}}>Quitar compra</button>}</div></form></div>}</div>;
}
export function SignalResults(){
  useJournal();const [open,setOpen]=useState(false),[confirmClear,setConfirmClear]=useState(false),tableRef=useRef<HTMLTableElement>(null);
  const records=tradeJournal.records,stats=journalStats(records);
  const time=(at?:number)=>at===undefined?'-':new Date(at).toLocaleString('es-CL');
  const exportRecords=()=>{
    const payload={version:1,exportedAt:new Date().toISOString(),feePerSide:tradeJournal.fee,stats,records};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=`historial_senales_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return <section className="border border-slate-700 rounded-xl p-3 text-xs">
    <button onClick={()=>setOpen(!open)} className="text-cyan-200">{open?'Ocultar':'Ver'} resultados de señales ({records.length})</button>
    {open&&<div className="space-y-3 mt-3">
      <label>Comisión del diario por lado para nuevos registros (%) <input aria-label="Comisión registro de señales" type="number" min="0" max="2" step="0.01" className="bg-slate-800 w-20 p-1" value={tradeJournal.fee} onChange={e=>tradeJournal.setFee(+e.target.value)}/></label>
      <p>Registro local de hasta 500 señales observadas. Rentabilidad hipotética neta a 5/15/30/60 min; no son operaciones ni incluyen deslizamiento. Captura dentro de 30 s del plazo. Sin cotización: «sin muestra». Máximos y mínimos solo de precios recibidos mientras la aplicación está abierta. La comisión del diario es independiente del coste del simulador.</p>
      <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-2 space-y-1" data-testid="journal-stats">
        <p><strong>Muestra:</strong> {stats.samples} resultados con cotización en {stats.records} registros · Aciertos: {stats.positiveSamples} · Fallos: {stats.negativeSamples}</p>
        <p><strong>Episodios:</strong> {stats.completeEpisodes} completos · {stats.pendingEpisodes} pendientes · {stats.interruptedEpisodes} interrumpidos (excluidos de aciertos/fallos)</p>
        <p><strong>Período observado:</strong> {time(stats.observedFrom)} → {time(stats.observedTo)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded border border-cyan-700 px-3 py-1 text-cyan-200" onClick={()=>downloadVisibleTable(tableRef.current,'Resultados de señales','tabla_resultados_senales')}>Descargar .md tabla</button>
        <button type="button" className="rounded border border-slate-600 px-3 py-1 text-slate-200" disabled={!records.length} onClick={exportRecords}>Exportar registros locales</button>
        {!confirmClear
          ? <button type="button" className="rounded border border-rose-700 px-3 py-1 text-rose-200" disabled={!records.length} onClick={()=>setConfirmClear(true)}>Limpiar historial</button>
          : <span role="alert" className="flex flex-wrap items-center gap-2 text-rose-200">¿Borrar los {records.length} registros locales? No se puede deshacer.
              <button type="button" className="rounded border border-rose-500 px-3 py-1" onClick={()=>{tradeJournal.clearHistory();setConfirmClear(false);}}>Confirmar limpieza</button>
              <button type="button" className="rounded border border-slate-600 px-3 py-1 text-slate-200" onClick={()=>setConfirmClear(false)}>Cancelar</button>
            </span>}
      </div>
      <table ref={tableRef} className="w-full text-left"><thead><tr>{['Fecha / módulo','Moneda / señal','Puntos / período','Precio inicial','5m','15m','30m','60m','Máx. / mín. observado'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{records.map(r=><tr key={r.id} className="border-t border-slate-800"><td className="p-2">{new Date(r.at).toLocaleString('es-CL')}<small className="block">{r.scope}</small></td><td>{r.symbol}<small className="block">{r.kind}</small></td><td>{r.score??'-'} / {r.period??'-'}</td><td>{formatPrice(r.price)}</td>{[5,15,30,60].map(m=><td key={m} title={r.outcomes[m]?new Date(r.outcomes[m].at).toLocaleTimeString('es-CL'):''}>{r.outcomes[m]?r.outcomes[m].net===undefined?'sin muestra':pct(r.outcomes[m].net):'pendiente'}</td>)}<td>{pct(netReturn(r.price,r.high,r.fee))} / {pct(netReturn(r.price,r.lowObserved,r.fee))}{r.gap&&<small className="block text-amber-300">Cobertura parcial · no cuenta como acierto/fallo</small>}</td></tr>)}</tbody></table>
    </div>}
  </section>;
}
