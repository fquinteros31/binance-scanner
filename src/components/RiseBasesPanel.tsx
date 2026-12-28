import { useId, useState } from 'react';
import type { ProcessedCoin } from '../types';
import { percentChange } from '../utils/analysis';
import { formatPrice, getBinanceTradeUrl } from '../utils/binance';
import { riseBaseRules, type RiseBaseReading } from '../utils/riseBases';
import { formatPercent } from '../utils/scanner';

type Stage = RiseBaseReading['stage'];
const stages: Record<Stage, { label: string; priority: number; color: string }> = {
  closed: { label: 'Ruptura al cierre', priority: 0, color: 'text-emerald-300' },
  live: { label: 'Ruptura en vivo', priority: 1, color: 'text-emerald-300' },
  watch: { label: 'Base lateral', priority: 2, color: 'text-sky-300' },
  extended: { label: 'Ruptura extendida', priority: 3, color: 'text-amber-300' },
};
const selectClass = 'ml-2 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100';
const pageSize = 12;
export const riseBaseVolumes: readonly number[] = [0, 100_000, 500_000, 1_000_000, 5_000_000];

function compare(a: RiseBaseReading, b: RiseBaseReading) {
  return stages[a.stage].priority - stages[b.stage].priority ||
    (a.stage === 'watch' ? a.toTriggerPct - b.toTriggerPct : a.aboveHighPct - b.aboveHighPct);
}

function floorDistance(floor: number, low?: number) {
  return low && floor >= low ? formatPercent(percentChange(floor, low)) : '—';
}

export function RiseBasesPanel({ coins, search, minVolume, onMinVolumeChange, loading, onSelect }: {
  coins: ProcessedCoin[];
  search: string;
  minVolume: number;
  onMinVolumeChange: (value: number) => void;
  loading: boolean;
  onSelect: (coin: ProcessedCoin) => void;
}) {
  const titleId = useId();
  const [period, setPeriod] = useState<RiseBaseReading['period'] | 'all'>('all');
  const [phase, setPhase] = useState<'all' | 'watch' | 'breaks'>('watch');
  const [limit, setLimit] = useState(pageSize);
  const query = search.toUpperCase().replace(/[-_/\s]/g, '');
  const rows: { coin: ProcessedCoin; reading: RiseBaseReading }[] = [];
  for (const coin of coins) {
    if (!coin.riseBases || coin.quoteVolume24h < minVolume || (query && !coin.symbol.includes(query))) continue;
    if (phase === 'watch' && coin.riseBases.some(reading => reading.stage !== 'watch')) continue;
    const readings = coin.riseBases.filter(reading => (period === 'all' || reading.period === period) &&
      (phase === 'all' || (phase === 'watch' ? reading.aboveHighPct <= 0 : reading.stage !== 'watch')));
    const reading = readings.sort(compare)[0];
    if (reading) rows.push({ coin, reading });
  }
  rows.sort((a, b) => compare(a.reading, b.reading) || b.coin.quoteVolume24h - a.coin.quoteVolume24h);

  return <section aria-labelledby={titleId} className="rounded-2xl border border-sky-500/30 bg-slate-900/70 p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id={titleId} className="text-base font-semibold text-sky-200">Bases y rupturas</h2>
      <div className="flex flex-wrap gap-3 text-xs text-slate-400">
        <label>Duración de la base
          <select className={selectClass} value={period} onChange={event => {
            setPeriod(event.target.value as typeof period);
            setLimit(pageSize);
          }}>
            <option value="all">Todas las duraciones</option>
            {riseBaseRules.map(rule => <option key={rule.period}>{rule.period}</option>)}
          </select>
        </label>
        <label>Fase
          <select className={selectClass} value={phase} onChange={event => {
            setPhase(event.target.value as typeof phase);
            setLimit(pageSize);
          }}>
            <option value="watch">Bases laterales</option>
            <option value="breaks">Rupturas</option>
            <option value="all">Todas</option>
          </select>
        </label>
        <label>Volumen 24 h de bases
          <select className={selectClass} value={minVolume} onChange={event => {
            onMinVolumeChange(Number(event.target.value));
            setLimit(pageSize);
          }}>
            {riseBaseVolumes.map(value => <option key={value} value={value}>{value.toLocaleString('es-CL')} USDT</option>)}
          </select>
        </label>
      </div>
    </div>
    <p className="text-xs text-slate-400">Busca pares Spot USDT que se mantienen dentro de un rango estrecho. Las bases más próximas al quiebre aparecen primero en la vista de vigilancia.</p>
    {rows.length === 0 ? <p className="text-sm text-slate-400">
      {loading ? 'Analizando bases con velas cerradas…' :
        phase === 'watch' ? 'Sin bases laterales activas para estos filtros.' :
        phase === 'breaks' ? 'Sin rupturas recientes para estos filtros.' : 'Sin bases ni rupturas recientes para estos filtros.'}
    </p> : <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800">
      {rows.slice(0, limit).map(({ coin, reading }) => <li key={coin.symbol} className="grid gap-3 px-3 py-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <button className="font-semibold text-amber-200 hover:underline" onClick={() => onSelect(coin)}>{coin.symbol}</button>
          <a className="ml-2 text-slate-400 hover:underline" href={getBinanceTradeUrl(coin.baseAsset, coin.quoteAsset)} target="_blank" rel="noreferrer" aria-label={`${coin.symbol} en Binance`}>Binance ↗</a>
          <div className="font-mono text-slate-300">{formatPrice(coin.lastPrice)} USDT</div>
        </div>
        <div>
          <strong className={stages[reading.stage].color}>{stages[reading.stage].label}</strong>
          <div className="text-slate-400">{reading.period} · rango {reading.rangePct.toFixed(2)}%</div>
        </div>
        <div className="text-slate-400">
          <div>Base <span className="font-mono text-slate-200">{formatPrice(reading.low)} – {formatPrice(reading.high)}</span></div>
          <div>{reading.stage === 'watch'
            ? <>Quiebre {formatPrice(reading.trigger)} · falta {reading.toTriggerPct.toFixed(2)}%</>
            : <>{formatPercent(reading.aboveHighPct)} desde el techo{reading.breakAt !== undefined && ' · ' + new Date(reading.breakAt).toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit' })}</>}</div>
        </div>
        <div className="text-slate-400">
          <div>Piso de la base sobre mínimo</div>
          <div>24 h {floorDistance(reading.low, coin.lowPrice24h)} · 7 d {floorDistance(reading.low, coin.windowLows?.['7d']?.low)}</div>
        </div>
      </li>)}
    </ul>}
    {rows.length > limit && <button className="text-xs text-sky-300 underline" onClick={() => setLimit(limit + pageSize)}>Ver más · {limit} de {rows.length}</button>}
    <details className="text-xs text-slate-400">
      <summary className="cursor-pointer text-slate-300">Cómo se detecta</summary>
      <p className="mt-2">El rango usa los máximos y mínimos de velas cerradas con actividad. El precio en vivo puede superar el techo antes de que cierre el minuto.</p>
      <ul className="mt-1 list-disc pl-4">
        {riseBaseRules.map(rule => <li key={rule.period}>{rule.period} · rango hasta {rule.maxRangePct}% · quiebre {rule.breakPct}% sobre el techo</li>)}
      </ul>
      <p className="mt-1">Si el tramo supera el 3% sobre el techo, la ruptura queda marcada como extendida. Las rupturas al cierre se muestran hasta 5 min mientras el precio conserve el techo.</p>
    </details>
  </section>;
}
