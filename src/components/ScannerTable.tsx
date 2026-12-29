import { PriceRangeCell } from './PriceRangeCell';
import type { RangePeriod } from '../utils/priceRange';
import { SignalTiming, LiquidityBadge } from './TradeInsights';
import { RecoveryBadge } from './RecoveryBadge';
import { LastDropCell } from './LastDropCell';
import { LowCell } from './LowColumns';
import type { LowPeriod } from '../utils/rollingLows';
import React from 'react';
import { RecentLowBadge } from './RecentLowBadge';
import { MomentumBadge } from './MomentumBadge';
import type { ProcessedCoin, ScannerModule, DropMetric, BottomTimeframe } from '../types';
import { formatPrice, formatVolume, getBinanceTradeUrl } from '../utils/binance';
import { formatPercent, metricFields, metricLabels, signalForCoin } from '../utils/scanner';
import { matchingLows } from '../utils/analysis';
import { displayPlanFor as entryPlan, displaySignalFor } from '../utils/displayMemory';
import { EntryWatch } from './EntryWatch';
import { DecisionBadge } from './DecisionBadge';
import { UnusualBadge } from './UnusualBadge';
import { PaceBadge } from './PaceBadge';
import { SignalBadge } from './SignalBadge';
import { downloadVisibleTable } from '../utils/tableMarkdown';
import { TableViewport } from './ui/TableViewport';
import { unusualCapabilities } from '../utils/unusual';

const moduleLabels: Record<ScannerModule, string> = { dips: 'Caídas', pumps: 'Subidas', bottoms: 'Mínimos', opportunities: 'Oportunidades', pace: 'Ritmos' };

export function ScannerTable({ unusualTable=false, rangePeriod='4h', rowAlerts = {}, lowColumns = [], coins, module, metrics, timeframes, maxDistance, shownBottomTimeframes = timeframes, now, onSelect, sortBy, sortOrder, onSort, cards = false, showMetrics = true, onTogglePin }: {
  unusualTable?:boolean; rangePeriod?:RangePeriod; rowAlerts?:Record<string,{at:number;reason:string;kind:'confirmation'|'unusual'|'movement'|'risk'}>; lowColumns?: LowPeriod[]; coins: ProcessedCoin[]; module: ScannerModule; metrics: DropMetric[]; timeframes: BottomTimeframe[]; maxDistance: number; shownBottomTimeframes?: BottomTimeframe[]; now: number;
  onSelect: (coin: ProcessedCoin) => void; sortBy: string; sortOrder: string; onSort: (field: string) => void;
  cards?: boolean; showMetrics?: boolean; onTogglePin?: (symbol: string) => void;
}) {
  const tableRef=React.useRef<HTMLTableElement>(null);
  const visibleMetrics = [...new Set(metrics)].sort((a, b) => a === '5mChange' ? -1 : b === '5mChange' ? 1 : 0);
  const membership = (c: ProcessedCoin) => <>{c.isPinned && <div className="text-[10px] text-amber-300 mt-1">En seguimiento{c.isOutsideFilter ? ' · fuera del filtro' : ''}</div>}{c.isRetainedInTable ? <div className="text-[10px] text-amber-300 mt-1" data-testid="retention">Ya no cumple · {c.secondsRemainingInRetention ? `sale en ${c.secondsRemainingInRetention} s` : 'salida pendiente · filas quietas'}</div> : c.isUnusualWatch && !c.isPinned ? <div className="text-[10px] text-violet-300 mt-1">Inusual · fuera del filtro</div> : null}</>;
  const pin = (c: ProcessedCoin) => onTogglePin && <button aria-label={`${c.isPinned ? 'Dejar de seguir' : 'Seguir'} ${c.baseAsset}`} aria-pressed={!!c.isPinned} onClick={() => onTogglePin(c.symbol)} className={`text-lg mr-2 ${c.isPinned ? 'text-amber-300' : 'text-slate-500 hover:text-amber-300'}`}>{c.isPinned ? '★' : '☆'}</button>;
  const th = (label: string, field: string) => <th className="px-3 py-3 whitespace-nowrap font-medium" aria-sort={sortBy === field ? sortOrder === 'asc' ? 'ascending' : 'descending' : 'none'}><button aria-label={field === 'isPinned' ? 'Ordenar por estrellas' : undefined} onClick={() => onSort(field)} className="hover:text-amber-200">{label} {sortBy === field ? sortOrder === 'asc' ? '↑' : '↓' : '↕'}</button></th>;
  const change = (value: number | undefined) => <span className={`font-mono tabular-nums ${!Number.isFinite(value) ? 'text-slate-500' : value! > 0 ? 'text-emerald-400' : value! < 0 ? 'text-rose-400' : 'text-slate-300'}`}>{formatPercent(value)}</span>;
  const invalidation = (c: ProcessedCoin) => {
    const complete = timeframes.map(tf => c.history?.windows[tf]).filter(w => w?.complete);
    const support = module === 'bottoms' ? complete.length ? Math.max(...complete.map(w => w!.low)) : undefined : c.technical?.support;
    const atr = module === 'bottoms' ? c.history?.dailySignal.atr : c.technical?.atr;
    const stop = support && atr && support > atr ? support - atr : undefined;
    return stop && stop < c.lastPrice && displaySignalFor(c, now).status !== 'insufficient' ? <div className="min-w-28" title={`Soporte menos un ATR ${module === 'bottoms' ? 'diario' : 'de 5 min'}. Referencia técnica, sin garantía de ejecución.`}><div className="font-mono">{formatPrice(stop)}</div><div className="text-rose-300 font-mono text-[10px] mt-1">{formatPercent((stop / c.lastPrice - 1) * 100)}</div></div> : <span className="text-slate-500">—</span>;
  };
  if (!coins.length) return <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center"><h3 className="font-semibold">Sin coincidencias verificadas</h3><p className="text-sm text-slate-400 mt-2">Revisa los filtros y la cobertura. «Solo confirmadas» oculta las que todavía esperan confirmación.</p></div>;
  if (cards && module !== 'bottoms') return <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">{coins.map(c => <article key={c.symbol} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"><div>{pin(c)}<button onClick={() => onSelect(c)} className="text-amber-300 font-bold">{c.symbol} · {formatPrice(c.lastPrice)}</button>{membership(c)}{rowAlerts[c.symbol]&&now-rowAlerts[c.symbol].at<20000&&<div role="status" data-testid="row-alert" className="mt-2 rounded border border-current p-1 text-[10px] font-semibold">🔔 {rowAlerts[c.symbol].reason}<span className="block font-normal">Visible durante 20 s</span></div>}{c.displayMemory?.pending.length ? <div data-testid="last-reading" className="text-[10px] text-amber-300 mt-1" title={c.displayMemory.pending.join(", ") + ": último cálculo válido; esperando datos nuevos. Los avisos exigen datos recientes."}>Último cálculo · actualizando</div> : null}{c.opportunityReasons?.map(reason => <div key={reason} className="text-xs text-violet-300">{reason}</div>)}</div>{lowColumns.map(p => <div key={p}>Dist. mínimo {p}: <LowCell lows={c.windowLows} period={p} now={now} /></div>)}<DecisionBadge plan={entryPlan(c, module, timeframes, now)} /><SignalTiming scope={module} symbol={c.symbol} now={now}/><LiquidityBadge volume={c.quoteVolume24h} spread={now-(c.bookUpdatedAt??0)<=30000?c.bookSpread:undefined}/><EntryWatch compact coin={c} module={module} timeframes={timeframes} now={now} /><PaceBadge pace={c.pace} /><div className="text-xs text-slate-400">Última caída inusual <LastDropCell drop={c.lastUnusualDrop} now={now}/></div><RecentLowBadge reading={c.recentLow} now={now} /><UnusualBadge reading={c.unusual} profile="crypto" /><div className="text-xs text-slate-400">Invalidación {invalidation(c)}</div>{showMetrics && <><div className="flex gap-3 flex-wrap text-xs">{visibleMetrics.map(m => <span key={m}>{metricLabels[m]} {change(c[metricFields[m]] as number)}</span>)}</div><SignalBadge signal={displaySignalFor(c, now)} /><MomentumBadge reading={c.momentum} /></>}</article>)}</div>;
  return <div className="rounded-2xl border border-slate-800 bg-slate-900/60">
    <div className="flex justify-end px-3 pt-2"><button className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400" onClick={()=>downloadVisibleTable(tableRef.current,`${unusualTable?'Inusuales fuera del filtro':'Tabla'} ${module}` ,`${unusualTable?'tabla_inusuales':'tabla'}_${module}`,[`Módulo: ${module}.`,`Filas exportadas según los filtros y el orden visibles.`,`Inusuales: ${unusualCapabilities('crypto').description}`])}>Descargar .md tabla</button></div>
    <p className="px-3 py-2 text-[10px] text-slate-500">Pulsa una columna para ordenar todas las filas. ☆ mantiene la moneda visible sin darle prioridad. Pulsa ★ para ordenar marcadas primero o al final. Desplaza la tabla horizontalmente para ver todos los períodos. Señales primero; después los períodos seleccionados.</p>
    <TableViewport label={unusualTable ? 'Desplazar columnas de inusuales fuera del filtro' : `Desplazar columnas de ${moduleLabels[module]}`} testId="table-scroll"><table ref={tableRef} className="w-full text-left text-xs"><thead className="bg-slate-900 text-slate-400"><tr>
      {th('Nº', 'tableEnteredAt')}{th('★', 'isPinned')}{th('Moneda', 'symbol')}{th('Estado', 'decision')}{th('Señal 0–100 / antigüedad','signalAge')}{th('Recuperación 0–100', 'recovery')}{th('Última caída inusual','lastDrop')}{th('Mínimo del rango elegido','customRange')}{th('Ejecución','execution')}{th(`Inusual · ${unusualCapabilities('crypto').label}`, 'unusual')}{th('Precio USDT', 'lastPrice')}{module==='bottoms'&&<th className="p-3 whitespace-nowrap">Rango {rangePeriod} / posición</th>}{showMetrics && th('Fuerza técnica', 'score')}{showMetrics && th('Impulso', 'momentum')}{th('Ritmo · minuto cerrado', 'pace')}{showMetrics && <>{module === 'bottoms' && visibleMetrics.map(m => <React.Fragment key={m}>{th(metricLabels[m], String(metricFields[m]))}</React.Fragment>)}{module === 'bottoms' ? shownBottomTimeframes.map(tf => <React.Fragment key={tf}>{th(`Mínimo ${tf.toUpperCase()} / distancia`, `dist${tf}Percent`)}</React.Fragment>) : visibleMetrics.map(m => <React.Fragment key={m}>{th(metricLabels[m], String(metricFields[m]))}</React.Fragment>)}</>}{lowColumns.map(p => <React.Fragment key={p}>{th(`Dist. mínimo ${p}`, `low:${p}`)}</React.Fragment>)}
      <th className="p-3 whitespace-nowrap">Entrada a vigilar (USDT)</th>{th('Distancia a entrada', 'entryDistance')}
      <th className="p-3 whitespace-nowrap">Invalidación</th>
      {showMetrics && <>{module === 'bottoms' && <th className="p-3">Tendencia diaria</th>}{th('Volumen 24 h', 'quoteVolume24h')}<th className="p-3">Actualización</th></>}
      {th('Rebote desde mínimo ≈15m', 'recentRebound')}
    </tr></thead><tbody className="divide-y divide-slate-800/70">{coins.map(c => {
      const plan = entryPlan(c, module, timeframes, now), matches = matchingLows(c.history, timeframes, maxDistance),alert=rowAlerts[c.symbol],alertActive=!!alert&&now-alert.at<20000;
      return <tr key={c.symbol} data-alert-active={alertActive} className={alertActive?alert.kind==='confirmation'?'bg-emerald-950/70 ring-1 ring-inset ring-emerald-400':alert.kind==='unusual'?'bg-violet-950/70 ring-1 ring-inset ring-violet-400':alert.kind==='movement'?'bg-sky-950/70 ring-1 ring-inset ring-sky-400':'bg-rose-950/70 ring-1 ring-inset ring-rose-400':c.isPinned || c.isRetainedInTable ? 'bg-amber-500/5' : 'hover:bg-slate-800/40'}>
        <td className="px-3 py-3 font-mono text-slate-400" data-testid="arrival-number">{c.arrivalNumber}</td>
        <td className="px-3 py-3">{pin(c)}</td>
        <td className="px-3 py-3 min-w-32"><div className="flex items-center"><button onClick={() => onSelect(c)} className="font-bold text-sm text-amber-200 hover:underline">{c.baseAsset}</button></div><a className="block text-slate-500 mt-1 text-[10px]" href={getBinanceTradeUrl(c.baseAsset, c.quoteAsset)} target="_blank" rel="noreferrer">USDT · Binance ↗</a>{membership(c)}{rowAlerts[c.symbol]&&now-rowAlerts[c.symbol].at<20000&&<div role="status" data-testid="row-alert" className="mt-2 rounded border border-current p-1 text-[10px] font-semibold">🔔 {rowAlerts[c.symbol].reason}<span className="block font-normal">Visible durante 20 s</span></div>}{c.displayMemory?.pending.length ? <div data-testid="last-reading" className="text-[10px] text-amber-300 mt-1" title={c.displayMemory.pending.join(", ") + ": último cálculo válido; esperando datos nuevos. Los avisos exigen datos recientes."}>Último cálculo · actualizando</div> : null}{c.opportunityReasons?.map(reason => <div key={reason} className="text-[10px] text-violet-300 mt-1">{reason}</div>)}</td>
        <td className="p-3"><DecisionBadge plan={plan} /></td>
        <td className="p-3"><SignalTiming scope={module} symbol={c.symbol} now={now}/></td>
        <td className="p-3"><RecoveryBadge reading={c.recovery}/></td>
        <td className="p-3"><LastDropCell drop={c.lastUnusualDrop} now={now}/></td>
        <td className="p-3 text-xs">{c.customRange?<><strong>{c.customRange.distance===undefined?'Sin precio':`${c.customRange.distance>=0?'+':''}${c.customRange.distance.toFixed(2)}%`}</strong><small className="block">mín. {formatPrice(c.customRange.low)}{c.customRange.coverage==='partial' && ' · parcial'}</small></>:<span className="text-slate-500">Sin calcular</span>}</td>
        <td className="p-3"><LiquidityBadge volume={c.quoteVolume24h} spread={now-(c.bookUpdatedAt??0)<=30000?c.bookSpread:undefined}/></td>
        <td className="p-3"><UnusualBadge reading={c.unusual} profile="crypto" /></td><td data-testid="price" className="p-3 font-mono tabular-nums" title={`Precio actualizado hace ${Math.max(0, Math.floor((now - (c.priceUpdatedAt ?? 0)) / 1000))} s`}>{formatPrice(c.lastPrice)}</td>{module==='bottoms'&&<td className="p-3"><PriceRangeCell range={c.priceRanges?.[rangePeriod]} now={now}/></td>}{showMetrics && <><td className="p-3"><SignalBadge signal={displaySignalFor(c, now)} /></td><td className="p-3"><MomentumBadge reading={c.momentum} /></td></>}<td className="p-3"><PaceBadge pace={c.pace} /></td>
        {showMetrics && <>{module === 'bottoms' && visibleMetrics.map(m => <td key={m} data-metric={m} className="p-3 whitespace-nowrap">{change(c[metricFields[m]] as number)}</td>)}{module === 'bottoms' ? shownBottomTimeframes.map(tf => { const w = c.history?.windows[tf]; return <td key={tf} className={`p-3 whitespace-nowrap ${matches.includes(tf) ? 'bg-sky-500/5' : ''}`}>{w?.complete ? <><div className="font-mono">{formatPrice(w.low)}</div><div className="text-sky-300 font-mono mt-1">{formatPercent(w.distance)}</div><div className="text-[10px] text-slate-500">{w.broken ? 'Nuevo mínimo observado' : new Date(w.time).toLocaleDateString('es-CL', { timeZone: 'UTC' })}</div></> : <span className="text-slate-500">Historial insuficiente{w ? ` (${w.days} días)` : ''}</span>}</td>; }) : visibleMetrics.map(m => <td key={m} data-metric={m} className={`p-3 whitespace-nowrap ${c.triggeredMetrics?.includes(m) ? 'bg-amber-500/5 font-semibold' : ''}`}>{change(c[metricFields[m]] as number)}</td>)}</>}
        {lowColumns.map(p => <td key={p} className="p-3"><LowCell lows={c.windowLows} period={p} now={now} /></td>)}
        
        
        <td className="p-3"><EntryWatch compact coin={c} module={module} timeframes={timeframes} now={now} /></td>
        <td className="p-3 font-mono text-sky-300" title="(Nivel de entrada / precio actual − 1) × 100">{formatPercent(plan.levels[0]?.distance)}</td>
        <td className="p-3">{invalidation(c)}</td>
        {showMetrics && <>

          {module === 'bottoms' && <td className="p-3"><SignalBadge daily signal={c.history?.dailySignal ?? { status: 'insufficient', updatedAt: 0, reasons: ['Sin historial diario'] }} /></td>}
          <td className="p-3 font-mono whitespace-nowrap">{formatVolume(c.quoteVolume24h)}</td>
          <td className="p-3 text-slate-400 whitespace-nowrap">Precio: {Math.max(0, Math.floor((now - (c.priceUpdatedAt ?? 0)) / 1000))} s<div className="mt-1">Análisis: {c.analysisUpdatedAt ? `${Math.max(0, Math.floor((now - c.analysisUpdatedAt) / 1000))} s` : 'pendiente'}</div></td>
        </>}
        <td className="p-3"><RecentLowBadge reading={c.recentLow} now={now} /></td>
      </tr>;
    })}</tbody></table></TableViewport>
  </div>;
}
