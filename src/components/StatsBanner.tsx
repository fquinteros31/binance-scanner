import React from 'react';
import { TrendingDown, Flame, Zap, ArrowUpRight, BarChart3, Activity } from 'lucide-react';
import { ProcessedCoin, FilterConfig } from '../types';
import { formatPrice } from '../utils/binance';

interface StatsBannerProps {
  coins: ProcessedCoin[];
  matchingCoins: ProcessedCoin[];
  filterConfig: FilterConfig;
  setFilterConfig: React.Dispatch<React.SetStateAction<FilterConfig>>;
  marketStats: { mean: number; stdDev: number };
}

export const StatsBanner: React.FC<StatsBannerProps> = ({
  coins,
  matchingCoins,
  filterConfig,
  setFilterConfig,
  marketStats,
}) => {
  const safeNum = (v: number | undefined | null) => (typeof v === 'number' && !isNaN(v) ? v : 0);

  // Count stats
  const dipsOver30 = coins.filter((c) => safeNum(c.priceChangePercent) <= -30 || safeNum(c.dropFromHighPercent) <= -30).length;
  const dipsOver15 = coins.filter((c) => safeNum(c.priceChangePercent) <= -15 || safeNum(c.dropFromHighPercent) <= -15).length;
  const dipsOver5 = coins.filter((c) => safeNum(c.priceChangePercent) <= -5 || safeNum(c.dropFromHighPercent) <= -5).length;
  const peakDrops30 = coins.filter((c) => safeNum(c.dropFromHighPercent) <= -30).length;
  const peakDrops15 = coins.filter((c) => safeNum(c.dropFromHighPercent) <= -15).length;
  const reboundingCoins = coins.filter((c) => (safeNum(c.priceChangePercent) <= -10 || safeNum(c.dropFromHighPercent) <= -15) && safeNum(c.reboundFromLowPercent) >= 3);
  
  // Find top rebounder among dips
  const topRebounder = [...coins]
    .filter((c) => safeNum(c.priceChangePercent) <= -10 || safeNum(c.dropFromHighPercent) <= -15)
    .sort((a, b) => safeNum(b.reboundFromLowPercent) - safeNum(a.reboundFromLowPercent))[0];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 lg:gap-4 my-4">
      {/* 1. Deep Dips Card */}
      <div 
        onClick={() => setFilterConfig((prev) => ({ 
          ...prev, 
          minDropPercent: dipsOver30 > 0 ? -30 : -10, 
          dropMetric: '24hChange',
          selectedMetrics: ['24hChange'],
          quoteAsset: 'ALL',
          minVolumeUSDT: 0,
          searchQuery: '',
          onlyRebounding: false,
        }))}
        className={`p-3.5 rounded-xl border transition cursor-pointer ${
          filterConfig.minDropPercent <= -20 && filterConfig.dropMetric === '24hChange'
            ? 'bg-rose-950/40 border-rose-500/50 shadow-lg shadow-rose-950/50'
            : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-rose-400 flex items-center gap-1.5">
            <TrendingDown className="w-4 h-4" /> Caídas 24h
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono">
            {dipsOver30 > 0 ? '&ge; 30%' : '&ge; 10%'}
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-extrabold font-mono text-white tracking-tight">
            {dipsOver30 > 0 ? dipsOver30 : dipsOver15 > 0 ? dipsOver15 : dipsOver5}
          </span>
          <span className="text-xs text-slate-400">criptomonedas</span>
        </div>
        <p className="text-[11px] text-slate-500 mt-1 truncate">
          {dipsOver30 > 0 ? 'Caídas >30% en Binance' : dipsOver15 > 0 ? 'Caídas >15% en Binance' : 'Caídas activas >5%'}
        </p>
      </div>

      {/* 2. Flash Crash / Drop from Peak Card */}
      <div 
        onClick={() => setFilterConfig((prev) => ({ 
          ...prev, 
          minDropPercent: peakDrops30 > 0 ? -30 : -15, 
          dropMetric: 'dropFromHigh',
          selectedMetrics: ['dropFromHigh'],
          quoteAsset: 'ALL',
          minVolumeUSDT: 0,
          searchQuery: '',
          onlyRebounding: false,
        }))}
        className={`p-3.5 rounded-xl border transition cursor-pointer ${
          filterConfig.dropMetric === 'dropFromHigh'
            ? 'bg-amber-950/40 border-amber-500/50 shadow-lg shadow-amber-950/50'
            : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
            <Flame className="w-4 h-4" /> Desplome de Máximo
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono">
            Flash Crash
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-extrabold font-mono text-white tracking-tight">
            {peakDrops30 > 0 ? peakDrops30 : peakDrops15}
          </span>
          <span className="text-xs text-slate-400">{peakDrops30 > 0 ? 'con caída >30%' : 'con caída >15%'}</span>
        </div>
        <p className="text-[11px] text-slate-500 mt-1 truncate">
          Medido desde el máximo 24h
        </p>
      </div>

      {/* 3. Rebounds in Action Card */}
      <div 
        onClick={() => setFilterConfig((prev) => ({ 
          ...prev, 
          onlyRebounding: !prev.onlyRebounding,
          minDropPercent: -5,
          quoteAsset: 'ALL',
          minVolumeUSDT: 0,
          searchQuery: '',
        }))}
        className={`p-3.5 rounded-xl border transition cursor-pointer ${
          filterConfig.onlyRebounding
            ? 'bg-emerald-950/40 border-emerald-500/50 shadow-lg shadow-emerald-950/50'
            : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
            <ArrowUpRight className="w-4 h-4" /> Rebotes Activos
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">
            &gt;+3% suelo
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-extrabold font-mono text-white tracking-tight">
            {reboundingCoins.length}
          </span>
          <span className="text-xs text-slate-400">rebotando</span>
        </div>
        <p className="text-[11px] text-slate-500 mt-1 truncate">
          {topRebounder ? `Líder: ${topRebounder.symbol} (+${safeNum(topRebounder.reboundFromLowPercent).toFixed(1)}%)` : 'Detectando rebotes...'}
        </p>
      </div>

      {/* 4. Market Volatility & Direction */}
      <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-cyan-400" /> Monedas en Tabla
          </span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
            matchingCoins.length > 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
          }`}>
            {matchingCoins.length} visibles
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-extrabold font-mono text-cyan-400 tracking-tight">
            {matchingCoins.length}
          </span>
          <span className="text-xs text-slate-400">cumplen filtro</span>
        </div>
        <p className="text-[11px] text-slate-500 mt-1 truncate">
          Promedio mercado: {safeNum(marketStats.mean).toFixed(2)}% (&plusmn;{safeNum(marketStats.stdDev).toFixed(1)}%)
        </p>
      </div>
    </div>
  );
};
