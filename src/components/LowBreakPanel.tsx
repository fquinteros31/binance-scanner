import { marketFeed } from '../services/marketFeed';
import { useEffect, useRef, useState } from 'react';
import { historicalCandles } from '../historical/binance';
import { marketClient } from '../services/market';
import { asRecord, pickBoolean, pickNumber, readPreference } from '../services/preferences';
import { usePersistedPreference } from '../services/usePersistedPreference';
import { HOUR, LowBreakMonitor, lowReference, type LowBreakEvent, type LowReference } from '../utils/lowBreak';

type Config = { enabled: boolean; days: number[]; proximity: number; retention: number };
const defaults: Config = { enabled: true, days: [7, 14, 30, 60], proximity: 5, retention: 30 };
function parseConfig(value: unknown): Config | undefined {
  const c = asRecord(value);
  if (!c) return undefined;
  const days = Array.isArray(c.days) && c.days.length === 4 && c.days.every(d => Number.isInteger(d) && d >= 1 && d <= 90) ? c.days as number[] : defaults.days;
  const proximity = pickNumber(c.proximity, defaults.proximity, 0, 100);
  const retention = pickNumber(c.retention, defaults.retention, 1, 1440);
  return { enabled: pickBoolean(c.enabled, defaults.enabled), days, proximity, retention: Number.isInteger(retention) ? retention : defaults.retention };
}
function load(): Config {
  return readPreference('bstocks_low_break_v1', parseConfig, defaults);
}
const format = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 });
const date = (at: number) => new Date(at).toLocaleString('es-CL', { timeZone: 'America/Santiago' });
export function LowBreakPanel({ active, symbols, onAlert, onVisibleEvents, onEnabledChange }: { active: boolean; symbols: Set<string>; onAlert: (event: LowBreakEvent) => void; onVisibleEvents?: (events: LowBreakEvent[]) => void; onEnabledChange?: (enabled: boolean) => void }) {
  const [config, setConfig] = useState(load), [events, setEvents] = useState<LowBreakEvent[]>([]), [now, setNow] = useState(Date.now), [status, setStatus] = useState('Preparando mínimos…');
  const handler = useRef(onAlert); handler.current = onAlert;
  const configRef = useRef(config); configRef.current = config;
  const monitor = useRef(new LowBreakMonitor());
  const references = useRef(new Map<string, LowReference>());
  const symbolKey = [...symbols].sort().join(','), daysKey = [...new Set<number>(config.days)].sort((a,b)=>a-b).join(',');
  usePersistedPreference('bstocks_low_break_v1', config);
  useEffect(() => { onEnabledChange?.(config.enabled); }, [config.enabled, onEnabledChange]);
  useEffect(() => {
    monitor.current = new LowBreakMonitor(); setEvents([]);
  }, [daysKey, config.proximity, config.enabled]);
  useEffect(() => {
    if (!active || !config.enabled) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    references.current.clear();
    const run = async () => {
      const anchor = Math.floor(Date.now() / HOUR) * HOUR, days = daysKey.split(',').map(Number), requested = symbolKey ? symbolKey.split(',') : [];
      let cursor = 0, done = 0, partial = 0, failed = 0;
      setStatus('Cargando mínimos…');
      try {
        const allowed = await marketClient.symbols(controller.signal);
        const stocks = requested.filter(s => allowed.has(s));
        await Promise.all(Array.from({ length: 2 }, async () => {
          while (cursor < stocks.length && !controller.signal.aborted) {
            const symbol = stocks[cursor++];
            try {
              const bars = await historicalCandles(symbol, '1h', anchor - Math.max(...days) * 24 * HOUR, anchor - 1, controller.signal, undefined, HOUR);
              if (controller.signal.aborted) return;
              for (const period of days) {
                const ref = lowReference(bars, period, anchor), key = `${symbol}:${period}`;
                if (ref) references.current.set(key, ref); else { references.current.delete(key); partial++; }
              }
            } catch { if (controller.signal.aborted) return; failed++; }
            done++;
            if (!controller.signal.aborted) setStatus(`Mínimos cargados ${done}/${stocks.length} · ${partial} períodos sin historial completo · ${failed} errores`);
          }
        }));
        if (!stocks.length && !controller.signal.aborted) setStatus('No hay bStocks Spot disponibles.');
      } catch { if (!controller.signal.aborted) setStatus('No se pudieron cargar los mínimos; se reintentará.'); }
      if (!controller.signal.aborted) timer = setTimeout(run, failed || !done ? 60_000 : Math.max(1000, anchor + HOUR - Date.now()));
    };
    void run();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, config.enabled, daysKey, symbolKey]);
  useEffect(() => {
    if (!active || !config.enabled) return;
    const unsubscribe=marketFeed.subscribe(items=>{
      const time=Date.now(), additions:LowBreakEvent[]=[], days=[...new Set(configRef.current.days)];
      for(const ticker of items){
        if(!symbols.has(ticker.symbol))continue;
        for(const period of days){
          const ref=references.current.get(`${ticker.symbol}:${period}`);if(!ref)continue;
          const event=monitor.current.update(ticker.symbol,period,+ticker.lastPrice,+ticker.closeTime,time,ref,configRef.current.proximity);
          if(event)additions.push(event);
        }
      }
      if(additions.length){
        setEvents(old=>[...additions,...old].filter((e,i,all)=>time-e.at<configRef.current.retention*60000&&all.findIndex(a=>a.symbol===e.symbol&&a.days===e.days)===i).slice(0,300));
        for(const event of additions)handler.current(event);
      }
    },symbols);
    const clock=setInterval(()=>setNow(Date.now()),5000);
    return()=>{unsubscribe();clearInterval(clock);};
  }, [active, config.enabled, symbolKey]);
  const numeric = (label: string, value: number, min: number, max: number, change: (n:number)=>void, step = 1) => <label className="flex items-center gap-1 text-xs">{label}<input aria-label={`${label} rompe mínimos bStocks`} className="w-20 rounded border border-orange-500/40 bg-slate-950 px-2 py-1" type="number" min={min} max={max} step={step} value={value} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=min&&n<=max&&(step!==1||Number.isInteger(n)))change(n);}} /></label>;
  const visible = config.enabled ? events.filter(e=>now-e.at<config.retention*60000).sort((a,b)=>b.at-a.at) : [];
  useEffect(() => { onVisibleEvents?.(visible); }, [events, config.enabled, config.retention, now, onVisibleEvents]);
  const grouped = new Map<string, LowBreakEvent[]>();
  for (const event of visible) {
    // Match the percentage shown in the panel, keeping each stock and state separate.
    const key = `${event.symbol}:${event.kind}:${event.distance.toFixed(2)}`;
    const group = grouped.get(key);
    if (group) group.push(event); else grouped.set(key, [event]);
  }
  return <section id="low-break-bstocks" tabIndex={-1} aria-label="Rompe mínimos bStocks" className="rounded-xl border border-orange-500/40 bg-orange-950/20 p-3 text-sm space-y-2">
    <div className="flex flex-wrap items-center gap-3">
      <label className="text-xs"><input aria-label="Activar rompe mínimos bStocks" type="checkbox" checked={config.enabled} onChange={e=>setConfig(c=>({...c,enabled:e.target.checked}))}/> {config.enabled?'Activado':'Desactivado'}</label>
      <strong className="text-orange-200">Rompe mínimos · bStocks</strong>
      {config.days.map((days,i)=><span key={i}>{numeric(`Período ${i+1} (días)`,days,1,90,n=>setConfig(c=>({...c,days:c.days.map((d,j)=>i===j?n:d)})))}</span>)}
      {numeric('Cercanía (%)',config.proximity,0,100,n=>setConfig(c=>({...c,proximity:n})),.1)}
      {numeric('Mostrar durante (min)',config.retention,1,1440,n=>setConfig(c=>({...c,retention:n})))}
    </div>
    <p className="text-xs text-slate-400" role="status">{!config.enabled?'Vigilancia desactivada.':!active?'Vigilancia pausada fuera de Mercados abiertos.':status}</p>
    {[...grouped].map(([key, group])=>{const e=group[0], periods=[...new Set(group.map(event=>event.days))].sort((a,b)=>a-b).map(days=>`${days}d`).join(' · ');return <div key={key} role="status" title={group.map(event=>`${event.days}d · mínimo ${format(event.low)} (${date(event.lowAt)}) · precio al alertar ${format(event.price)} · alerta ${date(event.at)}`).join('\n')} className={`flex flex-wrap items-center gap-3 ${now-e.at<20000?'rounded bg-orange-800/40 p-2 text-orange-100':'text-slate-300'}`}>
      <a className="font-semibold underline" href={`https://www.binance.com/en/trade/${e.symbol.slice(0,-4)}_USDT?type=spot`} target="_blank" rel="noreferrer">{e.symbol}</a>
      <strong>{periods} · {e.kind==='cerca'?'Cerca del mínimo':e.kind==='tocó'?'Tocó el mínimo':'Rompió el mínimo'}</strong>
      <span>Distancia {e.distance.toFixed(2)}% · precio al alertar {format(e.price)} · mínimo {format(e.low)}</span>
      <span className="text-xs">Mínimo: {date(e.lowAt)} · caída desde cierre de última hora {e.fallPct.toFixed(2)}% · alerta {date(e.at)}</span>
    </div>;})}
    {!visible.length&&<p className="text-xs text-slate-400">Sin alertas recientes de mínimos.</p>}
    <p className="text-xs text-slate-500">Mínimos de los últimos N días con velas de 1 hora cerradas; referencia renovada cada hora, excluyendo la hora en curso. Solo alerta al caer desde el cierre de la última hora y bajar respecto de la cotización anterior. Al iniciar puede detectar un activo ya en la zona. Exige historial completo por período. Avisa al entrar en cercanía, tocar o romper; se rearma al superar la cercanía en 0,25 puntos. Precios compartidos en vivo con respaldo periódico · sonido sujeto al silencio general.</p>
  </section>;
}
