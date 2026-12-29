import { InputMemo } from '../utils/inputMemo';
import { marketClient } from '../services/market';
import { tradeJournal } from '../utils/tradeJournal';
import { sustainedRecovery } from '../utils/sustainedRecovery';
import { rememberLastDrop } from '../utils/lastUnusualDrop';
import { useCustomRange, type RangeSelection } from '../utils/customRange';
import { reboundFrames, reboundPeriods, type ReboundPeriod } from './reboundFrames';
import { UnusualAlerts } from '../utils/unusualAlerts';
import { unusualForMode, unusualModeLabels, validUnusualMode, type UnusualAlertMode } from '../utils/unusualMode';
import { watchChanges, WatchUnusual } from '../utils/watchUnusual';
import { useLowColumns } from '../components/LowColumns';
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
import { BStocksCatalogSummary } from './BStocksCatalogSummary';
import { BStocksFilters } from './BStocksFilters';
import { BStocksDetailDialog } from './BStocksDetailDialog';
import { buildBStocksCells, type BStocksCellContext } from './BStocksCells';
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
export function BStocksModule({ active, coins, now, pins, togglePin, onRisk, watchSymbols, onWatchChange, onAlarm,rangeSelection,onRangeChange,watchKind='crypto',title }: { watchSymbols?: string[]; onWatchChange?: (s:string[])=>void; onAlarm?: (message:string, events:{symbol:string;reading:UnusualReading}[], scope:'watch'|'bstocks')=>void; active: boolean; coins: ProcessedCoin[]; now: number; pins: string[]; togglePin: (symbol: string) => void; onRisk?: (text:string)=>void;rangeSelection:RangeSelection;onRangeChange:(v:RangeSelection)=>void;watchKind?:'stocks'|'crypto';title?:string }) {
  const { catalog, fullCatalog, data, notice, progress } = useBStocks(active, watchSymbols);
  const rangePrices=useMemo(()=>new Map(coins.map(c=>[c.symbol,c.lastPrice])),[coins]);
  const customRange=useCustomRange(active,catalog.assets.map(a=>a.symbol),rangePrices,rangeSelection);
  const [onlyEarly,setOnlyEarly]=useState(false);
  const watching = watchSymbols !== undefined;
  const unusualProfile = watching ? (watchKind === 'stocks' ? 'watch-stocks' : 'watch-crypto') : 'bstocks';
  const unusualCaps = unusualCapabilities(unusualProfile);
  const [draft,setDraft]=useState(''), [watchError,setWatchError]=useState('');
  const [undoRemoved,setUndoRemoved]=useState<{symbol:string;index:number}|null>(null);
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
  const cellContext: BStocksCellContext = { catalog, rowAlerts, now, watching, pins, togglePin, unusualProfile: unusualProfile as BStocksCellContext['unusualProfile'], shown, lowColumns, toggleDetail: (symbol: string) => setSelected(current => current === symbol ? null : symbol) };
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
  const normalizedDraft = draft.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const draftCandidate = normalizedDraft ? (normalizedDraft.endsWith('USDT') ? normalizedDraft : `${normalizedDraft}USDT`) : '';
  const draftAsset = watching && watchKind === 'stocks' && normalizedDraft
    ? fullCatalog.assets.find(asset => asset.symbol === draftCandidate) ?? fullCatalog.assets.find(asset => asset.underlying.toUpperCase() === normalizedDraft || asset.asset.toUpperCase() === normalizedDraft)
    : undefined;
  const draftCoin = watching && watchKind !== 'stocks' && normalizedDraft
    ? coins.find(coin => coin.symbol === draftCandidate) ?? coins.find(coin => coin.baseAsset.toUpperCase() === normalizedDraft)
    : undefined;
  const draftSymbol = watching ? (watchKind === 'stocks' ? draftAsset?.symbol : draftCoin?.symbol) : undefined;
  const alreadyWatched = !!draftSymbol && !!watchSymbols?.includes(draftSymbol);
  const watchUnavailableReason = (symbol: string) => {
    const row = data[symbol];
    if (watchKind === 'stocks') {
      const asset = fullCatalog.assets.find(item => item.symbol === symbol);
      if (!asset) return 'sin catálogo bStocks';
      if (asset.conflict) return 'conflicto de catálogo';
      if (row?.trading === false) return 'par Spot no verificado';
      return '';
    }
    if (!coins.some(coin => coin.symbol === symbol)) return 'sin par Spot disponible';
    if (row?.trading === false) return 'par no operativo';
    return '';
  };
  const addWatchSymbol = () => {
    if (!watching || !onWatchChange || !watchSymbols) return;
    if (!normalizedDraft) { setWatchError('Escribe un símbolo o subyacente.'); return; }
    if (!draftSymbol) { setWatchError(watchKind === 'stocks' ? 'No está en el catálogo bStocks cargado.' : 'Par Spot USDT no disponible en el catálogo cargado.'); return; }
    if (watchSymbols.includes(draftSymbol)) { setWatchError(''); return; }
    onWatchChange([...watchSymbols, draftSymbol]);
    setDraft(''); setWatchError(''); setUndoRemoved(null);
  };
  const removeWatchSymbol = (symbol: string) => {
    if (!watching || !onWatchChange || !watchSymbols) return;
    const index = watchSymbols.indexOf(symbol);
    onWatchChange(watchSymbols.filter(item => item !== symbol));
    setUndoRemoved({ symbol, index: Math.max(0, index) });
  };
  const undoRemove = () => {
    if (!undoRemoved || !watching || !onWatchChange || !watchSymbols) return;
    if (!watchSymbols.includes(undoRemoved.symbol)) {
      const next = [...watchSymbols];
      next.splice(Math.min(undoRemoved.index, next.length), 0, undoRemoved.symbol);
      onWatchChange(next);
    }
    setUndoRemoved(null);
  };
  return <section aria-label={watching?'Mi seguimiento':'Módulo bStocks'} className="min-w-0 space-y-4">
    {watching && <p className="text-xs text-slate-400">Inusuales ({unusualCaps.label}): {unusualCaps.description} Solo cruces nuevos; visibles durante 5 minutos. Alarma tras 10 segundos de persistencia y una nueva cotización, si el sonido está habilitado.</p>}
    {watching && <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs" data-testid="watch-manager">
      <p className="text-slate-300"><span className="font-semibold text-amber-300">☆</span> marca un favorito en la tabla; <strong>«Añadir a seguimiento»</strong> incorpora el símbolo a esta lista. Son acciones distintas.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex flex-wrap items-center gap-1 text-slate-300">Añadir a seguimiento
          <input aria-label="Añadir moneda a seguimiento" className="min-h-9 rounded border border-slate-700 bg-slate-900 p-2" placeholder={watchKind === 'stocks' ? 'Buscar símbolo o subyacente (NVDABUSDT o NVDA)…' : 'Buscar símbolo (BTC o BTC_USDT)…'} value={draft} onChange={e => { setDraft(e.target.value); setWatchError(''); }} onKeyDown={e => { if (e.key === 'Enter') addWatchSymbol(); }} />
        </label>
        <button type="button" className={button} onClick={addWatchSymbol} disabled={!normalizedDraft || alreadyWatched}>Añadir a seguimiento</button>
        {alreadyWatched && <span role="status" data-testid="watch-already" className="text-emerald-300">Ya en seguimiento</span>}
        {watchError && <span role="alert" className="text-rose-300">{watchError}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {watchSymbols.map(symbol => {
          const reason = watchUnavailableReason(symbol);
          return <span key={symbol} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-slate-700 bg-slate-950 px-2">
            <span className={reason ? 'text-amber-200' : 'text-slate-200'}>{symbol}</span>
            {reason && <span className="text-rose-300">· {reason}</span>}
            <button type="button" className="min-h-7 min-w-7 rounded-full px-1 text-slate-300 hover:text-white" aria-label={`Quitar ${symbol} de seguimiento`} onClick={() => removeWatchSymbol(symbol)}>×</button>
          </span>;
        })}
        {!watchSymbols.length && <span className="text-slate-500">Sin símbolos en esta lista.</span>}
        {undoRemoved && <button type="button" className={button} onClick={undoRemove}>Deshacer quitar {undoRemoved.symbol}</button>}
      </div>
      <label className="flex items-center gap-1">Inusuales desde ± <select aria-label="Umbral inusuales seguimiento" className="bg-slate-900 p-2" value={minDrop} onChange={e => setMinDrop(+e.target.value)}>{[1.5, 2, 3, 5, 8, 10, 15, 20].map(n => <option key={n} value={n}>{n}%</option>)}</select></label>
    </div>}
    <BStocksCatalogSummary catalog={catalog} now={now} progress={progress} notice={notice} watching={watching} watchKind={watchKind} title={title} counts={{ verified: rows.filter(r => r.row.trading === true).length, withoutData: rows.filter(r => !r.row.asset.conflict && (r.row.trading !== true || !r.row.bars || !!r.row.error)).length, conflicts: rows.filter(r => r.row.asset.conflict).length }} lastCandleAt={rows.reduce((latest, r) => Math.max(latest, r.rebound.fast.at(-1)?.closeTime ?? 0), 0) || undefined} />
    <BStocksFilters shown={shown} onShownChange={setShown} alertsEnabled={alertsEnabled} onToggleAlerts={() => setAlertsEnabled(v => { if (v) stopAlertSounds(); return !v; })} weaknessAlertsEnabled={weaknessAlertsEnabled} onWeaknessChange={enabled => { setWeaknessAlertsEnabled(enabled); if (!enabled) { stopAlertSounds(); setRowAlerts(previous => { const next = { ...previous }; for (const symbol in next) if (next[symbol].reason === 'Rebote pierde fuerza') delete next[symbol]; return next; }); } }} alertMode={alertMode} onAlertModeChange={setAlertMode} title={title} watching={watching} watchKind={watchKind} onlyEarly={onlyEarly} onToggleOnlyEarly={() => setOnlyEarly(v => !v)} lowColumns={lowColumns} onLowColumnsChange={setLowColumns} rangeSelection={rangeSelection} onRangeChange={onRangeChange} customRange={customRange} fee={fee} onFeeChange={setFee} />
    <div className="flex flex-wrap gap-3 items-center text-xs">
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
      <tbody>{displayed.map(entry => { const r = entry.row, b = entry.rebound, cells = buildBStocksCells(entry, cellContext); const alert = rowAlerts[r.asset.symbol]; const alertActive = !!alert && now - alert.at < 20000; return <tr key={r.asset.symbol} id={`bstock-${r.asset.symbol}`} data-alert-active={alertActive} className={`border-b border-slate-800 align-top ${alertActive ? (alert.kind === 'unusual' ? 'bg-violet-950/70 ring-1 ring-inset ring-violet-400' : 'bg-rose-950/70 ring-1 ring-inset ring-rose-400') : b.eligible ? 'bg-emerald-950/30' : 'hover:bg-slate-900/60'}`}>
        {heads.map(([key]) => <td key={key} data-testid={key === 'entry' ? 'bstock-plan' : undefined} className={key === 'number' ? 'p-2 text-slate-500' : key === 'state' ? 'p-2 min-w-40 max-w-48' : key === 'entry' ? 'p-2 whitespace-nowrap' : 'p-2'}>{cells[key]}</td>)}
      </tr>; })}</tbody>
    </table></TableViewport> : <ul ref={listRef} data-testid="bstocks-list" className="min-w-0 space-y-2">{displayed.map(entry => {
      const r = entry.row, b = entry.rebound, cells = buildBStocksCells(entry, cellContext);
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
    <BStocksDetailDialog detail={selectedDetail} onClose={() => setSelected(null)} />
    <p className="text-xs text-slate-500">Rebotes independientes por ventana. Recuperación = (precio − mínimo) / (máximo anterior − mínimo); debe ser menor de 1/3 y la distancia al mínimo menor de 3%. Cada período conserva su mínimo y fecha. Prioridad alta exige giro, datos recientes, diferencial de compra y venta (spread) ≤0,30% y B/R neto ≥1,2. El contexto de 14 días bloquea retrocesos pequeños después de subidas fuertes; volver a un mínimo ya rebotado se distingue como retesteo. Inusuales ({unusualCaps.label}): {unusualCaps.description} Solo se muestran al cruzar el umbral actual. Avisos tras 10 s y nueva cotización; pausa de 5 min por episodio. Ritmo usa velas cerradas de 1 min. Las puntuaciones no son probabilidades. En seguimiento, los meses de mínimos son meses calendario, con resolución diaria.</p>
  </section>;
}

