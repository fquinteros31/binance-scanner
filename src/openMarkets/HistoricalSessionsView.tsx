import { useEffect,useMemo,useState } from 'react';
import { initialCatalog } from '../bstocks/catalog';
import { historicalCandles } from '../historical/binance';
import { displayDate } from '../historical/time';
import { marketClient } from '../services/market';
import type { Candle } from '../utils/analysis';
import { SortableMarketTable,type MarketColumn } from './SortableMarketTable';
import { starColumn } from './starColumn';
import { historicalSelectionExplanation,historicalSessionWindows,type HistorySelection } from './historySessions';
import { evaluateSessionMetrics,type SessionMetrics } from './sessionMetrics';
import { meetsMinimumMovement,meetsMaximumDrop } from './minimumMovement';
import { accumulatedColumn,type AccumulatedSnapshot } from './accumulatedDays';
import { defaultBounceWindow,type BounceWindowConfig } from './bounceWindow';
import type { OpenMarketTab } from './useOpenMarketData';

type HistoricalRow={symbol:string;date:string;start:number;end:number;metrics?:SessionMetrics;count:number;error?:string;quality:string;source:string};
const qualityLabels:Record<string,string>={OK:'Completa', 'Datos parciales':'Parcial', 'Sin vela de inicio':'Sin vela de inicio', 'Sin velas':'Sin velas', Error:'Error'};
const catalog=initialCatalog();
const stockSymbols=catalog.assets.map(asset=>asset.symbol);
const stored=new Map<string,Candle[]>();
const pct=(n?:number)=>n===undefined?'—':`${n>=0?'+':''}${n.toFixed(2)}%`;
const price=(n?:number)=>n===undefined?'—':n.toLocaleString('en-US',{maximumFractionDigits:8});
const hour=(t?:number)=>t===undefined?'—':new Date(t).toLocaleString('es-CL',{timeZone:'America/Santiago',hour12:false,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});

export function HistoricalSessionsView({tab,selection,asia,now,pins,togglePin,minimumMovementPct,accumulated,bounceWindow=defaultBounceWindow,bounceMaximumDropPct=0}:{bounceMaximumDropPct?:number;bounceWindow?:BounceWindowConfig;tab:OpenMarketTab;selection:HistorySelection;asia:string[];now:number;pins:string[];togglePin:(symbol:string)=>void;minimumMovementPct:number;accumulated:AccumulatedSnapshot}){
  const [rows,setRows]=useState<HistoricalRow[]>([]),[progress,setProgress]=useState({done:0,total:0}),[error,setError]=useState(''),[snapshotNow,setSnapshotNow]=useState(now);
  const windows=useMemo(()=>historicalSessionWindows(tab,selection,snapshotNow,bounceWindow),[tab,selection,snapshotNow,bounceWindow.startTime,bounceWindow.endTime,bounceWindow.live]);
  useEffect(()=>{
    const controller=new AbortController();const signal=controller.signal;
    setRows([]);setProgress({done:0,total:0});setError('');
    void (async()=>{
      try{
        if(!windows.length)return;
        const allowed=await marketClient.symbols(signal);
        const symbols=(tab==='asia'?asia:tab==='crypto'?[...stockSymbols,'BTCUSDT','ETHUSDT']:stockSymbols).filter((symbol,index,array)=>array.indexOf(symbol)===index&&allowed.has(symbol));
        const jobs=windows.flatMap(window=>symbols.map(symbol=>({symbol,window})));
        if(signal.aborted)return;
        setProgress({done:0,total:jobs.length});
        let cursor=0,done=0;
        await Promise.all(Array.from({length:3},async()=>{
          while(cursor<jobs.length&&!signal.aborted){
            const {symbol,window}=jobs[cursor++];
            // The last open minute is excluded: its high/low/close can still change.
            const end=Math.min(window.end,Math.floor(Date.now()/60000)*60000-1);
            const key=`${symbol}:${window.start}:${end}`;
            try{
              const completed=end===window.end&&window.end<Date.now()-60000;
              const fromCache=completed&&stored.has(key);
              const bars=fromCache?stored.get(key)!:await historicalCandles(symbol,'1m',window.start,end,signal,undefined,completed?300000:0);
              if(signal.aborted)return;
              if(completed){stored.set(key,bars);if(stored.size>500)stored.delete(stored.keys().next().value!);}
              const last=bars.at(-1),completeStart=bars[0]?.time===window.start;
              const metrics=completeStart&&last?evaluateSessionMetrics(bars,last.close,window.start,end):undefined;
              const quality=!bars.length?'Sin velas':!completeStart?'Sin vela de inicio':bars.some((bar,index)=>index>0&&bar.time-bars[index-1].time>60000)?'Datos parciales':'OK';
              setRows(old=>[...old,{symbol,date:window.date,start:window.start,end,metrics,count:bars.length,quality,source:fromCache?'Caché local (Binance 1m)':'Binance Spot (velas 1m)'}]);
            }catch(cause){if(signal.aborted)return;setRows(old=>[...old,{symbol,date:window.date,start:window.start,end,count:0,error:cause instanceof Error?cause.message:'Consulta fallida',quality:'Error',source:'Binance Spot (velas 1m)'}]);}
            done++;if(done%5===0||done===jobs.length)setProgress({done,total:jobs.length});
          }
        }));
      }catch(cause){if(!signal.aborted)setError(cause instanceof Error?cause.message:'No se pudieron cargar las sesiones');}
    })();
    return()=>controller.abort();
  },[tab,selection,asia.join(','),windows.map(w=>`${w.start}:${w.end}`).join(',')]);
  const columns:MarketColumn<HistoricalRow>[]=[
    {key:'symbol',label:'Símbolo',value:r=>r.symbol,render:r=><a href={`https://www.binance.com/en/trade/${r.symbol.slice(0,-4)}_USDT?type=spot`} target="_blank" rel="noreferrer" className="font-semibold text-amber-200">{r.symbol}</a>},
    starColumn<HistoricalRow>(r=>r.symbol,pins,togglePin),
    {key:'date',label:'Fecha',value:r=>r.start,render:r=>displayDate(r.date)},
    {key:'startPrice',label:'Precio inicio',value:r=>r.metrics?.startPrice,render:r=>price(r.metrics?.startPrice)},
    {key:'lastPrice',label:'Precio cierre / último',value:r=>r.metrics?.currentPrice,render:r=>price(r.metrics?.currentPrice)},
    {key:'change',label:'Cambio %',value:r=>r.metrics?.changePct,render:r=>pct(r.metrics?.changePct)},
    accumulatedColumn<HistoricalRow>(r=>r.symbol,accumulated),
    {key:'high',label:'Máx subida %',value:r=>r.metrics?.highPct,render:r=>pct(r.metrics?.highPct)},
    {key:'low',label:'Máx caída %',value:r=>r.metrics?.lowPct,render:r=>pct(r.metrics?.lowPct)},
    {key:'recovery',label:'Desde mínimo %',value:r=>r.metrics?.recoveryPct,render:r=>pct(r.metrics?.recoveryPct)},
    {key:'lowTime',label:'Hora mínimo',value:r=>r.metrics?.lowTime,render:r=>hour(r.metrics?.lowTime)},
    {key:'highTime',label:'Hora máximo',value:r=>r.metrics?.highTime,render:r=>hour(r.metrics?.highTime)},
    {key:'candles',label:'Velas 1m',value:r=>r.count,render:r=>r.error?'Error':r.count},
    {key:'source',label:'Fuente',value:r=>r.source,render:r=>r.source},
    {key:'quality',label:'Calidad',value:r=>r.quality,render:r=>qualityLabels[r.quality]??r.quality},
  ];
  const invalidExplanation=historicalSelectionExplanation(tab,selection,snapshotNow,bounceWindow);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400"><span>Consulta histórica · velas de 1 minuto · sin alertas antiguas</span><button className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 hover:border-amber-400" onClick={()=>setSnapshotNow(Date.now())}>Actualizar</button><span role="status">Cargados {progress.done}/{progress.total}</span></div>
    <div className="flex flex-wrap gap-2 text-xs">{windows.map(window=><span key={window.start} className="rounded border border-slate-700 bg-slate-900 px-2 py-1">{displayDate(window.date)}: {hour(window.start)} → {hour(window.end)}</span>)}</div>
    {selection.startsWith('date:')&&!windows.length&&<p role="status" className="text-xs text-slate-500" data-testid="history-date-explanation">{invalidExplanation ?? 'Selecciona una fecha válida cuya hora de inicio ya haya pasado en Chile.'}</p>}
    {selection==='range4'&&windows.length<5&&<p className="text-xs text-slate-500">La sesión de hoy aún no comienza; aparecerá cuando llegue su hora de inicio.</p>}
    {error&&<p role="alert" className="text-xs text-rose-300">{error}</p>}
    <SortableMarketTable name="Sesiones anteriores" rows={rows.filter(row=>(tab!=='bounce'||meetsMaximumDrop(row.metrics,bounceMaximumDropPct))&&(pins.includes(row.symbol)||meetsMinimumMovement(row.metrics,minimumMovementPct)))} columns={columns} rowKey={r=>`${r.symbol}:${r.start}`} summaryKeys={['symbol','star','date','change']} exportContext={[`Movimiento mínimo mostrado: ${minimumMovementPct}%.`,...(tab==='bounce'&&bounceMaximumDropPct<0?[`Caída máxima desde OPEN: ${bounceMaximumDropPct}% o una caída mayor.`]:[])]} defaultCompare={(a,b)=>b.start-a.start||a.symbol.localeCompare(b.symbol)}/>
    {rows.some(r=>r.error)&&<p className="text-xs text-rose-300">Algunas consultas fallaron; vuelve a actualizar para reintentarlas.</p>}
  </div>;
}
