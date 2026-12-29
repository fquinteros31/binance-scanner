import { InputMemo } from '../utils/inputMemo';
import { marketClient } from '../services/market';
import { tradeJournal } from '../utils/tradeJournal';
import { sustainedRecovery } from '../utils/sustainedRecovery';
import { RecoveryBadge } from '../components/RecoveryBadge';
import { rememberLastDrop } from '../utils/lastUnusualDrop';
import { LastDropCell } from '../components/LastDropCell';
import { useCustomRange, type RangeSelection } from '../utils/customRange';
import { CustomRangeControl } from '../components/CustomRangeControl';
import { SignalTiming, LiquidityBadge, PositionCell } from '../components/TradeInsights';
import { reboundFrames, reboundPeriods, type ReboundPeriod } from './reboundFrames';
import { ReboundCell } from '../components/ReboundCell';
import { UnusualBadge } from '../components/UnusualBadge';
import { PaceBadge } from '../components/PaceBadge';
import { UnusualAlerts } from '../utils/unusualAlerts';
import { unusualForMode, unusualModeLabels, validUnusualMode, type UnusualAlertMode } from '../utils/unusualMode';
import { watchChanges, WatchUnusual } from '../utils/watchUnusual';
import { LowColumns, LowCell, useLowColumns } from '../components/LowColumns';
import { rollingLows } from '../utils/rollingLows';
import { paceScore, momentumScore, unusualScore, intensity } from '../utils/ranking';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ProcessedCoin } from '../types';
import { useBStocks } from './useBStocks';
import { analyzeStock, type StockRow } from './analysis';
import { periods, reboundReading, type StockPeriod, type ReboundReading } from './rebound';
import { downloadReport, number, stockReport } from './report';
import { usSession } from './session';
import type { Pace } from '../utils/pace';
import type { Momentum } from '../utils/momentum';
import { unusualCapabilities, unusualEventLabel, type UnusualReading } from '../utils/unusual';
import { appendLow } from '../utils/recentLow';
import { stopAlertSounds } from '../utils/audio';
import { TableViewport } from '../components/ui/TableViewport';
import { downloadMarkdown, downloadVisibleTable, tableMarkdown } from '../utils/tableMarkdown';
import { initialListView, saveListView, type TableListViewMode } from '../utils/tableListView';
import { Dialog } from '../components/ui/Dialog';
import { NumberField } from '../components/ui/NumberField';
import type { PriceSample } from '../utils/pace';
const value = (n?: number, digits = 2) => n === undefined || !Number.isFinite(n) ? 'Pendiente' : number(n, digits);
const percent = (n?: number) => n === undefined || !Number.isFinite(n) ? 'Pendiente' : `${n > 0 ? '+' : ''}${number(n, 2)}%`;
const momentumLabels = { measuring: 'Midiendo', none: 'Sin impulso sostenido', early: 'Impulso temprano', sustained: 'Impulso sostenido', extended: 'Impulso extendido' };
const stateRanks = { 'No operable / verificando': 0, 'Actualizando': 1, 'Fuera de sesión': 2, 'No perseguir': 3, 'Esperar': 4, 'Entrada temprana · provisional': 5, 'Rebote confirmado 5m': 6 };
function closedWindowLow(bars:StockRow['bars'],now:number,minutes:number):number|undefined {
  const start=now-minutes*60000;
  const values=(bars?.fast??[]).filter(b=>b.time>=start-300000&&b.closeTime<now&&b.low>0);
  if(!bars||now-bars.fetchedAt>180000||!values.length||values[0].time>start+300000||values.at(-1)!.closeTime<now-600000)return undefined;
  return Math.min(...values.map(b=>b.low));
}
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span>Gráfico pendiente</span>;
  const low = Math.min(...values), high = Math.max(...values), range = high - low || 1;
  return <svg viewBox="0 0 600 100" className="w-full max-w-2xl h-28" role="img" aria-label="Trayectoria de los últimos 64 cierres de 5 minutos"><polyline fill="none" stroke="currentColor" strokeWidth="2" points={values.map((v, i) => `${i / (values.length - 1) * 596 + 2},${96 - (v - low) / range * 92}`).join(' ')} /></svg>;
}
export function BStocksModule({ active, coins, now, pins, togglePin, onRisk, watchSymbols, onWatchChange, onAlarm,rangeSelection,onRangeChange,watchKind='crypto',title }: { watchSymbols?: string[]; onWatchChange?: (s:string[])=>void; onAlarm?: (message:string, events:{symbol:string;reading:UnusualReading}[], scope:'watch'|'bstocks')=>void; active: boolean; coins: ProcessedCoin[]; now: number; pins: string[]; togglePin: (symbol: string) => void; onRisk?: (text:string)=>void;rangeSelection:RangeSelection;onRangeChange:(v:RangeSelection)=>void;watchKind?:'stocks'|'crypto';title?:string }) {
  const { catalog, data, notice, progress } = useBStocks(active, watchSymbols);
  const rangePrices=useMemo(()=>new Map(coins.map(c=>[c.symbol,c.lastPrice])),[coins]);
  const customRange=useCustomRange(active,catalog.assets.map(a=>a.symbol),rangePrices,rangeSelection);
  const [onlyEarly,setOnlyEarly]=useState(false);
  const watching = watchSymbols !== undefined;
  const unusualProfile = watching ? (watchKind === 'stocks' ? 'watch-stocks' : 'watch-crypto') : 'bstocks';
  const unusualCaps = unusualCapabilities(unusualProfile);
  const [draft,setDraft]=useState(''), [watchError,setWatchError]=useState('');
  const [minDrop,setMinDrop]=useState(()=>{try{const n=Number(localStorage.getItem('watch_drop_threshold'));return n>=1.5&&n<=50?n:1.5;}catch{return 1.5;}});
  useEffect(()=>{if(watching)try{localStorage.setItem('watch_drop_threshold',String(minDrop));}catch{}},[minDrop,watching]);
  const alertScope=watching?(watchKind==='stocks'?'watch-bstocks':'watch-crypto'):'bstocks';
  const [alertsEnabled,setAlertsEnabled]=useState(()=>{try{return localStorage.getItem(`scanner_alerts_enabled_${alertScope}`)!=='false';}catch{return true;}});
  const [weaknessAlertsEnabled,setWeaknessAlertsEnabled]=useState(()=>{try{return localStorage.getItem(`scanner_weakness_alerts_${alertScope}`)!=='false';}catch{return true;}});
  const [alertMode,setAlertMode]=useState<UnusualAlertMode>(()=>{try{const value=localStorage.getItem(`scanner_unusual_mode_${alertScope}`);return validUnusualMode(value)?value:'both';}catch{return 'both';}});
  const [rowAlerts,setRowAlerts]=useState<Record<string,{at:number;reason:string;kind:'unusual'|'risk'}>>({});
  useEffect(()=>{try{localStorage.setItem(`scanner_alerts_enabled_${alertScope}`,String(alertsEnabled));}catch{}},[alertsEnabled,alertScope]);
  useEffect(()=>{try{localStorage.setItem(`scanner_weakness_alerts_${alertScope}`,String(weaknessAlertsEnabled));}catch{}},[weaknessAlertsEnabled,alertScope]);
  useEffect(()=>{try{localStorage.setItem(`scanner_unusual_mode_${alertScope}`,alertMode);}catch{}},[alertMode,alertScope]);
  const tracker=useRef(new UnusualAlerts());
  const tableRef=useRef<HTMLTableElement>(null);
  const listRef=useRef<HTMLUListElement>(null);
  const watchEvents=useRef(new WatchUnusual());
  const watchScope=useRef('');
  const [fee, setFee] = useState(0.1), [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState(() => ({ field: watchSymbols===undefined ? 'sessionMove' : 'number', asc: watchSymbols===undefined ? false : true }));
  const viewKey = watching ? `watch_${watchKind}` : 'bstocks';
  const [view, setView] = useState<{ key: string; mode: TableListViewMode }>(() => ({ key: viewKey, mode: initialListView('binance_bstocks_views', viewKey) }));
  const viewMode = view.key === viewKey ? view.mode : initialListView('binance_bstocks_views', viewKey);
  const changeView = (next: TableListViewMode) => { setView({ key: viewKey, mode: next }); saveListView('binance_bstocks_views', viewKey, next); };
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lowColumns, setLowColumns] = useLowColumns(watchSymbols ? 'watch_low_columns' : 'bstocks_low_columns');
  const held=false, setHeld=(_value:boolean)=>{};
  const layout = useRef({ key: '', symbols: [] as string[] });
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<StockPeriod[]>(() => { try { const v = JSON.parse(localStorage.getItem('bstocks_columns') || 'null'); if (Array.isArray(v)) return periods.filter(p => v.includes(p)); } catch { /* Restricted iframe. */ } return ['5m','15m','30m','1h','24h']; });
  useEffect(() => { try { localStorage.setItem('bstocks_columns', JSON.stringify(shown)); } catch { /* Optional. */ } }, [shown]);
  const memory = useRef(new Map<string, { pace?: Pace; momentum?: Momentum; unusual?: UnusualReading; reading?: ReboundReading; lows?: import('../utils/rollingLows').WindowLows; changes?: Partial<Record<StockPeriod,number>> }>());
  const calculated = useRef(new InputMemo(reused=>{if(reused)marketClient.metrics.reusedCalculations++;else marketClient.metrics.calculations++;}));
  const observedLows = useRef(new Map<string, PriceSample[]>());
  const rows = useMemo(() => {
    const scope=JSON.stringify([active,minDrop,watchSymbols]);
    if(watchScope.current!==scope){watchScope.current=scope;watchEvents.current.reset();calculated.current.clear();}
    if (!active) return [];
    const quotes = new Map(coins.map(c => [c.symbol, c]));
    return catalog.assets.map(asset => {
      const c = quotes.get(asset.symbol);
      return calculated.current.get(asset.symbol,[asset,data[asset.symbol],now,fee,watching,watchKind,minDrop,c?.lastPrice,c?.priceUpdatedAt,c?.priceChangePercent,c?.highPrice24h,c?.lowPrice24h,c?.quoteVolume24h,c?.pace,c?.momentum,customRange.readings[asset.symbol]],()=>{
      const lows = appendLow(observedLows.current.get(asset.symbol) ?? [], c?.priceUpdatedAt ?? 0, c?.lastPrice ?? 0, Date.now());
      observedLows.current.set(asset.symbol, lows);
      const row: StockRow = { asset, ...data[asset.symbol], observedLow: lows[0] ? { at: lows[0][0], price: lows[0][1] } : undefined, pace: data[asset.symbol]?.pace ?? c?.pace, momentum: c?.momentum, quote: c ? { price: c.lastPrice, change24h: c.priceChangePercent, high24h: c.highPrice24h, low24h: c.lowPrice24h, volume24h: c.quoteVolume24h, at: c.priceUpdatedAt ?? 0 } : undefined };
      const a = analyzeStock(row, now, fee), rawRebound = reboundReading(row, a, now, fee, watching&&watchKind==='crypto' ? 'crypto' : 'bstocks');
      if(watching) {
        const bars=(row.bars?.intraday??[]).filter(k=>k.closeTime<now).slice(-21), ref=bars.slice(0,-1);
        const mean=ref.length===20?ref.reduce((sum,k)=>sum+k.quoteVolume,0)/20:0;
        a.sessions.rvol=mean>0?bars.at(-1)!.quoteVolume/mean:undefined;
        a.sessions.volumeSessions=ref.length;
      }
      const previous = memory.current.get(asset.symbol) ?? {};
      const changes = { ...previous.changes, ...Object.fromEntries(Object.entries(rawRebound.changes).filter(([,v]) => Number.isFinite(v))) };
      const rebound = { ...(!rawRebound.fresh && previous.reading && !rawRebound.lifecycleBlocked ? previous.reading : rawRebound), state: rawRebound.state, eligible: rawRebound.eligible, provisional: rawRebound.provisional, reasons: rawRebound.reasons, fresh: rawRebound.fresh, unusual: rawRebound.unusual, changes };
      // Last valid display values never qualify an entry; raw row data does.
      const visual = { lows: { ...previous.lows, ...(rawRebound.fresh ? rollingLows(row.bars ? { fast: row.bars.fast ?? [], hourly: row.bars.hourly, daily: row.bars.daily } : undefined, row.quote?.price ?? 0, now, row.bars?.fetchedAt ?? 0, row.observedLow) : {}) }, pace: row.pace?.range !== undefined ? row.pace : previous.pace, momentum: c?.momentum?.net !== undefined ? c.momentum : previous.momentum, unusual: rawRebound.unusual.windows.length ? rawRebound.unusual : previous.unusual, reading: rawRebound.fresh ? rawRebound : previous.reading, changes };
      memory.current.set(asset.symbol, visual);
      const multi = reboundFrames(row,now,watching?minDrop:.6,watching || a.session.regular,fee);
      const prior=(previous as any).multi as ReturnType<typeof reboundFrames> | undefined;
      if(prior) {
        for(const p of reboundPeriods) if(!multi.frames[p] && prior.frames[p]) multi.frames[p]={...prior.frames[p]!,eligible:false,fresh:false};
        if(!multi.combined && prior.combined) multi.combined={...prior.combined,eligible:false,fresh:false};
      }
      const best=multi.combined;
      if(best) Object.assign(rebound,{priority:best.score,eligible:best.eligible,provisional:best.eligible&&best.label==='Giro temprano',phase:best.label,state:!best.fresh?(previous.reading?.state??'Actualizando'):best.blocked?'No perseguir':best.eligible?best.label==='Giro temprano'?'Entrada temprana · provisional':'Rebote confirmado 5m':watching||a.session.regular?'Esperar':'Fuera de sesión',low:best.low,lowAt:best.lowAt,lowPeriod:best.period,distance:best.distance,fall:best.fall,trigger:best.entry,stop:best.stop,target:best.target,rr:best.rr,reasons:[best.label]});
      (visual as any).multi=multi;
      if(best?.fresh) visual.reading={...rebound};
      const alarmReading = watching ? watchEvents.current.update(asset.symbol,
        watchChanges(row.watchCandles,row.quote?.price??0,row.quote?.at??0,row.watchFetchedAt??0,minDrop,now,watchKind==='stocks'?60:120,unusualProfile),now,unusualProfile) : rawRebound.unusual;
      const recovery=sustainedRecovery(row.bars?{fast:row.bars.fast,hourly:row.bars.hourly}:undefined,row.quote?.price??0,visual.pace,a.atr,now);
      const lastDrop=rememberLastDrop(watching?'watch':'bstocks',asset.symbol,watching?alarmReading:visual.unusual,now);
      return { row, a, rebound, visual, multi, alarmReading,recovery,lastDrop,customRange:customRange.readings[asset.symbol] };
      });
    });
  }, [active, catalog.assets, data, coins, now, fee, watching, watchKind, minDrop, watchSymbols,customRange.readings]);
  useEffect(()=>{
    if(!active) { tracker.current=new UnusualAlerts();return; }
    const alarmRows=rows.map(r=>({symbol:r.row.asset.symbol,unusual:unusualForMode(r.alarmReading,alertMode),priceUpdatedAt:r.row.quote?.at}));
    const hits=tracker.current.update(`${alertScope}:${minDrop}:${alertMode}`,alarmRows,now);
    if(alertsEnabled&&hits.length){const selected=alarmRows.filter(r=>hits.includes(r.symbol)&&r.unusual).map(r=>({symbol:r.symbol,reading:r.unusual!}));setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(now-next[symbol].at>=20000)delete next[symbol];for(const hit of selected)next[hit.symbol]={at:now,kind:'unusual',reason:hit.reading.events.map(unusualEventLabel).join(' · ')};return next;});onAlarm?.(`${watching?'Movimiento inusual en Mi seguimiento':'Movimiento inusual bStocks'}: ${hits.join(', ')}`,selected,watching?'watch':'bstocks');}
  },[active,rows,now,watching,minDrop,alertMode,alertScope,alertsEnabled,onAlarm]);
  useEffect(()=>{
    if(!active)return;
    const stockMinimum=!watching||watchKind==='stocks';
    const alerts=tradeJournal.observe(watching?'watch':'bstocks',rows.map(r=>{const best=r.multi.combined,recovery=r.recovery?.fresh&&(r.recovery.score>=70)?r.recovery:undefined,kind=best?.eligible?'Rebote temprano':recovery?'Recuperación sostenida':r.alarmReading.events.length?'Inusual':undefined;return {symbol:r.row.asset.symbol,price:r.row.quote?.price??0,at:r.row.quote?.at??0,fresh:!!(best?.fresh||recovery||r.alarmReading.fresh),kind,score:best?.eligible?best.score:recovery?recovery.score:unusualScore(r.alarmReading.maxRatio),low:best?.eligible?best.low:recovery?.low,period:best?.eligible?best.period:recovery?.period,weak:r.visual.pace?.direction==='down'&&now-(r.visual.pace.updatedAt??0)<=120000,spread:r.a.freshBook?r.a.spread:undefined,volume:r.row.quote?.volume24h,minuteBars:stockMinimum?r.row.watchCandles:undefined,minuteFetchedAt:stockMinimum?r.row.watchFetchedAt:undefined,min4h:stockMinimum?closedWindowLow(r.row.bars,now,240):undefined,min24h:stockMinimum?closedWindowLow(r.row.bars,now,1440):undefined};}),Date.now(),{weaknessAlerts:weaknessAlertsEnabled,minimumMode:stockMinimum?'stock':undefined});
    if(alertsEnabled&&alerts.length){const at=Date.now();setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(at-next[symbol].at>=20000)delete next[symbol];for(const text of alerts){const match=text.match(/^([A-Z0-9]+USDT):\s*(.+)$/);if(match)next[match[1]]={at,reason:match[2],kind:'risk'};}return next;});onRisk?.(alerts.join(' | '));}
  },[active,rows,now,watching,watchKind,alertsEnabled,weaknessAlertsEnabled,onRisk]);
  const sortRows = (field: string, asc = sort.field === field ? !sort.asc : false) => { layout.current.key = ''; setSort({ field, asc }); };
  const displayed = useMemo(() => {
    const { field, asc } = sort;
    const get = (r: typeof rows[number]): number | string | undefined => field.startsWith('rebound:') ? r.multi.frames[field.slice(8) as ReboundPeriod]?.score : field.startsWith('low:') ? r.visual.lows[field.slice(4) as import('../utils/rollingLows').LowPeriod]?.distance : ({ sessionMove:Math.abs(r.a.behavior.latest?.net??NaN),recovery:r.recovery?.score,lastDrop:r.lastDrop?.at,customRange:r.customRange?.distance,position:tradeJournal.positions[r.row.asset.symbol]?.price, signalAge:tradeJournal.episodes.get(`${watching?'watch':'bstocks'}:${r.row.asset.symbol}`)?.score??0, execution:(r.a.spread??0)>.3?2:(r.row.quote?.volume24h??Infinity)<500000?1:0, number: catalog.assets.findIndex(x => x.symbol === r.row.asset.symbol), symbol: r.row.asset.symbol, pin: Number(pins.includes(r.row.asset.symbol)), price: r.row.quote?.price, ...r.rebound.changes, state: Math.round(stateRanks[r.rebound.state] / 6 * 100), strength: r.rebound.score, rebound: r.multi.combined?.score, spread: r.a.spread, rvol: r.a.sessions.rvol, rr: r.rebound.rr, entry: r.rebound.trigger, pace: paceScore(r.visual.pace?.range), net: r.visual.pace?.net, momentum: momentumScore(r.visual.momentum), unusual: unusualScore(watching?r.alarmReading.maxRatio:r.visual.unusual?.maxRatio), trend: r.a.ema20h && r.a.ema50h ? r.a.ema20h / r.a.ema50h - 1 : undefined })[field];
    const sorted = rows.filter(r=>!onlyEarly||pins.includes(r.row.asset.symbol)||!!tradeJournal.positions[r.row.asset.symbol]||(r.recovery?.score??0)>=70).sort((a, b) => {
      const x = get(a), y = get(b), mx = x === undefined || typeof x === 'number' && !Number.isFinite(x), my = y === undefined || typeof y === 'number' && !Number.isFinite(y);
      if (mx !== my) return mx ? 1 : -1;
      const comparison = mx ? 0 : typeof x === 'string' ? x.localeCompare(String(y)) : Number(x) - Number(y);
      return (asc ? comparison : -comparison) || a.row.asset.symbol.localeCompare(b.row.asset.symbol);
    });
    const key = JSON.stringify([sort,onlyEarly]);
    if (!held || layout.current.key !== key) layout.current = { key, symbols: sorted.map(r=>r.row.asset.symbol) };
    const ranks = new Map<string, number>(layout.current.symbols.map((s,i)=>[s,i]));
    return held ? sorted.sort((a,b)=>(ranks.get(a.row.asset.symbol) ?? Infinity)-(ranks.get(b.row.asset.symbol) ?? Infinity)) : sorted;
  }, [rows, sort, held, onlyEarly, pins, catalog.assets, watching]);
  if (!active) return null;
  const updatedAt = Math.max(0, ...rows.flatMap(r => [r.row.quote?.at ?? 0, r.row.bars?.fetchedAt ?? 0, r.row.book?.at ?? 0]));
  const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs hover:border-amber-300/60';
  const heads = [['number','Nº'],['pin','★'],['symbol',watching?'Moneda':'bStock'], ...(watching?[['position','Mi compra']]:[]),['rebound','Mejor rebote'],['recovery','Recuperación 0–100'],['sessionMove','Ranking movimiento sesión EE.UU.'],['state','Estado'],['signalAge','Señal 0–100 / antigüedad'],['lastDrop','Última caída inusual'],['customRange','Mínimo del rango elegido'],['execution','Ejecución'],['unusual',`Inusuales ${unusualCaps.label}`],['price','Precio'],['strength','Fuerza técnica'],['pace','Ritmo'], ...shown.map(p=>[p,p.includes('24h')?p:`${p} ≈`]), ...lowColumns.map(p=>[`low:${p}`,`Dist. mínimo ${p}`]),['entry','Plan de rebote'],['rr','B/R neto'],['trend','Tendencia 1h'],['spread','Spread · diferencial compra/venta'],['rvol','Vol. relativo']];
  const selectedDetail = selected ? displayed.find(item => item.row.asset.symbol === selected) : undefined;
  const summaryKeys = new Set(['number', 'pin', 'symbol', ...(watching ? ['position'] : []), 'rebound', 'recovery', 'state', 'price', 'pace']);
  const entryCells = ({ row: r, a, rebound: b, visual, multi, alarmReading, recovery, lastDrop, customRange: range }: typeof displayed[number]) => {
    const cells: Record<string, React.ReactNode> = {};
    const alert = rowAlerts[r.asset.symbol];
    const alertActive = !!alert && now - alert.at < 20000;
    cells.number = catalog.assets.findIndex(x => x.symbol === r.asset.symbol) + 1;
    cells.pin = <button aria-label={`Estrella ${r.asset.symbol}`} aria-pressed={pins.includes(r.asset.symbol)} onClick={() => togglePin(r.asset.symbol)} className={pins.includes(r.asset.symbol) ? 'text-amber-300' : 'text-slate-500'}>★</button>;
    cells.symbol = <><a className="font-bold text-cyan-200 hover:underline" href={`https://www.binance.com/en/trade/${r.asset.asset}_USDT?type=spot`} target="_blank" rel="noreferrer">{r.asset.asset} ↗</a><span className="block text-slate-400">{r.asset.underlying} · USDT</span>{alertActive && <div role="status" className="mt-2 rounded border border-current p-1 text-xs font-semibold">🔔 {alert.reason}<span className="block font-normal">Visible durante 20 s</span></div>}</>;
    if (watching) cells.position = <PositionCell symbol={r.asset.symbol} price={r.quote?.price ?? 0} at={r.quote?.at ?? 0} now={now} />;
    cells.rebound = <ReboundCell reading={multi.combined} />;
    cells.recovery = <RecoveryBadge reading={recovery} />;
    cells.sessionMove = <><strong>{intensity(Math.abs(a.behavior.latest?.net ?? NaN), 1) ?? '—'}/100 · {a.behavior.direction}</strong>{a.behavior.latest && <><small className="block">Sesión {a.behavior.latest.net >= 0 ? '+' : ''}{a.behavior.latest.net.toFixed(2)}% · rango {a.behavior.latest.range.toFixed(2)}%</small><small className="block">{a.behavior.streak ? `${a.behavior.streak} día(s) seguido(s) ${a.behavior.direction.toLowerCase()}` : 'Sin racha definida'}</small></>}</>;
    cells.state = <><button className={`text-left ${b.eligible ? 'text-emerald-300' : 'text-amber-200'}`} onClick={() => setSelected(selected === r.asset.symbol ? null : r.asset.symbol)}>{Math.round(stateRanks[b.state] / 6 * 100)}/100 · {b.state}</button><small className="block text-slate-400">{!b.fresh && 'Lectura anterior; sin confirmar entrada. '}{b.reasons[0] ?? (b.provisional ? 'Giro observado; aún sin cierre de confirmación' : 'Cierre 5m y avance observado')}</small>{r.bars && <small className="block text-slate-500">Cálculo {new Date(r.bars.fetchedAt).toLocaleTimeString('es-CL')}</small>}</>;
    cells.signalAge = <SignalTiming scope={watching ? 'watch' : 'bstocks'} symbol={r.asset.symbol} now={now} />;
    cells.lastDrop = <LastDropCell drop={lastDrop} now={now} />;
    cells.customRange = range ? <><strong>{range.distance === undefined ? 'Sin precio' : `${range.distance >= 0 ? '+' : ''}${range.distance.toFixed(2)}%`}</strong><small className="block">mín. {value(range.low, 6)}{range.coverage === 'partial' && ' · parcial'}</small></> : <span className="text-slate-500">Sin calcular</span>;
    cells.execution = <LiquidityBadge volume={r.quote?.volume24h} spread={a.freshBook ? a.spread : undefined} />;
    cells.unusual = <UnusualBadge reading={watching ? alarmReading : visual.unusual} showWindows={!watching} profile={unusualProfile} />;
    cells.price = <>{value(r.quote?.price, 6)}{r.quote && !a.freshQuote && <small className="block text-amber-300">Último precio</small>}</>;
    cells.strength = <>{value(b.score, 0)}{b.score !== undefined ? '/100' : ''}<small className="block text-slate-500">RSI 15m {value(a.rsi, 1)}</small></>;
    cells.pace = <PaceBadge pace={visual.pace} />;
    for (const p of shown) cells[p] = <span className={(b.changes[p] ?? 0) < 0 ? 'text-rose-300' : (b.changes[p] ?? 0) > 0 ? 'text-emerald-300' : 'text-slate-400'}>{percent(b.changes[p])}</span>;
    for (const p of lowColumns) cells[`low:${p}`] = <LowCell lows={visual.lows} period={p} now={now} />;
    cells.entry = <><span className="block">Entrada {value(b.trigger, 6)}</span><span className="block text-rose-300">Invalida {value(b.stop, 6)}</span><span className="block text-emerald-300">Objetivo {value(b.target, 6)}</span></>;
    cells.rr = value(b.rr);
    cells.trend = <>{a.trend ?? 'Pendiente'}<small className="block text-slate-500">Solo contexto</small></>;
    cells.spread = <>{value(a.spread, 3)}{a.spread !== undefined ? '%' : ''}{r.book && !a.freshBook && <small className="block text-amber-300">Último libro</small>}</>;
    cells.rvol = <>{value(a.sessions.rvol)}{a.sessions.rvol !== undefined ? '×' : ''}<small className="block text-slate-500">{a.sessions.volumeSessions} {watching ? 'velas de 15m' : 'sesiones'}</small></>;
    return cells;
  };
  const downloadList = () => {
    const list = listRef.current; if (!list) return;
    const headers = heads.map(([, label]) => label);
    const at = Date.now();
    const items = Array.from(list.querySelectorAll('[data-testid="bstocks-list-item"]')) as HTMLElement[];
    const body = items.map((item): string[] => {
      const cols = Array.from(item.querySelectorAll('[data-export-col]')) as HTMLElement[];
      const cells = new Map(cols.map(cell => [cell.dataset.exportCol ?? '', (cell.textContent ?? '').replace(/\s+/g, ' ').trim()] as const));
      return heads.map(([key]) => cells.get(key) || '-');
    });
    downloadMarkdown(tableMarkdown(watching ? (title ?? 'Tabla de Mi seguimiento') : 'Tabla de bStocks', headers, body, at, [`Inusuales: ${unusualCaps.description}`]), watching ? (watchKind === 'stocks' ? 'tabla_mi_seguimiento_bstocks' : 'tabla_mi_seguimiento_crypto') : 'tabla_bstocks', at);
  };
  return <section aria-label={watching?'Mi seguimiento':'Módulo bStocks'} className="min-w-0 space-y-4">
    {watching && <p className="text-xs text-slate-400">Inusuales ({unusualCaps.label}): {unusualCaps.description} Solo cruces nuevos; visibles durante 5 minutos. Alarma tras 10 segundos de persistencia y una nueva cotización, si el sonido está habilitado.</p>}
    {watching && <div className="flex flex-wrap gap-2 text-xs"><input aria-label="Añadir moneda a seguimiento" className="bg-slate-900 p-2 border border-slate-700 rounded" placeholder="BTC o BTC_USDT" value={draft} onChange={e=>setDraft(e.target.value)} /><button onClick={()=>{let symbol=draft.toUpperCase().replace(/[^A-Z0-9]/g,'');if(!symbol.endsWith('USDT'))symbol+='USDT';if(!coins.some(c=>c.symbol===symbol)){setWatchError('Par Spot USDT no disponible en el catálogo cargado');return;}onWatchChange?.([...new Set([...watchSymbols!,symbol])]);setDraft('');setWatchError('');}}>Añadir</button>{watchSymbols!.map(s=><button key={s} onClick={()=>onWatchChange?.(watchSymbols!.filter(v=>v!==s))}>{s} ×</button>)}{watchError&&<span role="alert">{watchError}</span>}<label>Inusuales desde ± <select aria-label="Umbral inusuales seguimiento" className="bg-slate-900 p-2" value={minDrop} onChange={e=>setMinDrop(+e.target.value)}>{[1.5,2,3,5,8,10,15,20].map(n=><option key={n} value={n}>{n}%</option>)}</select></label></div>}
    <div className="rounded-xl border border-cyan-800 bg-slate-900 p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold text-cyan-300 text-lg">{title??(watching?'Mi seguimiento':'bStocks · rebotes tempranos')}</h2><span className="text-sm">{watching&&watchKind==='crypto'?'Mercado cripto · 24/7':`${usSession(now).label} · Nueva York`}</span></div>
      <p className="text-xs text-slate-400">{catalog.assets.length} activos siempre visibles · Analizados {progress.done}/{progress.total} pares Spot · {rows.filter(x => x.rebound.eligible).length} señales de rebote con condiciones de entrada. Precios en vivo; libro cada 10 s; recálculo conservando lecturas.</p>
      <p className="text-xs text-slate-400">Recuperación tras caída rápida o constante. «Entrada temprana» es provisional; «Rebote confirmado 5m» exige cierre. La tendencia de 1 h aporta contexto y no bloquea un giro temprano. Catálogo {catalog.fallback ? 'guardado' : 'renovado'}: {new Date(catalog.fetchedAt).toLocaleString('es-CL')}.</p>
      {notice && <p role="status" className="text-xs text-amber-300">{notice}</p>}
    </div>
    <div className="rounded-xl border border-slate-800 p-3 text-xs flex flex-wrap gap-3 items-center"><strong>Mostrar timeframes</strong>{periods.map(p => <label className="flex gap-1 items-center" key={p}><input type="checkbox" checked={shown.includes(p)} onChange={() => setShown(old => periods.filter(x => x === p ? !old.includes(x) : old.includes(x)))} />{p}</label>)}<span className="text-slate-500">Solo cambia columnas; todas las monedas siguen visibles.</span></div>
    <div className="flex flex-wrap gap-3 text-xs"><button className={`${button} ${alertsEnabled?'border-emerald-500 text-emerald-300':'border-rose-500 text-rose-300'}`} aria-pressed={alertsEnabled} onClick={()=>setAlertsEnabled(v=>{if(v)stopAlertSounds();return !v;})}>{alertsEnabled?'Alertas activadas · desactivar':'Alertas desactivadas · activar'}</button><label className="flex items-center gap-2"><input type="checkbox" checked={weaknessAlertsEnabled} onChange={e=>{const enabled=e.target.checked;setWeaknessAlertsEnabled(enabled);if(!enabled){stopAlertSounds();setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(next[symbol].reason==='Rebote pierde fuerza')delete next[symbol];return next;});}}}/>Avisar «rebote pierde fuerza»</label><label className="flex items-center gap-2">Avisos inusuales <select aria-label={`Dirección de avisos inusuales ${title??'bStocks'}`} className="bg-slate-900 border border-slate-700 rounded p-2" value={alertMode} onChange={e=>setAlertMode(e.target.value as UnusualAlertMode)}>{(Object.entries(unusualModeLabels) as [UnusualAlertMode,string][]).map(([mode,label])=><option key={mode} value={mode}>{label}</option>)}</select></label></div>
    {(!watching||watchKind==='stocks')&&<p className="text-xs text-slate-400">Mínimo perdido bStocks: primero debe intentar rebotar +0,6% desde el mínimo de la señal, o cerrar dos velas verdes de 1m con al menos +0,3%. Un cruce en vivo bajo el mínimo se avisa como provisional; un cierre 1m bajo él, como confirmado. Se exige un margen mínimo de 0,15% o dos veces el diferencial de compra y venta (spread). El aviso indica si también perdió los mínimos de 4 h o 24 h cuando hay datos completos.</p>}
    <p className="text-xs text-slate-400">Entrada temprana: recuperación menor de 1/3 de la caída y menor de 3% desde el mínimo, con giro observado. Una subida previa fuerte bloquea pequeños retrocesos. Mejor rebote prioriza los períodos elegibles y añade coincidencia entre períodos; no es probabilidad.</p>
    <button className={button} aria-pressed={onlyEarly} onClick={()=>setOnlyEarly(v=>!v)}>{onlyEarly?'Mostrar todas':'Recuperación sostenida ≥70'}</button>
    <LowColumns selected={lowColumns} onChange={setLowColumns} />
    <CustomRangeControl value={rangeSelection} onChange={onRangeChange} status={customRange.status} failed={customRange.counts.failed} onRetry={customRange.retryFailed}/>
    <div className="flex flex-wrap gap-3 items-center text-xs">
      <NumberField label="Comisión por lado (%)" value={fee} onChange={value => setFee(Math.min(2, Math.max(0, value)))} min={0} max={2} help="Comisión por lado; 0,1 equivale a 0,1 %." className="w-36" inputClassName="w-20" />
      <div className="flex items-center gap-1" role="group" aria-label={`Vista de ${title ?? (watching ? 'Mi seguimiento' : 'bStocks')}`}>
        <button type="button" className={`${button} ${viewMode === 'table' ? 'border-cyan-500 text-cyan-200' : ''}`} aria-pressed={viewMode === 'table'} aria-label={`Vista de tabla de ${title ?? (watching ? 'Mi seguimiento' : 'bStocks')}`} onClick={() => changeView('table')}>Tabla</button>
        <button type="button" className={`${button} ${viewMode === 'list' ? 'border-cyan-500 text-cyan-200' : ''}`} aria-pressed={viewMode === 'list'} aria-label={`Vista de lista de ${title ?? (watching ? 'Mi seguimiento' : 'bStocks')}`} onClick={() => changeView('list')}>Lista</button>
      </div>
      <button className={button} onClick={() => downloadReport(stockReport(rows.map(x => x.row), catalog, Date.now(), fee), `bstocks-general-${new Date().toISOString().replace(/[:.]/g, '-')}.md`)}>Descargar actual .md</button><button className={button} onClick={() => viewMode === 'table' ? downloadVisibleTable(tableRef.current, watching ? (title ?? 'Tabla de Mi seguimiento') : 'Tabla de bStocks', watching ? (watchKind === 'stocks' ? 'tabla_mi_seguimiento_bstocks' : 'tabla_mi_seguimiento_crypto') : 'tabla_bstocks', [`Inusuales: ${unusualCaps.description}`]) : downloadList()}>Descargar .md tabla</button><span className="text-slate-400">Última recepción: {updatedAt ? new Date(updatedAt).toLocaleTimeString('es-CL') : 'pendiente'} · cada dato conserva su fecha en el archivo.</span>
      <button className={button} onClick={() => sortRows('rebound', false)}>Priorizar rebotes</button><button className={button} onClick={() => sortRows(sort.field, sort.asc)}>Ordenar ahora</button>
      <button className={button} onClick={() => sortRows('pin', false)}>Estrellas primero</button><button className={button} onClick={() => sortRows('pin', true)}>Estrellas al final</button>
      <input className="bg-slate-900 border border-slate-700 p-2 rounded w-32" aria-label="Buscar bStock sin ocultar filas" placeholder="Ir a NVDA…" value={query} onChange={e => setQuery(e.target.value)} />
      <button className={button} onClick={() => { const match = rows.find(x => query.trim() && `${x.row.asset.symbol} ${x.row.asset.underlying}`.includes(query.trim().toUpperCase())); if (match) { setSelected(match.row.asset.symbol); document.getElementById(`bstock-${match.row.asset.symbol}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }}>Ir a moneda</button><span className="text-slate-400">{held ? 'Orden pausado al interactuar · valores en vivo' : 'Orden automático por el valor visible'}</span>
    </div>
    {viewMode === 'list' && <div className="flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1">Ordenar por <select aria-label={`Ordenar ${title ?? (watching ? 'Mi seguimiento' : 'bStocks')} por`} value={heads.some(([key]) => key === sort.field) ? sort.field : ''} onChange={event => { const field = event.target.value; if (field) sortRows(field); }} className="min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100">{heads.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <button type="button" className={button} onClick={() => sortRows(sort.field, !sort.asc)} aria-label={`Sentido del orden: ${sort.asc ? 'ascendente' : 'descendente'}. Cambiar sentido`}>{sort.asc ? '? Ascendente' : '? Descendente'}</button>
      <span className="text-slate-500">{displayed.length} activo{displayed.length === 1 ? '' : 's'}</span>
    </div>}
    {viewMode === 'table' ? <TableViewport label={watching?`Desplazar columnas de ${title??'Mi seguimiento'}`:'Desplazar columnas de bStocks'} testId="bstocks-table-scroll"><table ref={tableRef} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} className="w-full text-xs border-collapse" aria-label={watching?(title??'Tabla de Mi seguimiento'):'Tabla de bStocks'}><thead className="bg-slate-900 text-slate-400"><tr>{heads.map(([key, label]) => <th key={key} aria-sort={sort.field === key ? sort.asc ? 'ascending' : 'descending' : 'none'} className="p-2 text-left"><button onClick={() => sortRows(key)}>{label}{sort.field === key ? sort.asc ? ' ?' : ' ?' : ''}</button></th>)}</tr></thead>
      <tbody>{displayed.map(entry => { const r = entry.row, b = entry.rebound, cells = entryCells(entry); const alert = rowAlerts[r.asset.symbol]; const alertActive = !!alert && now - alert.at < 20000; return <tr key={r.asset.symbol} id={`bstock-${r.asset.symbol}`} data-alert-active={alertActive} className={`border-b border-slate-800 align-top ${alertActive ? (alert.kind === 'unusual' ? 'bg-violet-950/70 ring-1 ring-inset ring-violet-400' : 'bg-rose-950/70 ring-1 ring-inset ring-rose-400') : b.eligible ? 'bg-emerald-950/30' : 'hover:bg-slate-900/60'}`}>
        {heads.map(([key]) => <td key={key} data-testid={key === 'entry' ? 'bstock-plan' : undefined} className={key === 'number' ? 'p-2 text-slate-500' : key === 'state' ? 'p-2 min-w-40 max-w-48' : key === 'entry' ? 'p-2 whitespace-nowrap' : 'p-2'}>{cells[key]}</td>)}
      </tr>; })}</tbody>
    </table></TableViewport> : <ul ref={listRef} data-testid="bstocks-list" className="min-w-0 space-y-2">{displayed.map(entry => {
      const r = entry.row, b = entry.rebound, cells = entryCells(entry);
      const alert = rowAlerts[r.asset.symbol]; const alertActive = !!alert && now - alert.at < 20000; const open = expanded === r.asset.symbol; const detailId = `bstocks-detail-${viewKey}-${r.asset.symbol}`;
      return <li key={r.asset.symbol} id={`bstock-list-${r.asset.symbol}`} data-testid="bstocks-list-item" data-row-key={r.asset.symbol} data-alert-active={alertActive} className={`min-w-0 space-y-2 rounded-xl border p-3 text-xs ${alertActive ? (alert.kind === 'unusual' ? 'border-violet-400 bg-violet-950/70' : 'border-rose-400 bg-rose-950/70') : b.eligible ? 'border-emerald-800 bg-emerald-950/30' : 'border-slate-800 bg-slate-900'}`}>
        <div className="flex min-w-0 items-start gap-2">
          <span className="shrink-0">{cells.pin}</span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">{cells.symbol}<span className="ml-auto font-mono tabular-nums text-slate-100">{cells.price}</span></div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">{cells.rebound}{cells.recovery}<span>{cells.state}</span>{cells.pace}{watching && cells.position}</div>
          </div>
          <button type="button" aria-expanded={open} aria-controls={detailId} onClick={() => setExpanded(open ? null : r.asset.symbol)} className="min-h-9 shrink-0 rounded-lg border border-slate-700 px-2 py-1 text-cyan-200 hover:border-cyan-400" aria-label={`${open ? 'Ocultar' : 'Ver'} detalle de ${r.asset.symbol}`}>{open ? 'Ocultar detalle' : 'Ver detalle'}</button>
        </div>
        <dl id={detailId} hidden={!open} className="grid gap-x-4 gap-y-2 border-t border-slate-800 pt-3 sm:grid-cols-2 lg:grid-cols-3">
          {heads.map(([key, label]) => <div key={key} data-export-col={key} hidden={summaryKeys.has(key)} className="min-w-0"><dt className="text-slate-400">{label}</dt><dd className="min-w-0 break-words text-slate-100">{cells[key]}</dd></div>)}
        </dl>
      </li>;
    })}</ul>}
    <Dialog
      open={!!selectedDetail}
      onClose={() => setSelected(null)}
      width="2xl"
      title={selectedDetail ? `${selectedDetail.row.asset.asset} · recuperación desde mínimos recientes` : ''}
      description={selectedDetail ? 'Últimos 64 cierres de 5 min y contexto de la recuperación observada.' : undefined}
      actions={selectedDetail ? <a className="text-cyan-300 underline" href={`https://www.binance.com/en/trade/${selectedDetail.row.asset.asset}_USDT?type=spot`} target="_blank" rel="noreferrer">Abrir gráfico en Binance ↗</a> : undefined}
    >
      {selectedDetail && <div className="space-y-3 text-xs text-slate-300">
        <div className="text-cyan-300"><Sparkline values={selectedDetail.rebound.fast.slice(-64).map(k => k.close)} /></div>
        <p className="text-slate-400">Últimos 64 cierres de 5 min. {selectedDetail.rebound.reasons.join(' · ') || (selectedDetail.rebound.provisional ? 'Recuperación temprana observada, todavía sin confirmación de cierre. Mayor posibilidad de giro fallido.' : 'Rebote con cierre de 5 minutos y avance observado; no garantiza continuidad.')}</p>
        <p>Mínimo del tramo ({selectedDetail.rebound.lowPeriod ?? 'pendiente'}): {value(selectedDetail.rebound.low, 6)} · Recuperado de la caída: {selectedDetail.rebound.recoveredShare === undefined ? 'Pendiente' : percent(selectedDetail.rebound.recoveredShare * 100)} · ATR 5m: {value(selectedDetail.rebound.atr, 6)} · Compras agresoras 5m: {percent(selectedDetail.rebound.buyers)} · VWAP sesión {selectedDetail.a.sessions.date ?? 'pendiente'}: {value(selectedDetail.a.sessions.vwap, 6)} · Gap del token: {percent(selectedDetail.a.sessions.gap)}</p>
        <details className="text-slate-400"><summary className="cursor-pointer">Caídas comparadas por ventana</summary>{selectedDetail.rebound.windows.map(w => <p key={w.period}>{w.period}: caída {percent(-w.fall)} · desde mínimo {percent(w.distance)} · vela {new Date(w.lowAt).toLocaleString('es-CL')}</p>)}<p>Se elige la mayor caída ponderada por cercanía al mínimo: caída / (1 + 3 × distancia). Empates: ventana más corta. Cada máximo precede al mínimo; no se supone el orden de los extremos dentro de una misma vela.</p></details>
        <p className="text-slate-400">El objetivo es recuperar un tercio del descenso observado; es una referencia, no una previsión. La invalidación pertenece a esta lectura: si abres una posición, no la desplaces hacia abajo para seguir una nueva caída. El diferencial de compra y venta (spread) y el deslizamiento pueden impedir salir al precio esperado.</p>
      </div>}
    </Dialog>
    <p className="text-xs text-slate-500">Rebotes independientes por ventana. Recuperación = (precio − mínimo) / (máximo anterior − mínimo); debe ser menor de 1/3 y la distancia al mínimo menor de 3%. Cada período conserva su mínimo y fecha. Prioridad alta exige giro, datos recientes, diferencial de compra y venta (spread) ≤0,30% y B/R neto ≥1,2. El contexto de 14 días bloquea retrocesos pequeños después de subidas fuertes; volver a un mínimo ya rebotado se distingue como retesteo. Inusuales ({unusualCaps.label}): {unusualCaps.description} Solo se muestran al cruzar el umbral actual. Avisos tras 10 s y nueva cotización; pausa de 5 min por episodio. Ritmo usa velas cerradas de 1 min. Las puntuaciones no son probabilidades. En seguimiento, los meses de mínimos son meses calendario, con resolución diaria.</p>
  </section>;
}

