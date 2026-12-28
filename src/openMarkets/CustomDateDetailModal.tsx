import { useEffect,useMemo,useRef,useState } from 'react';
import { historicalCandles } from '../historical/binance';
import { chileTime,displayDate } from '../historical/time';
import type { Candle } from '../utils/analysis';
import type { CustomDay,CustomWindow } from './customDate';

const chartCache=new Map<string,Candle[]>();
const pct=(n?:number)=>n===undefined||!Number.isFinite(n)?'—':`${n>=0?'+':''}${n.toFixed(2)}%`;
const price=(n?:number)=>n===undefined?'—':n.toLocaleString('en-US',{maximumFractionDigits:8});
const stamp=(n?:number,seconds=false)=>n===undefined?'—':new Date(n).toLocaleString('es-CL',{timeZone:'America/Santiago',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit' as const}:{}),hour12:false});
const order=(day:CustomDay)=>day.extremeOrder==='MIN_THEN_MAX'?'Primero mínimo → después máximo':day.extremeOrder==='MAX_THEN_MIN'?'Primero máximo → después mínimo':day.extremeOrder==='SAME_MINUTE'?'Máximo y mínimo en la misma vela: orden desconocido':'Orden no disponible';

function MinuteCandles({bars,window,end,focused,onFocus}:{bars:Candle[];window:CustomWindow;end:number;focused?:Candle;onFocus:(bar:Candle)=>void}){
  const step=window.resolution==='1s'?1000:60000,context=window.resolution==='1s'?60000:3600000,from=window.start-context,to=end+step;
  const width=Math.max(960,globalThis.innerWidth-100,Math.ceil((to-from)/step)*3),height=Math.max(420,Math.min(700,Math.floor(globalThis.innerHeight*.58))),left=60,right=18,top=20,bottom=76,plotWidth=width-left-right,plotHeight=height-top-bottom;
  const low=Math.min(...bars.map(bar=>bar.low)),high=Math.max(...bars.map(bar=>bar.high));
  const margin=Math.max((high-low)*.06,high*.0001),yLow=low-margin,yHigh=high+margin;
  const x=(at:number)=>left+(at-from)/(to-from)*plotWidth,y=(value:number)=>top+(yHigh-value)/(yHigh-yLow)*plotHeight;
  const tickStep=window.resolution==='1s'?60000:3600000;
  const ticks=Array.from({length:Math.floor((to-from)/tickStep)+2},(_,index)=>Math.ceil(from/tickStep)*tickStep+index*tickStep).filter(at=>at>=from&&at<=to);
  const bodyWidth=Math.max(1.5,Math.min(4,plotWidth/((to-from)/step)*.75));
  const rangeStart=Math.max(from,Math.min(window.start,to)),rangeEnd=Math.max(from,Math.min(window.end+1,to));
  const rangeVisible=rangeEnd>rangeStart;
  return <div className="overflow-x-auto rounded-lg border border-slate-700 bg-slate-950" aria-label={`Gráfico de velas de ${window.resolution==='1s'?'un segundo':'un minuto'}`}>
    <svg width={width} height={height} role="img" aria-label={`Velas de ${window.resolution==='1s'?'un segundo':'un minuto'} y contexto alrededor del horario seleccionado`}>
      {[0,1,2,3,4].map(index=>{const value=yHigh-(yHigh-yLow)*index/4,at=y(value);return <g key={index}><line x1={left} y1={at} x2={width-right} y2={at} stroke="#334155" strokeDasharray="3 5"/><text x={left-6} y={at+4} textAnchor="end" fontSize="11" fill="#94a3b8">{price(value)}</text></g>;})}
      {ticks.map(at=><g key={at}><line x1={x(at)} y1={top} x2={x(at)} y2={height-bottom} stroke="#334155" strokeDasharray="2 6"/><text x={x(at)} y={height-55} textAnchor="middle" fontSize="11" fill="#94a3b8">{stamp(at)}</text></g>)}
      {bars.map(bar=>{const color=bar.close>=bar.open?'#34d399':'#fb7185',center=x(bar.time+step/2);return <g key={bar.time} onClick={()=>onFocus(bar)} className="cursor-pointer"><line x1={center} y1={y(bar.high)} x2={center} y2={y(bar.low)} stroke={color} strokeWidth="1"/><rect x={center-bodyWidth/2} y={Math.min(y(bar.open),y(bar.close))} width={bodyWidth} height={Math.max(1,Math.abs(y(bar.open)-y(bar.close)))} fill={color}/><rect x={center-Math.max(3,bodyWidth)/2} y={top} width={Math.max(3,bodyWidth)} height={plotHeight} fill="transparent"/><title>{stamp(bar.time,window.resolution==='1s')} · O {price(bar.open)} · H {price(bar.high)} · L {price(bar.low)} · C {price(bar.close)}</title></g>;})}
      {focused&&<circle cx={x(focused.time+step/2)} cy={y(focused.close)} r="5" fill="none" stroke="#fbbf24" strokeWidth="2"/>}
      {rangeVisible&&<><line x1={x(rangeStart)} y1={height-39} x2={x(rangeEnd)} y2={height-39} stroke="#fbbf24" strokeWidth="6" strokeLinecap="round"/>{x(rangeEnd)-x(rangeStart)>=180?<><text x={x(rangeStart)} y={height-12} textAnchor="start" fontSize="12" fill="#fbbf24">Inicio {chileTime(window.start,window.resolution==='1s')}</text><text x={x(rangeEnd)} y={height-12} textAnchor="end" fontSize="12" fill="#fbbf24">Fin {chileTime(window.resolution==='1s'?window.end+1:window.end,window.resolution==='1s')}</text></>:<text x={x(rangeStart)} y={height-12} textAnchor="start" fontSize="12" fill="#fbbf24">Intervalo {chileTime(window.start,window.resolution==='1s')}–{chileTime(window.resolution==='1s'?window.end+1:window.end,window.resolution==='1s')}</text>}</>}
    </svg>
  </div>;
}

export function CustomDateDetailModal({symbol,day,window,snapshotAt,onClose}:{symbol:string;day:CustomDay;window:CustomWindow;snapshotAt:number;onClose:()=>void}){
  const [bars,setBars]=useState<Candle[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[focused,setFocused]=useState<Candle|undefined>();
  const closeRef=useRef<HTMLButtonElement>(null);
  const resolution=window.resolution??'1m',step=resolution==='1s'?1000:60000,context=resolution==='1s'?60000:3600000;
  const end=Math.min(window.end+context,Math.floor(snapshotAt/step)*step-1),start=window.start-context;
  const key=`${symbol}:${start}:${end}`;
  useEffect(()=>{closeRef.current?.focus();const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};globalThis.addEventListener('keydown',onKey);return()=>globalThis.removeEventListener('keydown',onKey);},[onClose]);
  useEffect(()=>{
    const controller=new AbortController();setFocused(undefined);setError('');
    const cached=chartCache.get(key);
    if(cached){setBars(cached);setLoading(false);return()=>controller.abort();}
    if(end<start){setBars([]);setLoading(false);return()=>controller.abort();}
    setBars([]);setLoading(true);
    void historicalCandles(symbol,resolution,start,end,controller.signal,undefined,300000).then(next=>{
      if(controller.signal.aborted)return;
      chartCache.set(key,next);if(chartCache.size>30)chartCache.delete(chartCache.keys().next().value!);
      setBars(next);setLoading(false);
    }).catch(cause=>{if(!controller.signal.aborted){setError(cause instanceof Error?cause.message:'No se pudieron cargar las velas');setLoading(false);}});
    return()=>controller.abort();
  },[key,symbol,start,end]);
  const selectedBars=useMemo(()=>bars.filter(bar=>bar.time>=window.start&&bar.time<=window.end),[bars,window.start,window.end]);
  return <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-1 sm:p-2" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div role="dialog" aria-modal="true" aria-label={`Detalle ${symbol} ${displayDate(day.date)}`} className="h-[97vh] w-[98vw] max-w-none overflow-y-auto rounded-2xl border border-amber-500/40 bg-slate-900 p-3 text-sm shadow-2xl sm:p-5">
      <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-semibold text-amber-200">{symbol} · {displayDate(day.date)}</h3><p className="text-xs text-slate-400">Horario elegido: {stamp(window.start,resolution==='1s')} → {stamp(resolution==='1s'?window.end+1:window.end,resolution==='1s')}{resolution==='1s'?' (fin exclusivo)':''} · America/Santiago</p></div><button ref={closeRef} className="rounded border border-slate-700 px-3 py-1 hover:border-amber-400" onClick={onClose} aria-label="Cerrar detalle">Cerrar ×</button></div>
      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div><span className="text-slate-400">Resultado</span><strong className="block">{pct(day.changePct)} · {price(day.startPrice)} → {price(day.endPrice)}</strong></div>
        <div><span className="text-slate-400">Máxima caída desde inicio</span><strong className="block text-rose-300">{pct(day.lowPct)} · {price(day.lowPrice)}</strong><small>{stamp(day.lowTime,resolution==='1s')}</small></div>
        <div><span className="text-slate-400">Máxima subida desde inicio</span><strong className="block text-emerald-300">{pct(day.highPct)} · {price(day.highPrice)}</strong><small>{stamp(day.highTime,resolution==='1s')}</small></div>
        <div><span className="text-slate-400">Desde el mínimo hasta el cierre</span><strong className="block">{pct(day.recoveryPct)}</strong><small>{day.recoveredDropSharePct===undefined?'Sin caída bajo el inicio':`${pct(day.recoveredDropSharePct)} de la caída inicial recuperada`}</small></div>
      </div>
      <p className="mt-3 text-xs text-slate-300">{order(day)} · Datos: {day.quality} · Velas del horario: {selectedBars.length}. Si ambos extremos están en la misma vela de {resolution==='1s'?'1 segundo':'1 minuto'}, no se conoce su orden intravela.</p>
      <p className="mt-3 text-xs text-slate-400">Velas {resolution} · barra amarilla bajo el eje de horas = horario elegido · {resolution==='1s'?'un minuto':'una hora'} de contexto a cada lado cuando hay datos. Pulsa una vela para ver sus precios.{end<window.end+context?' El contexto posterior sigue en curso y se muestra solo hasta la última vela cerrada.':''}</p>
      <div className="mt-2">{loading?<p className="p-6 text-slate-400">Cargando velas al abrir el detalle…</p>:error?<p role="alert" className="p-6 text-rose-300">{error}</p>:bars.length?<MinuteCandles bars={bars} window={window} end={end} focused={focused} onFocus={setFocused}/>:<p className="p-6 text-slate-400">No hay velas disponibles para este intervalo.</p>}</div>
      {focused&&<p className="mt-2 text-xs text-amber-200">{stamp(focused.time,resolution==='1s')} · Open {price(focused.open)} · Máx {price(focused.high)} · Mín {price(focused.low)} · Cierre {price(focused.close)} · Volumen {focused.volume.toFixed(4)}</p>}
    </div>
  </div>;
}
