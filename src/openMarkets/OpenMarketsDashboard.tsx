import { useCallback,useEffect,useMemo,useRef,useState } from 'react';
import { initialCatalog } from '../bstocks/catalog';
import { chileDate,chileTime,chileToUtc } from '../historical/time';
import { historicalCandles } from '../historical/binance';
import { LastDropCell } from '../components/LastDropCell';
import { rememberHistoricalDrop } from '../utils/lastUnusualDrop';
import type { Candle } from '../utils/analysis';
import { activateAlertAudio,alertAudioReady,playAlertSound,stopAlertSounds } from '../utils/audio';
import { advanceBounceAlert,evaluateBounce,type BounceAlertState,type BounceReading } from './calculations';
import { advanceOpeningAlerts,evaluateOpeningImpulse,openingPriority,type OpeningAlertState,type OpeningImpulseConfig,type OpeningImpulseReading } from './openingImpulse';
import { OpeningDetail } from './OpeningDetail';
import { OpeningToolbar } from './OpeningToolbar';
import { HistoricalSessionsView } from './HistoricalSessionsView';
import { CustomDateDashboard } from './CustomDateDashboard';
import type { HistorySelection } from './historySessions';
import { expandMinutes } from './eventBars';
import { PremarketDashboard,type PremarketNotice } from './PremarketDashboard';
import { SortableMarketTable,type MarketColumn } from './SortableMarketTable';
import { starColumn } from './starColumn';
import { evaluateSessionMetrics,type SessionMetrics } from './sessionMetrics';
import { meetsMinimumMovement,meetsMaximumDrop } from './minimumMovement';
import { accumulatedColumn,accumulatedPeriods,useAccumulatedDays,type AccumulatedSnapshot } from './accumulatedDays';
import { latestMinuteDrop } from './lastMinuteDrop';
import { asiaDefaults,sessionEnd,sessionStart,useOpenMarketData,type MarketRow,type OpenMarketTab } from './useOpenMarketData';
import { BouncePresets } from './BouncePresets';
import { MarketSessionBar } from './MarketSessionBar';
import { MarketSessionStatus } from './MarketSessionStatus';
import { MarketSection } from './MarketSection';
import { asRecord, pickBoolean, pickNumber, readPreference } from '../services/preferences';
import { usePersistedPreference, useSyncedPreference } from '../services/usePersistedPreference';
import { marketSessionDefinition, marketTabNames, type MarketViewTab } from './marketSession';
import { OPENING_START,OPENING_LAST_MINUTE } from './useOpenMarketData';
import { defaultBounceWindow,nextBounceBoundary,normalizeBounceWindow,validBounceTime,type BounceWindowConfig } from './bounceWindow';
import type { PremarketAlertState } from './premarketAlerts';

const tabs:[MarketViewTab,import('react').ReactNode][]=[['crypto','Premarket · 21:00–11:29 (+1 día)'],['opening',`Apertura · ${OPENING_START}–${OPENING_LAST_MINUTE}`],['bounce','Rebotes · horario configurable'],['asia','Asia · 21:00–04:59 (+1 día)'],['custom-date',<>Fechas personalizadas · horario configurable <span className="sr-only">Custom-date</span></>]];
const historyOptions:[HistorySelection,string][]=[['live','Sesión actual'],['previous1','Hace 1 día'],['previous2','Hace 2 días'],['previous3','Hace 3 días'],['previous4','Hace 4 días'],['range4','Hace 4 días → hoy']];
const button='rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs hover:border-amber-400 disabled:opacity-50';
const pct=(value?:number)=>value===undefined||!Number.isFinite(value)?'—':`${value>=0?'+':''}${value.toFixed(2)}%`;
const magnitudePct=(value?:number)=>value===undefined||!Number.isFinite(value)?'—':`${Math.abs(value).toFixed(2)}%`;
const price=(value?:number)=>value===undefined||!Number.isFinite(value)?'—':value.toLocaleString('en-US',{maximumFractionDigits:8});
const time=(at?:number)=>at===undefined?'—':new Date(at).toLocaleTimeString('es-CL',{timeZone:'America/Santiago',hour12:false});
const scored=(value:number|undefined,label:string)=>value===undefined?'—':<><strong className="text-amber-300">{value}/100</strong><small className="block text-slate-400">{label}</small></>;
const validSymbol=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z0-9]+USDT$/.test(value);
const symbolList=(value:unknown):string[]|undefined=>Array.isArray(value)?[...new Set(value.filter(validSymbol))]:undefined;
const bounded=(min:number,max=Number.POSITIVE_INFINITY)=>(value:unknown):number|undefined=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:undefined;
const positive=(value:unknown):number|undefined=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:undefined;
function parseOpeningConfigs(value:unknown):Record<string,OpeningImpulseConfig>|undefined{
  const record=asRecord(value);if(!record)return undefined;
  const result:Record<string,OpeningImpulseConfig>={};
  for(const [symbol,raw] of Object.entries(record)){
    if(!validSymbol(symbol))continue;
    const config=asRecord(raw);if(!config)continue;
    const triggerPct=positive(config.triggerPct),filterPct=typeof config.filterPct==='number'&&Number.isFinite(config.filterPct)&&config.filterPct<0?config.filterPct:undefined;
    if(triggerPct===undefined||filterPct===undefined)continue;
    const weakeningPullbackPct=positive(config.weakeningPullbackPct);
    result[symbol]={triggerPct,filterPct,...(weakeningPullbackPct===undefined?{}:{weakeningPullbackPct})};
  }
  return result;
}
const validBounceWindow=(value:unknown):BounceWindowConfig|undefined=>{
  const record=asRecord(value);
  return record&&validBounceTime(record.startTime)&&validBounceTime(record.endTime)&&typeof record.live==='boolean'?normalizeBounceWindow(record):undefined;
};
const validAccumulated=(value:unknown):number|undefined=>typeof value==='number'&&accumulatedPeriods.some(period=>period===value)?value:undefined;
const catalog=initialCatalog(),names=new Map(catalog.assets.map(asset=>[asset.symbol,asset.underlying]));
export type OpenMarketsAlertRecord={symbol:string;source:'Premarket'|'Apertura'|'Rebotes';type:string;value:number;text:string;price?:number;quoteAt?:number;observedAt?:number;episode?:string};
export type OpenMarketsAlertRequest={record:OpenMarketsAlertRecord;withSound:boolean;soundOn:boolean;volume:number;soundReady:boolean};
export type OpenMarketsAlertResult={audio:boolean;needsAudioUnlock:boolean};
export type OpenMarketsAlertEmitter=(request:OpenMarketsAlertRequest)=>OpenMarketsAlertResult;
type AlertRecord=OpenMarketsAlertRecord&{at:number};
type OpeningRow={symbol:string;row:MarketRow;session?:SessionMetrics;opening?:OpeningImpulseReading;events:Candle[]};
type BounceRow={symbol:string;reading?:BounceReading;session?:SessionMetrics;opening?:OpeningImpulseReading};
type AsiaRow={symbol:string;row?:MarketRow;session?:SessionMetrics;action:'OBSERVAR'|'VIGILAR'};
const asiaPriority=(row:AsiaRow)=>row.session?Math.round(row.action==='VIGILAR'?Math.min(100,60+Math.abs(row.session.changePct)*10):Math.min(49,Math.abs(row.session.changePct)*10)):undefined;
const commonColumns=<T,>(session:(row:T)=>SessionMetrics|undefined,symbol:(row:T)=>string,accumulated:AccumulatedSnapshot):MarketColumn<T>[]=>[
  {key:'nowPct',label:'Ahora %',value:r=>session(r)?.changePct,render:r=>pct(session(r)?.changePct)},
  accumulatedColumn(symbol,accumulated),
  {key:'highPct',label:'Máx subida %',value:r=>session(r)?.highPct,render:r=>pct(session(r)?.highPct)},
  {key:'lowPct',label:'Máx caída %',value:r=>session(r)?.lowPct,render:r=>pct(session(r)?.lowPct)},
  {key:'fromLow',label:'Desde mínimo %',value:r=>session(r)?.recoveryPct,render:r=>pct(session(r)?.recoveryPct)},
  {key:'belowHigh',label:'Bajo máximo %',value:r=>session(r)?.belowHighPct,render:r=>pct(session(r)?.belowHighPct)},
];

export function OpenMarketsDashboard({active,pins,togglePin,onDeliverAlert}:{active:boolean;pins:string[];togglePin:(symbol:string)=>void;onDeliverAlert?:OpenMarketsAlertEmitter}){
  const [tab,setTab]=useState<MarketViewTab>('bounce'),[asia,setAsia]=useState<string[]>(()=>readPreference('open_markets_asia',symbolList,[...asiaDefaults])),[asiaDraft,setAsiaDraft]=useState('');
  const [otherHistorySelection,setOtherHistorySelection]=useState<HistorySelection>('live');
  const [bounceHistorySelection,setBounceHistorySelection]=useState<HistorySelection>('live');
  const [bounceHistoryDate,setBounceHistoryDate]=useState(()=>chileDate(Date.now()));
  const [openingConfigs,setOpeningConfigs]=useState<Record<string,OpeningImpulseConfig>>(()=>readPreference('open_markets_clean_impulse_configs',parseOpeningConfigs,{}));
  const [favorites,setFavorites]=useState<string[]>(()=>readPreference('open_markets_1020_favorites',symbolList,[]));
  const [favoriteDraft,setFavoriteDraft]=useState(''),[favoriteError,setFavoriteError]=useState('');
  const [favoritesOnly,setFavoritesOnly]=useState(false),[openingVisual050,setOpeningVisual050]=useState(false),[openingSound200,setOpeningSound200]=useState(false);
  const [soundOn,setSoundOn]=useState(()=>readPreference('open_markets_sound_on',value=>typeof value==='boolean'?value:undefined,true)),[volume,setVolume]=useState(()=>readPreference('open_markets_volume',value=>bounded(0,100)(value),80)),[soundReady,setSoundReady]=useState(false);
  const [bounceFilter,setBounceFilter]=useState<0|60|75|85>(0),[selectedBounce,setSelectedBounce]=useState<string|null>(null),[selectedOpening,setSelectedOpening]=useState<string|null>(null),[selectedAsia,setSelectedAsia]=useState<string|null>(null),[clock,setClock]=useState(Date.now());
  const [bounceGainPct,setBounceGainPct]=useState(()=>readPreference('open_markets_bounce_min_gain',value=>bounded(0)(value),0));
  const [bounceMaximumDropInput,setBounceMaximumDropInput]=useState(()=>String(readPreference('open_markets_bounce_maximum_drop_pct',value=>bounded(-100,0)(value),0)));
  const bounceMaximumDropPct=Number(bounceMaximumDropInput);
  const setBounceMaximumDropPct=(value:number)=>setBounceMaximumDropInput(String(value));
  const isBounceTab=tab==='bounce';
  const historySelection=isBounceTab?bounceHistorySelection:otherHistorySelection;
  const setHistorySelection=isBounceTab?setBounceHistorySelection:setOtherHistorySelection;
  const [bounceWindow,setBounceWindow]=useState<BounceWindowConfig>(()=>readPreference('open_markets_bounce_window',validBounceWindow,{...defaultBounceWindow}));
  const [editingBounce,setEditingBounce]=useState(false);
  const [asiaMovement,setAsiaMovement]=useState(()=>readPreference('open_markets_asia_movement',value=>bounded(0,100)(value),0));
  const [minimumMovementPct,setMinimumMovementPct]=useState(()=>readPreference('open_markets_minimum_movement_pct',value=>bounded(0,100)(value),0));
  const [accumulatedPeriod,setAccumulatedPeriod]=useState<number>(()=>readPreference('open_markets_accumulated_days',validAccumulated,1));
  const [seconds,setSeconds]=useState<Record<string,Candle[]>>({}),pending=useRef(new Set<string>()),secondAbort=useRef<AbortController|null>(null),first5FetchAt=useRef(new Map<string,number>());
  const [alerts,setAlerts]=useState<AlertRecord[]>([]),[unread,setUnread]=useState(0),originalTitle=useRef(document.title);
  const bounceAlertStates=useRef(new Map<string,BounceAlertState>()),premarketAlertStates=useRef(new Map<string,PremarketAlertState>()),openingAlertStates=useRef(new Map<string,OpeningAlertState>());
  const live=active&&historySelection==='live'&&tab!=='custom-date',marketTab:OpenMarketTab=tab==='custom-date'?'bounce':tab;
  const {rows,notice,progress,availableStocks}=useOpenMarketData(live,marketTab,asia,bounceWindow);
  const accumulatedSymbols=useMemo(()=>tab==='asia'?asia:availableStocks,[tab,availableStocks,asia]);
  const accumulated=useAccumulatedDays(active,accumulatedSymbols,accumulatedPeriod,clock);
  const rowList=useMemo(()=>(Object.values(rows) as MarketRow[]).sort((a,b)=>a.symbol.localeCompare(b.symbol)),[rows]);
  const lastDrops=useMemo(()=>new Map(rowList.map(row=>[row.symbol,rememberHistoricalDrop('openmarkets',row.symbol,latestMinuteDrop(row.bars,clock))])),[rowList,clock]);
  const start=sessionStart(marketTab,clock,bounceWindow),end=sessionEnd(marketTab,start,bounceWindow),usActive=live&&(tab==='opening'||isBounceTab);
  const bounceAnchor=bounceWindow.startTime,bounceTableName='Tabla Rebotes';
  const asiaOverlap=live&&tab==='asia'&&clock<=sessionEnd('asia',sessionStart('asia',clock));

  usePersistedPreference('open_markets_asia',asia);
  useSyncedPreference('open_markets_asia',symbolList,setAsia);
  usePersistedPreference('open_markets_clean_impulse_configs',openingConfigs);
  usePersistedPreference('open_markets_1020_favorites',favorites);
  useSyncedPreference('open_markets_1020_favorites',symbolList,setFavorites);
  usePersistedPreference('open_markets_sound_on',soundOn);
  usePersistedPreference('open_markets_volume',volume);
  usePersistedPreference('open_markets_asia_movement',asiaMovement);
  usePersistedPreference('open_markets_minimum_movement_pct',minimumMovementPct);
  usePersistedPreference('open_markets_accumulated_days',accumulatedPeriod);
  usePersistedPreference('open_markets_bounce_min_gain',bounceGainPct);
  usePersistedPreference('open_markets_bounce_maximum_drop_pct',bounceMaximumDropPct);
  usePersistedPreference('open_markets_bounce_window',bounceWindow);
  useEffect(()=>{if(!active)return;let timer:ReturnType<typeof setTimeout>;const tick=()=>{const now=Date.now();setClock(now);timer=setTimeout(tick,isBounceTab?Math.max(1,Math.min(10000,nextBounceBoundary(now,bounceWindow)-now)):10000);};tick();return()=>clearTimeout(timer);},[active,isBounceTab,bounceWindow.startTime]);
  useEffect(()=>{setSelectedBounce(null);setSelectedOpening(null);setSelectedAsia(null);stopAlertSounds();},[active,tab,historySelection]);
  useEffect(()=>{setSeconds({});first5FetchAt.current.clear();pending.current.clear();},[start,end]);
  useEffect(()=>{bounceAlertStates.current.clear();},[bounceGainPct]);
  useEffect(()=>{secondAbort.current?.abort();secondAbort.current=usActive?new AbortController():null;return()=>{secondAbort.current?.abort();secondAbort.current=null;};},[usActive,start,end,tab]);
  useEffect(()=>()=>{document.title=originalTitle.current;},[]);
  useEffect(()=>{document.title=unread>0?`(${unread}) Mercados abiertos`:originalTitle.current;},[unread]);

  const emitAlert=useCallback((record:Omit<AlertRecord,'at'>,withSound=true)=>{
    setAlerts(previous=>[{...record,at:Date.now()},...previous].slice(0,100));setUnread(previous=>previous+1);
    if(onDeliverAlert){
      const result=onDeliverAlert({record,withSound,soundOn,volume,soundReady});
      if(result.needsAudioUnlock)setSoundReady(false);
    }else if(withSound&&soundOn&&soundReady&&volume>0){if(alertAudioReady())playAlertSound('confirmation',volume/100);else setSoundReady(false);}
  },[soundOn,soundReady,volume,onDeliverAlert]);
  const onPremarketAlert=useCallback((alert:PremarketNotice)=>emitAlert(alert,alert.type!=='nuevo mínimo'),[emitAlert]);

  useEffect(()=>{
    if(!usActive)return;
    const controller=secondAbort.current;if(!controller)return;
    for(const row of rowList){if(!row.bars.length)continue;
      const first5End=Math.min(Date.now()-1,end,start+5*60000-1),first5Key=`${row.symbol}:${start}:first5`;
      if(first5End>=start&&first5End-(first5FetchAt.current.get(first5Key)??0)>=15000&&!pending.current.has(first5Key)){
        pending.current.add(first5Key);first5FetchAt.current.set(first5Key,first5End);
        void historicalCandles(row.symbol,'1s',start,first5End,controller.signal,()=>{},0).then(bars=>{if(controller.signal.aborted||!bars.length){first5FetchAt.current.delete(first5Key);return;}const groups:Record<string,Candle[]>={};for(const bar of bars){const minute=Math.floor(bar.time/60000)*60000,key=`${row.symbol}:${minute}`;(groups[key]??=[]).push(bar);}setSeconds(old=>({...old,...groups}));}).catch(()=>first5FetchAt.current.delete(first5Key)).finally(()=>pending.current.delete(first5Key));
      }
      const open=row.bars[0].open;
      let highest=0;
      for(const bar of row.bars){
        if(bar.time<start+5*60000)continue;
        if(bar.closeTime>=Date.now())continue;
        const bounceRelevant=isBounceTab&&bar.high>highest&&bar.high>=open*(1+bounceGainPct/100)&&bar.low<=open;
        highest=Math.max(highest,bar.high);
        if(!bounceRelevant)continue;
        const key=`${row.symbol}:${bar.time}`;
        if(!seconds[key]&&!pending.current.has(key)){
          pending.current.add(key);
          void historicalCandles(row.symbol,'1s',bar.time,bar.time+59999,controller.signal,()=>{}).then(bars=>{if(!controller.signal.aborted)setSeconds(old=>({...old,[key]:bars}));}).catch(()=>{}).finally(()=>pending.current.delete(key));
        }
      }
    }
  },[usActive,tab,rowList,seconds,start,end,bounceGainPct]);

  const sessions=useMemo(()=>new Map(rowList.map(row=>[row.symbol,row.price&&row.bars.length?evaluateSessionMetrics(row.bars,row.price,start,end):undefined])),[rowList,start,end]);
  const openingRows=useMemo(()=>usActive?rowList.map(row=>{const events=expandMinutes(row.bars,seconds,row.symbol,clock);return {symbol:row.symbol,row,events,session:row.price&&events.length?evaluateSessionMetrics(events,row.price,start,end):sessions.get(row.symbol),opening:row.price?evaluateOpeningImpulse(row.bars,events,row.price,start,Math.min(clock,end+1),openingConfigs[row.symbol]??{triggerPct:.8,filterPct:-.2}):undefined};}):[],[usActive,rowList,sessions,seconds,openingConfigs,start,end,clock]);
  useEffect(()=>{openingAlertStates.current.clear();},[openingConfigs]);
  const bounceRows=useMemo(()=>{
    if(!isBounceTab||clock<start)return [];
    const openingBySymbol=new Map(openingRows.map(item=>[item.symbol,item.opening]));
    return rowList.map(row=>{const reading=row.price&&row.bars.length?evaluateBounce(row.symbol,row.bars,row.price,Math.min(clock,end+1),expandMinutes(row.bars,seconds,row.symbol,clock),bounceGainPct):undefined;return {symbol:row.symbol,reading,session:sessions.get(row.symbol),opening:openingBySymbol.get(row.symbol)};});
  },[tab,clock,start,end,rowList,seconds,sessions,openingRows,bounceGainPct]);

  useEffect(()=>{
    if(!usActive||tab!=='opening')return;
    for(const item of openingRows){if(!item.opening)continue;const key=`${start}:${item.symbol}`,previous=openingAlertStates.current.get(key),result=advanceOpeningAlerts(previous,item.opening);
      openingAlertStates.current.set(key,result.state);
      if(clock>end)continue;
      const triggered:Array<{kind:string;at:number;label:string;value:number}>=[];
      for(const kind of result.alerts){if(kind==='formación'&&!openingVisual050)continue;
        const at=kind==='confirmado'?item.opening.triggerTime:kind==='fuerte'?item.opening.reached[1.5]:kind==='extensión'?item.opening.reached[2]:kind==='round trip'?item.opening.roundTripTime:item.opening.reached[.5];
        if(at===undefined||clock-at>(at<start+5*60000?30000:90000))continue;
        const label=kind==='confirmado'?'IMPULSO CONFIRMADO · REVISAR ENTRADA':kind==='fuerte'?'IMPULSO FUERTE':kind==='extensión'?'EXTENSION FUERTE':kind==='round trip'?'ROUND TRIP · VIGILAR REBOTE':'IMPULSO EN FORMACION';
        triggered.push({kind,at,label,value:kind==='round trip'?item.opening.currentPct:kind==='confirmado'?.8:kind==='fuerte'?1.5:kind==='extensión'?2:.5});
      }
      if(!triggered.length)continue;
      // Un solo aviso por símbolo y evaluación; los motivos simultáneos se agrupan y prioriza el de sonido habilitado.
      const primary=triggered.find(entry=>entry.kind==='confirmado'||(entry.kind==='extensión'&&openingSound200))??triggered[0];
      const ordered=[primary,...triggered.filter(entry=>entry!==primary)];
      emitAlert({symbol:item.symbol,source:'Apertura',type:ordered.map(entry=>entry.kind).join(' + '),value:Math.max(...ordered.map(entry=>entry.value)),text:`${item.symbol} · ${ordered.map(entry=>entry.label).join(' + ')} · ${time(primary.at)}`,price:item.row.price,quoteAt:item.row.quoteAt??item.row.updatedAt,observedAt:primary.at,episode:`Apertura:${ordered.map(entry=>entry.kind).join('+')}`},ordered.some(entry=>entry.kind==='confirmado'||(entry.kind==='extensión'&&openingSound200)));
    }
  },[usActive,tab,openingRows,start,end,clock,emitAlert,openingVisual050,openingSound200]);
  useEffect(()=>{
    if(!live||!isBounceTab)return;
    for(const {reading} of bounceRows){if(!reading)continue;const key=`${tab}:${start}:${end}:${reading.symbol}`,previous=bounceAlertStates.current.get(key),result=advanceBounceAlert(previous,reading);
      bounceAlertStates.current.set(key,result.state);
      if(previous&&result.triggered&&clock<=end)emitAlert({symbol:reading.symbol,source:'Rebotes',type:'rebote',value:reading.score,text:`${reading.symbol} - Señal de rebote activada - Puntuación ${reading.score}`,price:reading.currentPrice,quoteAt:rows[reading.symbol]?.quoteAt??clock,observedAt:clock,episode:'Rebotes:rebote'});
    }
  },[live,tab,bounceRows,start,end,clock,emitAlert,rows]);

  const openingColumns:MarketColumn<OpeningRow>[]=[
    {key:'symbol',label:'Símbolo',value:r=>r.symbol,render:r=><a target="_blank" rel="noreferrer" className="font-semibold text-amber-200" href={`https://www.binance.com/en/trade/${r.symbol.slice(0,-4)}_USDT?type=spot`}>{r.symbol}</a>},
    starColumn<OpeningRow>(r=>r.symbol,pins,togglePin),
    {key:'status',label:'Estado',value:r=>openingPriority(r.opening),render:r=>scored(openingPriority(r.opening),r.opening?.status??(r.row.error?'SIN DATOS':'ESPERANDO'))},
    {key:'action',label:'Acción',value:r=>openingPriority(r.opening),render:r=>scored(openingPriority(r.opening),r.opening?.action??'ESPERAR')},
    {key:'lastDrop',label:'Última caída inusual',value:r=>lastDrops.get(r.symbol)?.at,render:r=><LastDropCell drop={lastDrops.get(r.symbol)} now={clock}/>},
    {key:'favorite',label:'Favorito 10:20',value:r=>Number(favorites.includes(r.symbol)),render:r=><button aria-label={`${favorites.includes(r.symbol)?'Quitar':'Marcar'} favorito 10:20 ${r.symbol}`} aria-pressed={favorites.includes(r.symbol)} className={favorites.includes(r.symbol)?'text-amber-300':'text-slate-500'} onClick={e=>{e.stopPropagation();setFavorites(old=>old.includes(r.symbol)?old.filter(s=>s!==r.symbol):[...old,r.symbol]);}}>{favorites.includes(r.symbol)?'★':'☆'}</button>},
    ...commonColumns<OpeningRow>(r=>r.session,r=>r.symbol,accumulated),
    {key:'setup',label:'Setup limpio',value:r=>r.opening?.setup,render:r=>r.opening?.setup??'—'},
    {key:'triggerTime',label:'Trigger +0,80',value:r=>r.opening?.triggerTime,render:r=>time(r.opening?.triggerTime)},
    {key:'peakAfter',label:'Máximo posterior',value:r=>r.opening?.peakAfterTrigger,render:r=>price(r.opening?.peakAfterTrigger)},
    {key:'pullback',label:'Retroceso desde máximo',value:r=>r.opening?.maxPullbackFromPeakPct,render:r=>pct(r.opening?.maxPullbackFromPeakPct===undefined?undefined:-r.opening.maxPullbackFromPeakPct)},
    {key:'level150',label:'+1,50',value:r=>r.opening?.reached[1.5],render:r=>time(r.opening?.reached[1.5])},
    {key:'level200',label:'+2,00',value:r=>r.opening?.reached[2],render:r=>time(r.opening?.reached[2])},
    {key:'time200',label:'Tiempo a +2%',value:r=>r.opening?.timeTo[2],render:r=>r.opening?.timeTo[2]===undefined?'—':`${r.opening.timeTo[2]!.toFixed(0)} s`},
    {key:'aboveOpen',label:'Segundos sobre OPEN 1m',value:r=>r.opening?.first60?.aboveOpen,render:r=>r.opening?.first60?`${r.opening.first60.aboveOpen}/${r.opening.first60.observedSeconds}`:'—'},
    {key:'directionChanges',label:'Cambios dirección 1m',value:r=>r.opening?.first60?.directionChanges,render:r=>r.opening?.first60?.directionChanges??'—'},
    {key:'lowTime',label:'Hora mínimo',value:r=>r.session?.lowTime,render:r=>time(r.session?.lowTime)},
    {key:'highTime',label:'Hora máximo',value:r=>r.session?.highTime,render:r=>time(r.session?.highTime)},
    {key:'price',label:'Precio actual',value:r=>r.row.price,render:r=>price(r.row.price)},
    {key:'open',label:`Open ${OPENING_START}`,value:r=>r.opening?.open,render:r=>price(r.opening?.open)},
    {key:'distanceTrigger',label:'Distancia trigger %',value:r=>r.opening?.distanceFromTriggerPct,render:r=>pct(r.opening?.distanceFromTriggerPct)},
    {key:'time080',label:'Tiempo a +0,80',value:r=>r.opening?.timeTo[.8],render:r=>r.opening?.timeTo[.8]===undefined?'—':`${r.opening.timeTo[.8]!.toFixed(0)} s`},
    {key:'time150',label:'Tiempo a +1,50',value:r=>r.opening?.timeTo[1.5],render:r=>r.opening?.timeTo[1.5]===undefined?'—':`${r.opening.timeTo[1.5]!.toFixed(0)} s`},
    {key:'roundTrip',label:'Round trip',value:r=>r.opening?.roundTripTime,render:r=>time(r.opening?.roundTripTime)},
  ];
  const bounceColumns:MarketColumn<BounceRow>[]=[
    {key:'symbol',label:'Símbolo',value:r=>r.symbol,render:r=><a target="_blank" rel="noreferrer" className="font-semibold text-amber-200" href={`https://www.binance.com/en/trade/${r.symbol.slice(0,-4)}_USDT?type=spot`} onClick={e=>e.stopPropagation()}>{r.symbol}</a>},
    starColumn<BounceRow>(r=>r.symbol,pins,togglePin),
    {key:'score',label:'Puntuación',accessibleLabel:'Puntuación (Score)',value:r=>r.reading?.score,render:r=>r.reading?<><strong className="text-amber-300">{r.reading.score}/100</strong><small className="block text-slate-400">Subió {pct(r.reading.initialGainPct)} desde apertura · después cayó {magnitudePct(r.reading.dropFromPeakPct)} · ahora está {pct(r.reading.recoveryPct)} desde ese mínimo</small></>:'—'},
    {key:'openingCandidate',label:'Candidato desde OPEN',value:r=>r.opening?.roundTrip?openingPriority(r.opening):undefined,render:r=>r.opening?.roundTrip?scored(openingPriority(r.opening),r.opening.status):'—'},
    {key:'status',label:'Estado',value:r=>r.reading?.score,render:r=>r.reading?scored(r.reading.score,r.reading.status):r.session?'SIN PATRÓN DE REBOTE':'SIN DATOS'},
    {key:'action',label:'Acción',value:r=>r.reading?.score,render:r=>r.reading?scored(r.reading.score,r.reading.action):'ESPERAR'},
    {key:'lastDrop',label:'Última caída inusual',value:r=>lastDrops.get(r.symbol)?.at,render:r=><LastDropCell drop={lastDrops.get(r.symbol)} now={clock}/>},
    ...commonColumns<BounceRow>(r=>r.session,r=>r.symbol,accumulated),
    {key:'sessionLowTime',label:'Hora mínimo sesión',value:r=>r.session?.lowTime,render:r=>time(r.session?.lowTime)},
    {key:'sessionHighTime',label:'Hora máximo sesión',value:r=>r.session?.highTime,render:r=>time(r.session?.highTime)},
    {key:'initialGain',label:`Subida desde OPEN ${bounceAnchor}`,value:r=>r.session?.highPct,render:r=>pct(r.session?.highPct)},
    {key:'dropPeak',label:'Caída después de subir',value:r=>r.reading?Math.abs(r.reading.dropFromPeakPct):undefined,render:r=>magnitudePct(r.reading?.dropFromPeakPct)},
    {key:'belowOpen',label:'Caída bajo apertura',value:r=>r.reading?.belowOpenPct,render:r=>pct(r.reading?.belowOpenPct)},
    {key:'recovery',label:'Recuperación desde mínimo',value:r=>r.reading?.recoveryPct,render:r=>pct(r.reading?.recoveryPct)},
    {key:'potential',label:'Potencial',value:r=>r.reading?.potentialToPreviousPeakPct,render:r=>pct(r.reading?.potentialToPreviousPeakPct)},
    {key:'price',label:'Precio actual',value:r=>r.session?.currentPrice,render:r=>price(r.session?.currentPrice)},
    {key:'dynamicLow',label:'Mínimo dinámico',value:r=>r.reading?.dynamicLowPrice,render:r=>price(r.reading?.dynamicLowPrice)},
    {key:'lowTime',label:'Hora mínimo',value:r=>r.reading?.dynamicLowTime,render:r=>time(r.reading?.dynamicLowTime)},
    {key:'minutesLow',label:'Minutos desde mínimo',value:r=>r.reading?.minutesSinceDynamicLow,render:r=>r.reading?.minutesSinceDynamicLow.toFixed(1)??'—'},
    {key:'peak',label:'Máximo previo · hora',value:r=>r.reading?.initialPeakPrice,render:r=><>{price(r.reading?.initialPeakPrice)} <small className="block text-slate-400">{time(r.reading?.initialPeakTime)}</small></>},
    {key:'activity',label:'Actividad',value:r=>r.reading?.activityPoints,render:r=>r.reading?`${r.reading.nonzeroMinutes}/5 · ${r.reading.activityPoints.toFixed(1)}/10`:'—'},
  ];
  const asiaRows:AsiaRow[]=asia.map(symbol=>{const row=rows[symbol],session=row?.price&&row.bars.length?evaluateSessionMetrics(row.bars,row.price,start,end):undefined;
    return {symbol,row,session,action:asiaMovement>0&&Math.abs(session?.changePct??0)>=asiaMovement?'VIGILAR':'OBSERVAR'};});
  const asiaColumns:MarketColumn<AsiaRow>[]=[
    {key:'symbol',label:'Símbolo',value:r=>r.symbol,render:r=><a target="_blank" rel="noreferrer" className="font-semibold text-amber-200" href={`https://www.binance.com/en/trade/${r.symbol.slice(0,-4)}_USDT?type=spot`}>{r.symbol}</a>},
    starColumn<AsiaRow>(r=>r.symbol,pins,togglePin),
    {key:'action',label:'Acción',value:r=>asiaPriority(r),render:r=>scored(asiaPriority(r),r.action)},
    {key:'lastDrop',label:'Última caída inusual',value:r=>lastDrops.get(r.symbol)?.at,render:r=><LastDropCell drop={lastDrops.get(r.symbol)} now={clock}/>},
    ...commonColumns<AsiaRow>(r=>r.session,r=>r.symbol,accumulated),
    {key:'lowTime',label:'Hora mínimo',value:r=>r.session?.lowTime,render:r=>time(r.session?.lowTime)},
    {key:'highTime',label:'Hora máximo',value:r=>r.session?.highTime,render:r=>time(r.session?.highTime)},
    {key:'price',label:'Precio actual',value:r=>r.row?.price,render:r=>price(r.row?.price)},
    {key:'underlying',label:'Subyacente',value:r=>names.get(r.symbol),render:r=>names.get(r.symbol)??'—'},
    {key:'startPrice',label:'Precio inicio',value:r=>r.session?.startPrice,render:r=>price(r.session?.startPrice)},
    {key:'highPrice',label:'Máximo',value:r=>r.session?.highPrice,render:r=>price(r.session?.highPrice)},
    {key:'lowPrice',label:'Mínimo',value:r=>r.session?.lowPrice,render:r=>price(r.session?.lowPrice)},
    {key:'volume',label:'Volumen',value:r=>r.row?.bars.reduce((sum,c)=>sum+c.volume,0),render:r=>r.row?.bars.reduce((sum,c)=>sum+c.volume,0).toFixed(2)??'—'},
  ];
  const openingShown=openingRows.filter(r=>(!favoritesOnly||favorites.includes(r.symbol))&&(pins.includes(r.symbol)||meetsMinimumMovement(r.session,minimumMovementPct)));
  const openingRank=(reading?:OpeningImpulseReading)=>openingPriority(reading)??-1;
  const shownBounce=bounceRows.filter(r=>meetsMaximumDrop(r.session,bounceMaximumDropPct)&&(bounceFilter===0||!!r.reading&&r.reading.score>=bounceFilter)&&(bounceGainPct===0||r.session!==undefined&&r.session.highPrice>=r.session.startPrice*(1+bounceGainPct/100))&&meetsMinimumMovement(r.session,minimumMovementPct)),shownAsia=asiaRows.filter(r=>pins.includes(r.symbol)||meetsMinimumMovement(r.session,minimumMovementPct)),selectedReading=bounceRows.find(r=>r.symbol===selectedBounce&&r.reading),openingDetail=openingRows.find(r=>r.symbol===selectedOpening),asiaDetail=asiaRows.find(r=>r.symbol===selectedAsia);
  const addFavorite=()=>{const input=favoriteDraft.toUpperCase().replace(/[^A-Z0-9]/g,''),match=catalog.assets.find(asset=>asset.underlying===input||asset.asset===input||asset.symbol===input),symbol=match?.symbol??(input.endsWith('USDT')?input:`${input}USDT`);if(!availableStocks.includes(symbol)){setFavoriteError('El bStock no está en el catálogo disponible.');return;}setFavorites(old=>old.includes(symbol)?old:[...old,symbol]);setFavoriteDraft('');setFavoriteError('');};
  const addAsia=()=>{const value=asiaDraft.toUpperCase().replace(/[^A-Z0-9]/g,''),match=catalog.assets.find(asset=>asset.underlying===value||asset.asset===value||asset.symbol===value),symbol=match?.symbol??(value.endsWith('USDT')?value:`${value}USDT`);if(value&&!asia.includes(symbol))setAsia(old=>[...old,symbol]);setAsiaDraft('');};
  if(!active)return null;
  return <section className="space-y-4" aria-label="Mercados abiertos">
    <MarketSessionBar tabs={tabs} tab={tab} onSelect={setTab} stateLabel={tab==='custom-date'?'PERSONALIZADO':historySelection==='live'?isBounceTab&&!bounceWindow.live&&clock>end?'FINALIZADO':'EN VIVO':'HISTÓRICO'} timeLabel={`${chileDate(clock)} ${chileTime(clock,false)}`} />
    <p className="text-xs text-slate-500">Las cifras de 0 a 100 ordenan la prioridad técnica del estado y la acción; no son probabilidades de subida. En rebotes se favorece una caída más profunda que aún no haya recuperado el OPEN {bounceAnchor}.</p>

    {isBounceTab&&<div className="space-y-2 rounded-xl border border-amber-500/30 bg-slate-900 p-3" data-testid="bounce-schedule-panel">
      <p className="text-xs text-slate-200" data-testid="bounce-applied-schedule">Horario aplicado: <strong>{bounceAnchor}</strong> → {bounceWindow.live ? 'en vivo hasta ahora' : `${bounceWindow.endTime} (fin exclusivo)`} · Hora de Chile (America/Santiago){!bounceWindow.live && bounceWindow.endTime <= bounceAnchor ? ' · cruza medianoche' : ''}.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} aria-expanded={editingBounce} aria-controls="bounce-window-editor" onClick={() => setEditingBounce(value => !value)}>Editar horario</button>
        <button type="button" className={button} onClick={() => { const select = document.getElementById('bounce-session-select') as HTMLSelectElement | null; select?.focus(); select?.scrollIntoView({ block: 'center' }); }}>Ver sesión</button>
      </div>
      <BouncePresets window={bounceWindow} onApply={setBounceWindow} buttonClass={button} />
      <fieldset id="bounce-window-editor" hidden={!editingBounce} className="rounded-xl border border-amber-500/30 bg-slate-900 p-3 space-y-2">
      <legend className="px-2 text-sm font-semibold text-amber-200">Horario de rebotes · Chile</legend>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label>Desde <input aria-label="Hora inicial de rebotes" type="time" className="ml-1 rounded border border-slate-700 bg-slate-950 p-2" value={bounceWindow.startTime} onChange={e=>{if(validBounceTime(e.target.value))setBounceWindow(old=>({...old,startTime:e.target.value}));}}/></label>
        <label>Hasta <select aria-label="Fin de rebotes" className="ml-1 rounded border border-slate-700 bg-slate-950 p-2" value={bounceWindow.live?'live':'fixed'} onChange={e=>setBounceWindow(old=>({...old,live:e.target.value==='live'}))}><option value="live">En vivo</option><option value="fixed">Hora de término</option></select></label>
        {!bounceWindow.live&&<label>Hora de término <input aria-label="Hora final de rebotes" type="time" className="ml-1 rounded border border-slate-700 bg-slate-950 p-2" value={bounceWindow.endTime} onChange={e=>{if(validBounceTime(e.target.value))setBounceWindow(old=>({...old,endTime:e.target.value}));}}/></label>}
      </div>
      <p className="text-xs text-slate-400">Usa el inicio más reciente: si la hora elegida aún no llega hoy, comienza ayer. Una hora final igual o anterior al inicio termina al día siguiente. La hora final es exclusiva. En vivo actualiza hasta ahora; al elegir una hora final, conserva el cierre del tramo cuando termina. Los horarios guardados incluyen el inicio y el modo de término.</p>
      </fieldset>
    </div>}
    {isBounceTab&&<label className="flex flex-wrap items-center gap-2 text-xs text-slate-300">Caída máxima ≤ <input aria-label="Caída máxima en Rebotes (%)" type="number" min="-100" max="0" step="0.1" value={bounceMaximumDropInput} onBlur={()=>{if(bounceMaximumDropInput==='')setBounceMaximumDropPct(0);}} onChange={event=>{const value=event.target.valueAsNumber;if(event.target.value===''||Number.isFinite(value)&&value>=-100&&value<=0)setBounceMaximumDropInput(event.target.value);}} className="w-24 rounded border border-slate-700 bg-slate-900 p-2"/>%<span className="text-slate-500">0% sin filtro. −3% muestra caídas de 3% o más desde el OPEN de las {bounceAnchor} hasta el mínimo de la ventana, aunque después hayan rebotado. Se aplica también a las estrellas.</span></label>}
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300"><span>Movimiento mínimo mostrado:</span>{[0,.5,1,2,3,5,10].map(value=><button key={value} aria-pressed={minimumMovementPct===value} className={`${button} ${minimumMovementPct===value?'border-amber-400 text-amber-200':''}`} onClick={()=>setMinimumMovementPct(value)}>{value===0?'Todos':`≥${value}%`}</button>)}<label>Otro <input aria-label="Movimiento mínimo en Mercados abiertos" type="number" min="0" max="100" step="0.1" value={minimumMovementPct} onChange={event=>{const value=event.target.valueAsNumber;if(Number.isFinite(value)&&value>=0&&value<=100)setMinimumMovementPct(value);}} className="ml-1 w-20 rounded border border-slate-700 bg-slate-900 p-2"/>%</label><span className="text-slate-500">Máx subida, caída, recorrido mínimo–máximo o recuperación; basta uno. {isBounceTab?'También se aplica a las estrellas.':'Las estrellas siguen visibles.'}</span></div>
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300"><label>Acumulado actual <select aria-label="Días acumulados en Mercados abiertos" value={accumulatedPeriod} onChange={event=>setAccumulatedPeriod(Number(event.target.value))} className="ml-1 rounded border border-slate-700 bg-slate-900 p-2">{accumulatedPeriods.map(days=><option key={days} value={days}>{days}d</option>)}</select></label><span className="text-slate-500">1d = 24 horas; variación compuesta desde la referencia hasta el precio Spot actual. Referencia renovada cada 5 min.</span></div>
    {tab!=='custom-date'&&<div className="flex flex-wrap items-center gap-2 text-xs text-slate-300"><label className="flex items-center gap-2">Ver sesión <select id="bounce-session-select" aria-label="Ver sesión de Mercados abiertos" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={historySelection} onChange={e=>setHistorySelection(e.target.value as HistorySelection)}>{(isBounceTab?([['live','Sesión actual'],[`date:${bounceHistoryDate}`,'Fecha específica']] as [HistorySelection,string][]):historyOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{isBounceTab&&historySelection!=='live'&&<label className="flex items-center gap-2">Fecha de inicio <input aria-label="Fecha de sesión de Rebotes" type="date" max={chileDate(clock)} value={bounceHistoryDate} onChange={event=>{const date=event.target.value;setBounceHistoryDate(date);setBounceHistorySelection(`date:${date}`);}} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"/></label>}<span className="text-slate-500">{isBounceTab?'Elige la fecha de inicio en Chile; se aplican las horas de inicio y término configuradas.':'Las sesiones anteriores se muestran según la fecha de inicio en Chile.'}</span></div>}
    {tab!=='custom-date'&&historySelection==='live'&&<MarketSessionStatus start={start} end={end} now={clock} partial={Object.values(rows).some(row=>(row as {error?:string}).error)} label={marketTabNames[tab]} schedule={marketSessionDefinition(marketTab,bounceWindow).schedule} />}
    {tab==='custom-date'?<section id="market-panel-custom-date" role="tabpanel" aria-labelledby="market-tab-custom-date" aria-label="Submódulo Fechas personalizadas" data-market-section="custom-date" className="min-w-0 space-y-4"><CustomDateDashboard pins={pins} togglePin={togglePin} minimumMovementPct={minimumMovementPct} accumulated={accumulated}/></section>:historySelection==='live'?<>
    <p className="text-xs text-slate-400" role="status">{notice} · Consultados {progress.done}/{progress.total}</p>
    <div className="flex flex-wrap items-center gap-3 text-xs"><label className="flex items-center gap-1"><input type="checkbox" checked={soundOn} onChange={e=>{setSoundOn(e.target.checked);if(!e.target.checked)stopAlertSounds();}}/>Sonido ON/OFF</label><label>Volumen <input type="range" min="0" max="100" value={volume} onChange={e=>setVolume(+e.target.value)}/>{volume}%</label><button className={button} onClick={()=>{void activateAlertAudio().then(ok=>{setSoundReady(ok);if(ok&&volume>0)playAlertSound('confirmation',volume/100);});}}>{soundReady?'Test sonido':'Activar alertas de sonido'}</button><button className={button} onClick={()=>setUnread(0)}>Marcar alertas como vistas {unread?`(${unread})`:''}</button></div>
    {!!alerts.length&&<div className="rounded-xl border border-amber-500/30 bg-slate-900 p-3 text-xs"><h3 className="font-semibold">Alertas recientes</h3><div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">{alerts.slice(0,8).map((alert,index)=><span key={`${alert.at}:${alert.symbol}:${index}`} className={clock-alert.at<20_000?'text-amber-200':'text-slate-400'}>{time(alert.at)} · {alert.source} · {alert.text}</span>)}</div></div>}
    {(tab==='crypto'||asiaOverlap)&&<section id={tab==='crypto'?'market-panel-crypto':undefined} role={tab==='crypto'?'tabpanel':undefined} aria-labelledby={tab==='crypto'?'market-tab-crypto':undefined} aria-label="Submódulo Premarket" data-market-section="crypto" className="min-w-0 space-y-4"><PremarketDashboard rows={rows} availableStocks={availableStocks} now={clock} lastDrops={lastDrops} alertStates={premarketAlertStates} onAlert={onPremarketAlert} recentAlerts={alerts} visible={tab==='crypto'} pins={pins} togglePin={togglePin} minimumMovementPct={minimumMovementPct} accumulated={accumulated}/></section>}
    {tab==='opening'&&<MarketSection tab="opening" label="Apertura"><OpeningToolbar now={clock} readings={openingRows.map(r=>r.opening)} favorites={favorites} favoriteDraft={favoriteDraft} favoriteError={favoriteError} onFavoriteDraft={setFavoriteDraft} onAddFavorite={addFavorite} onRemoveFavorite={symbol=>setFavorites(old=>old.filter(s=>s!==symbol))} favoritesOnly={favoritesOnly} onFavoritesOnly={setFavoritesOnly} visual050={openingVisual050} onVisual050={setOpeningVisual050} sound200={openingSound200} onSound200={setOpeningSound200} pins={pins}/><SortableMarketTable name={`Tabla Apertura ${OPENING_START}`} rows={openingShown} columns={openingColumns} rowKey={r=>r.symbol} summaryKeys={['symbol','star','status','action','nowPct']} defaultCompare={(a,b)=>Number(favorites.includes(b.symbol))-Number(favorites.includes(a.symbol))||openingRank(b.opening)-openingRank(a.opening)||(b.opening?.currentPct??-1e9)-(a.opening?.currentPct??-1e9)} onRowClick={r=>setSelectedOpening(r.symbol)} rowClassName={r=>alerts.some(a=>a.source==='Apertura'&&a.symbol===r.symbol&&clock-a.at<20_000)?'bg-amber-900/30':''}/><p className="text-xs text-slate-500">+0,80% antes de −0,20% confirma solo el setup limpio. Si ambos umbrales aparecen en una vela sin orden verificable, se indica «ORDEN NO VERIFICABLE». Rebotes conserva su propia fórmula.</p></MarketSection>}
    {isBounceTab&&<MarketSection tab="bounce" label="Rebotes"><p className="text-xs text-slate-400">Ventana Chile: {chileDate(start)} {bounceAnchor} → {bounceWindow.live?`En vivo (${chileDate(Math.min(clock,end))} ${chileTime(Math.min(clock,end),false)})`:`${chileDate(end+1)} ${chileTime(end+1,false)} (fin exclusivo)`} · OPEN de las {bounceAnchor}.</p><div className="flex flex-wrap gap-2 text-xs items-center"><label className="flex items-center gap-1" title="0% muestra todas las acciones, incluidas las que aún no tienen patrón de rebote">Subida mínima desde OPEN {bounceAnchor} <input aria-label={`Subida mínima desde OPEN ${bounceAnchor}`} type="number" min="0" step="0.05" className="w-20 rounded bg-slate-900 p-1" value={bounceGainPct} onChange={e=>{const value=e.target.valueAsNumber;if(Number.isFinite(value)&&value>=0)setBounceGainPct(value);}}/>%</label><span>0% no exige subida previa. Sin patrón confirmado se muestra sin puntuaci?n. Los filtros se combinan y se aplican al editar. TODOS quita los filtros de puntuaci?n, subida, caída y movimiento.</span><span>Mostrar:</span>{([0,60,75,85] as const).map(n=><button key={n} className={`${button} ${bounceFilter===n?'border-amber-400':''}`} aria-pressed={bounceFilter===n} onClick={()=>{setBounceFilter(n);if(n===0){setBounceGainPct(0);setBounceMaximumDropPct(0);setMinimumMovementPct(0);}}}>{n===0?'TODOS':`${n}+`}</button>)}</div><div className="rounded-xl border border-amber-500/30 bg-slate-900 p-3 text-xs"><strong>Candidatos por round trip desde OPEN ({openingRows.filter(r=>r.opening?.status==='CANDIDATO REBOTE').length})</strong><div className="mt-1 flex flex-wrap gap-3">{openingRows.filter(r=>r.opening?.status==='CANDIDATO REBOTE').map(r=><span key={r.symbol}>{r.symbol} · volvió al OPEN {time(r.opening?.roundTripTime)}{bounceRows.some(b=>b.symbol===r.symbol&&b.reading)?' · evaluación de rebote disponible':' · puntuaci?n de rebote pendiente'}</span>)}</div></div><SortableMarketTable name={bounceTableName} rows={shownBounce} columns={bounceColumns} rowKey={r=>r.symbol} summaryKeys={['symbol','star','score','status','nowPct']} defaultCompare={(a,b)=>(b.reading?.score??-1)-(a.reading?.score??-1)||(b.reading?.recoveryPct??-1e9)-(a.reading?.recoveryPct??-1e9)||(b.session?.highPct??-1e9)-(a.session?.highPct??-1e9)} onRowClick={r=>setSelectedBounce(r.symbol)} rowClassName={r=>alerts.some(a=>a.symbol===r.symbol&&clock-a.at<20_000)?'bg-amber-900/30':''}/>{selectedReading?.reading&&<div className="rounded-xl border border-amber-500/40 bg-slate-900 p-4 text-xs space-y-2"><div className="flex justify-between"><strong>{selectedReading.reading.symbol} · detalle</strong><button onClick={()=>setSelectedBounce(null)}>Cerrar ×</button></div><div className="flex flex-wrap gap-x-5 gap-y-1"><span>Temporalidad {bounceAnchor} → {bounceWindow.live?'En vivo':`${bounceWindow.endTime} (fin exclusivo)`}</span><span>Inicio {price(selectedReading.session?.startPrice)}</span><span>Actual {price(selectedReading.reading.currentPrice)}</span><span>Máximo sesión {price(selectedReading.session?.highPrice)} · {time(selectedReading.session?.highTime)}</span><span>Mínimo sesión {price(selectedReading.session?.lowPrice)} · {time(selectedReading.session?.lowTime)}</span><span>Ahora {pct(selectedReading.session?.changePct)}</span><span>Máx subida {pct(selectedReading.session?.highPct)}</span><span>Máx caída {pct(selectedReading.session?.lowPct)}</span><span>Desde mínimo {pct(selectedReading.session?.recoveryPct)}</span><span>Bajo máximo {pct(selectedReading.session?.belowHighPct)}</span><span>OPEN {bounceAnchor} {price(selectedReading.reading.open1030)}</span><span>Máximo previo {price(selectedReading.reading.initialPeakPrice)}</span><span>Hora máximo previo {time(selectedReading.reading.initialPeakTime)}</span><span>Subida desde OPEN {bounceAnchor} {pct(selectedReading.reading.initialGainPct)}</span><span>Mínimo posterior {price(selectedReading.reading.dynamicLowPrice)}</span><span>Hora mínimo posterior {time(selectedReading.reading.dynamicLowTime)}</span><span>Caída después de subir {magnitudePct(selectedReading.reading.dropFromPeakPct)} (del máximo al mínimo siguiente)</span><span>below_open_pct {pct(selectedReading.reading.belowOpenPct)}</span><span>recovery_pct {pct(selectedReading.reading.recoveryPct)}</span><span>potential_to_previous_peak_pct {pct(selectedReading.reading.potentialToPreviousPeakPct)}</span><span>minutes_since_dynamic_low {selectedReading.reading.minutesSinceDynamicLow.toFixed(2)}</span></div><p>Initial strength {selectedReading.reading.initialStrengthPoints.toFixed(2)}/20 · Round trip {selectedReading.reading.roundTripPoints.toFixed(2)}/15 · Recovery {selectedReading.reading.recoveryPoints.toFixed(2)}/35 · Structure {selectedReading.reading.structurePoints}/20 · Activity {selectedReading.reading.activityPoints.toFixed(2)}/10 · Profundidad +{selectedReading.reading.depthPoints}/20 · Recuperado del tramo bajo OPEN {(selectedReading.reading.recoveredShare*100).toFixed(0)}% · Penalties −{selectedReading.reading.penalties} · Total {selectedReading.reading.score}/100</p><button className={button} onClick={()=>{const key=`${tab}:${start}:${end}:${selectedReading.reading.symbol}`,result=advanceBounceAlert(bounceAlertStates.current.get(key),selectedReading.reading,true);bounceAlertStates.current.set(key,result.state);}}>Rearmar alerta</button></div>}</MarketSection>}
    {tab==='asia'&&<MarketSection tab="asia" label="Asia"><div className="flex flex-wrap gap-2 items-center text-xs">{asia.map(symbol=><button key={symbol} className={button} onClick={()=>setAsia(old=>old.filter(s=>s!==symbol))}>{names.get(symbol)??symbol} ×</button>)}<input aria-label="Agregar activo Asia" className="rounded border border-slate-700 bg-slate-900 px-2" placeholder="BABA, KORU, EWY, SKHY" value={asiaDraft} onChange={e=>setAsiaDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')addAsia();}}/><button className={button} onClick={addAsia}>Agregar</button><label>Vigilar desde cambio ±<input type="number" min="0" step="0.1" className="ml-1 w-16 rounded bg-slate-900 p-1" value={asiaMovement} onChange={e=>setAsiaMovement(Math.max(0,+e.target.value||0))}/>% (0 = solo observar)</label></div><SortableMarketTable name="Tabla Asia" rows={shownAsia} columns={asiaColumns} rowKey={r=>r.symbol} summaryKeys={['symbol','star','action','nowPct','price']} onRowClick={r=>setSelectedAsia(r.symbol)}/></MarketSection>}
    {openingDetail&&tab==='opening'&&<OpeningDetail symbol={openingDetail.symbol} reading={openingDetail.opening} session={openingDetail.session} config={openingConfigs[openingDetail.symbol]??{triggerPct:.8,filterPct:-.2}} onConfigChange={next=>setOpeningConfigs(old=>({...old,[openingDetail.symbol]:next}))} sound200={openingSound200} visual050={openingVisual050} onClose={()=>setSelectedOpening(null)}/>}
    {asiaDetail&&tab==='asia'&&<div className="rounded-xl border border-amber-500/40 bg-slate-900 p-4 text-xs space-y-2"><div className="flex justify-between"><strong>{asiaDetail.symbol} · detalle Asia</strong><button onClick={()=>setSelectedAsia(null)}>Cerrar ×</button></div><div className="flex flex-wrap gap-x-5 gap-y-1"><span>Temporalidad 21:00–05:00</span><span>Acción {asiaDetail.action}</span><span>Precio inicio {price(asiaDetail.session?.startPrice)}</span><span>Precio actual {price(asiaDetail.row?.price)}</span><span>Máximo {price(asiaDetail.session?.highPrice)} · {time(asiaDetail.session?.highTime)}</span><span>Mínimo {price(asiaDetail.session?.lowPrice)} · {time(asiaDetail.session?.lowTime)}</span><span>Ahora {pct(asiaDetail.session?.changePct)}</span><span>Máx subida {pct(asiaDetail.session?.highPct)}</span><span>Máx caída {pct(asiaDetail.session?.lowPct)}</span><span>Desde mínimo {pct(asiaDetail.session?.recoveryPct)}</span><span>Bajo máximo {pct(asiaDetail.session?.belowHighPct)}</span></div></div>}
    </>:<MarketSection tab={marketTab} label={`Histórico de ${marketTabNames[marketTab]}`}><HistoricalSessionsView tab={tab} selection={historySelection} asia={asia} now={clock} pins={pins} togglePin={togglePin} minimumMovementPct={minimumMovementPct} accumulated={accumulated} bounceWindow={bounceWindow} bounceMaximumDropPct={bounceMaximumDropPct}/></MarketSection>}
  </section>;
}
