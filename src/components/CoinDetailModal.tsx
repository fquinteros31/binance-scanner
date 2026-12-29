import { bottomTimeframes } from '../types';
import React, { useState, useEffect } from 'react';
import {
  X,
  TrendingDown,
  ArrowUpRight,
  ExternalLink,
  Calculator,
  Sparkles,
  Target,
  BarChart2,
  RefreshCw,
  Zap,
  Info,
  DollarSign,
  TrendingUp,
} from 'lucide-react';
import { marketClient } from '../services/market';
import { simulateSpot } from '../utils/simulation';
import { EntryWatch } from './EntryWatch';
import { SignalBadge } from './SignalBadge';
import { signalForCoin, formatPercent } from '../utils/scanner';
import { ProcessedCoin, KlineData, ScannerModule, BottomTimeframe } from '../types';
import { formatPrice, formatVolume, getBinanceTradeUrl } from '../utils/binance';

interface CoinDetailModalProps {
  module?: ScannerModule;
  timeframes?: BottomTimeframe[];
  coin: ProcessedCoin | null;
  onClose: () => void;
}

export const CoinDetailModal: React.FC<CoinDetailModalProps> = ({ coin, onClose, module = 'dips', timeframes = ['3m', '6m', '12m'] }: CoinDetailModalProps) => {
  const [klineError, setKlineError] = useState('');
  const [costPercent, setCostPercent] = useState(0.2);
  const [activeTab, setActiveTab] = useState<'calculator' | 'chart' | 'analysis'>('calculator');
  const [klines, setKlines] = useState<KlineData[]>([]);
  const [klineInterval, setKlineInterval] = useState<'30m' | '1h' | '4h' | '1d'>('1h');
  const [isLoadingKlines, setIsLoadingKlines] = useState(false);

  // Buy The Dip Calculator State
  const [investmentUSDT, setInvestmentUSDT] = useState<number>(500);
  const [targetGainPercent, setTargetGainPercent] = useState<number>(25);
  const [stopLossPercent, setStopLossPercent] = useState<number>(5);

  useEffect(() => {
    if (!coin) return;
    const controller = new AbortController();
    setKlines([]); setKlineError(''); setIsLoadingKlines(true);
    marketClient.candles(coin.symbol, klineInterval, 80, controller.signal)
      .then(data => { if (!controller.signal.aborted) setKlines(data); })
      .catch(error => { if (!controller.signal.aborted) setKlineError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setIsLoadingKlines(false); });
    return () => controller.abort();
  }, [coin?.symbol, klineInterval]);

  if (!coin) return null;

  const displayedSignal = signalForCoin(coin, Date.now());
  // Safely guard all numeric calculations
  const safeNum = (v: number | undefined | null) => (typeof v === 'number' && !isNaN(v) ? v : 0);
  const formatTfVal = (v: number | undefined | null) => {
    if (!Number.isFinite(v)) return '—';
    const val = safeNum(v);
    return val > 0 ? `+${val.toFixed(2)}%` : `${val.toFixed(2)}%`;
  };

  // Rebound Calculations
  const entryPrice = safeNum(coin.lastPrice);
  const simulation = simulateSpot(investmentUSDT, entryPrice, targetGainPercent, stopLossPercent, costPercent);
  const coinsPurchased = simulation?.quantity ?? 0;
  const targetPrice = simulation?.target ?? NaN;
  const potentialProfitUSDT = simulation?.profit ?? NaN;
  const stopLossPrice = simulation?.stop ?? NaN;
  const potentialLossUSDT = simulation?.loss ?? NaN;
  const riskRewardRatio = simulation?.ratio?.toFixed(2) ?? '?';

  // Fibonacci Retracement Levels from 24h High to 24h Low
  const high24 = safeNum(coin.highPrice24h ?? coin.lastPrice);
  const low24 = safeNum(coin.lowPrice24h ?? coin.lastPrice);
  const dropDistance = high24 - low24;
  const fib236 = low24 + dropDistance * 0.236;
  const fib382 = low24 + dropDistance * 0.382;
  const fib500 = low24 + dropDistance * 0.500;
  const fib618 = low24 + dropDistance * 0.618;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col my-auto max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/80">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-400 flex items-center justify-center font-mono font-bold text-slate-950 text-base shadow-md">
              {coin.baseAsset.slice(0, 3)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <a
                  href={getBinanceTradeUrl(coin.baseAsset, coin.quoteAsset)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-lg font-bold text-white font-mono hover:text-amber-400 underline decoration-amber-500/40 hover:decoration-amber-400 underline-offset-2 flex items-center gap-1 group/link"
                  title="Abrir en Binance Spot"
                >
                  <span>{coin.baseAsset}</span>
                  <span className="text-slate-400 font-normal text-sm">/{coin.quoteAsset}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover/link:text-amber-400" />
                </a>
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold">
                  BINANCE SPOT
                </span>
                <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  24h: {coin.priceChangePercent.toFixed(2)}%
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono">
                Precio: <span className="text-white font-bold">${formatPrice(coin.lastPrice)}</span> • Vol 24h: {formatVolume(coin.quoteVolume24h)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={getBinanceTradeUrl(coin.baseAsset, coin.quoteAsset)}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition shadow-sm"
              title={`Abrir ${coin.baseAsset}/${coin.quoteAsset} en Binance Spot`}
            >
              <span>Abrir en Binance Spot</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Multi-Timeframe Quick Bar in Modal */}
        <div className="px-6 py-2.5 bg-slate-950/60 border-b border-slate-800/80 flex items-center justify-between overflow-x-auto gap-4">
          <span className="text-[11px] text-slate-400 font-medium shrink-0">
            Caídas por Temporalidad:
          </span>
          <div className="flex items-center gap-2.5 text-xs font-mono">
            <div className="flex items-center gap-1 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800">
              <span className="text-slate-500 text-[10px]">1h:</span>
              <span className={safeNum(coin.priceChange1h) < 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                {formatTfVal(coin.priceChange1h)}
              </span>
            </div>
            <div className="flex items-center gap-1 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800">
              <span className="text-slate-500 text-[10px]">2h:</span>
              <span className={safeNum(coin.priceChange2h) < 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                {formatTfVal(coin.priceChange2h)}
              </span>
            </div>
            <div className="flex items-center gap-1 bg-slate-900 px-2 py-1 rounded-lg border border-slate-800">
              <span className="text-slate-500 text-[10px]">4h:</span>
              <span className={safeNum(coin.priceChange4h) < 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                {formatTfVal(coin.priceChange4h)}
              </span>
            </div>
            <div className="flex items-center gap-1 bg-rose-950/40 px-2 py-1 rounded-lg border border-rose-500/30">
              <span className="text-rose-300 text-[10px]">24h:</span>
              <span className="text-rose-400 font-bold">
                {safeNum(coin.priceChangePercent).toFixed(2)}%
              </span>
            </div>
            <div className="flex items-center gap-1 bg-amber-950/40 px-2 py-1 rounded-lg border border-amber-500/30">
              <span className="text-amber-300 text-[10px]">7d:</span>
              <span className={safeNum(coin.priceChange7d) < 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                {formatTfVal(coin.priceChange7d)}
              </span>
            </div>
            <div className="flex items-center gap-1 bg-amber-950/40 px-2 py-1 rounded-lg border border-amber-500/30">
              <span className="text-amber-300 text-[10px]">14d:</span>
              <span className={safeNum(coin.priceChange14d) < 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                {formatTfVal(coin.priceChange14d)}
              </span>
            </div>
          </div>
        </div>

        {/* Modal Navigation Tabs */}
        <div className="flex flex-wrap shrink-0 items-center border-b border-slate-800 px-3 sm:px-6 bg-slate-950/40">
          <button
            onClick={() => setActiveTab('calculator')}
            className={`flex items-center gap-2 py-3 px-4 text-xs font-semibold border-b-2 transition cursor-pointer ${
              activeTab === 'calculator'
                ? 'border-amber-400 text-amber-400 bg-amber-400/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calculator className="w-4 h-4" />
            Planificador &quot;Buy The Dip&quot;
          </button>
          <button
            onClick={() => setActiveTab('chart')}
            className={`flex items-center gap-2 py-3 px-4 text-xs font-semibold border-b-2 transition cursor-pointer ${
              activeTab === 'chart'
                ? 'border-amber-400 text-amber-400 bg-amber-400/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart2 className="w-4 h-4" />
            Gráfico Velas &amp; Fibonacci
          </button>
          <button
            onClick={() => {
              setActiveTab('analysis');
            }}
            className={`flex items-center gap-2 py-3 px-4 text-xs font-semibold border-b-2 transition cursor-pointer ${
              activeTab === 'analysis'
                ? 'border-amber-400 text-amber-400 bg-amber-400/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4 text-amber-400" />
            Lectura técnica
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* TAB 1: BUY THE DIP CALCULATOR */}
          {activeTab === 'calculator' && (
            <div className="space-y-6">
              <p className="text-xs text-slate-400">Último precio recibido hace {Math.max(0, Math.floor((Date.now() - (coin.priceUpdatedAt ?? 0)) / 1000))} s. Análisis: {coin.analysisUpdatedAt ? new Date(coin.analysisUpdatedAt).toLocaleTimeString('es-CL') : 'pendiente'}.</p>
              <EntryWatch coin={coin} module={module} timeframes={timeframes} now={Date.now()} /><SignalBadge signal={displayedSignal} />
              {(() => {
                const observed = coin.observedPace;
                const fresh = observed?.updatedAt && Date.now() - observed.updatedAt <= 15000;
                return <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs" data-testid="observed-pace">
                  <strong className="block text-slate-200">Movimiento observado · últimos 60 s</strong>
                  <p className="mt-1 text-slate-300">{fresh && observed?.range !== undefined
                    ? `${observed.direction === 'up' ? '↑ Subiendo' : observed.direction === 'down' ? '↓ Bajando' : '↔ Lateral'} · ${observed.label} · rango ${observed.range.toFixed(2)}% · neto ${observed.net !== undefined ? `${observed.net > 0 ? '+' : ''}${observed.net.toFixed(2)}%` : '—'} · actualizado ${new Date(observed.updatedAt!).toLocaleTimeString('es-CL')}`
                    : observed?.reason ?? 'Esperando un minuto observado'}</p>
                  <p className="mt-1 text-slate-500">Lectura separada del «Ritmo · minuto cerrado» de la tabla; describe solo las muestras recientes.</p>
                </div>;
              })()}
              {coin.history && <div className="space-y-3"><SignalBadge daily signal={coin.history.dailySignal} /><div className="flex gap-4 flex-wrap text-xs">{bottomTimeframes.map(tf => <span key={tf}>{tf.toUpperCase()}: {coin.history.windows[tf]?.complete ? `${formatPrice(coin.history.windows[tf].low)} · ${formatPercent(coin.history.windows[tf].distance)}` : 'historial insuficiente'}</span>)}</div></div>}
              {klineError && <p role="alert" className="text-rose-300 text-xs">{klineError}</p>}
              <label className="text-xs text-slate-400 block">Coste estimado por operación (comisión + deslizamiento), %:
                <input aria-label="Coste por operación" type="number" min="0" max="10" step="0.05" value={costPercent} onChange={e => setCostPercent(Math.max(0, Math.min(10, Number(e.target.value) || 0)))} className="ml-2 w-20 p-2 bg-slate-950 border border-slate-700 rounded" />
              </label>
              <p className="text-xs text-slate-500">Simulación al precio actual. Objetivos elegidos por ti, no predicciones. Costes de entrada y salida incluidos; ajusta la estimación a tu cuenta. Los niveles Fibonacci son referencias del rango de 24 h, sin confirmar el orden de los extremos.</p>
              {/* Quick Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-slate-950/80 p-3 rounded-2xl border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">Variación 24h</span>
                  <span className="text-base font-bold font-mono text-rose-400">
                    {coin.priceChangePercent.toFixed(2)}%
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-2xl border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">Caída de Máx 24h</span>
                  <span className="text-base font-bold font-mono text-amber-400">
                    {coin.dropFromHighPercent.toFixed(2)}%
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-2xl border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">Mínimo 24h</span>
                  <span className="text-base font-bold font-mono text-slate-200">
                    ${formatPrice(coin.lowPrice24h)}
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-2xl border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">Rebote del Mínimo</span>
                  <span className="text-base font-bold font-mono text-emerald-400">
                    +{coin.reboundFromLowPercent.toFixed(2)}%
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-2xl border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">Fuerza técnica</span>
                  <span className={`text-base font-bold font-mono ${(displayedSignal.score ?? 50) >= 60 ? 'text-emerald-400' : (displayedSignal.score ?? 50) < 45 ? 'text-rose-400' : 'text-amber-400'}`}>
                    {Number.isFinite(displayedSignal.score) ? `${displayedSignal.score}/100` : '—'}
                  </span>
                  <span className="text-[10px] text-slate-500 block font-mono">
                    Compras: {Number.isFinite(coin.buyerRatio) ? `${coin.buyerRatio.toFixed(0)}%` : '—'}
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-2xl border border-slate-800">
                  <span className="text-[11px] text-slate-400 block">Invalidación 5 min</span>
                  <span className="text-base font-bold font-mono text-amber-300">
                    {coin.suggestedSlPercent !== undefined ? `${coin.suggestedSlPercent.toFixed(1)}%` : '—'}
                  </span>
                  <span className="text-[10px] text-slate-500 block font-mono">
                    ${formatPrice(coin.suggestedSlPrice ?? NaN)}
                  </span>
                </div>
              </div>

              {/* Order Simulator Box */}
              <div className="bg-slate-950 rounded-2xl border border-slate-800 p-5 space-y-5">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Target className="w-4 h-4 text-amber-400" />
                    Calculadora de Entrada y Toma de Ganancias (Buy The Dip)
                  </h4>
                  <span className="text-xs text-slate-400 font-mono">
                    Ratio R/R: <span className="text-emerald-400 font-bold">{riskRewardRatio}:1</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Capital Input */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300">
                      Monto a Invertir (USDT):
                    </label>
                    <div className="relative">
                      <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min="10"
                        step="50"
                        value={investmentUSDT}
                        onChange={(e) => setInvestmentUSDT(Math.max(1, Number(e.target.value)))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm text-white font-mono focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono block">
                      Recibirás ≈ {coinsPurchased.toFixed(4)} {coin.baseAsset}
                    </span>
                  </div>

                  {/* Target Gain % */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <label className="text-xs font-semibold text-slate-300">
                        Objetivo de Rebote (% TP):
                      </label>
                      <span className="text-xs font-mono font-bold text-emerald-400">
                        +{targetGainPercent}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="5"
                      max="100"
                      step="5"
                      value={targetGainPercent}
                      onChange={(e) => setTargetGainPercent(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full accent-emerald-500 cursor-pointer h-2 bg-slate-900 rounded-lg"
                    />
                    <div className="flex gap-1 justify-between">
                      {[10, 20, 35, 50, 75].map((tp) => (
                        <button
                          key={tp}
                          onClick={() => setTargetGainPercent(tp)}
                          className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                            targetGainPercent === tp ? 'bg-emerald-500 text-slate-950 font-bold' : 'bg-slate-900 text-slate-400'
                          }`}
                        >
                          +{tp}%
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Stop Loss % */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <label className="text-xs font-semibold text-slate-300">
                        Límite de Pérdida (% SL):
                      </label>
                      <span className="text-xs font-mono font-bold text-rose-400">
                        -{stopLossPercent}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="2"
                      max="20"
                      step="1"
                      value={stopLossPercent}
                      onChange={(e) => setStopLossPercent(Math.max(0.1, Math.min(99, Number(e.target.value) || 0.1)))}
                      className="w-full accent-rose-500 cursor-pointer h-2 bg-slate-900 rounded-lg"
                    />
                    <div className="flex gap-1 justify-between">
                      {[3, 5, 8, 10, 15].map((sl) => (
                        <button
                          key={sl}
                          onClick={() => setStopLossPercent(sl)}
                          className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                            stopLossPercent === sl ? 'bg-rose-500 text-white font-bold' : 'bg-slate-900 text-slate-400'
                          }`}
                        >
                          -{sl}%
                        </button>
                      ))}
                    </div>
                    {coin.suggestedSlPercent !== undefined && (
                      <button
                        type="button"
                        onClick={() => setStopLossPercent(Math.abs(coin.suggestedSlPercent))}
                        className="text-[11px] text-amber-400 hover:text-amber-300 font-mono font-semibold flex items-center gap-1 cursor-pointer pt-0.5"
                      >
                        <span>⚡ Usar SL Sugerido ({coin.suggestedSlPercent > 0 ? `-${coin.suggestedSlPercent}%` : `${coin.suggestedSlPercent}%`})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Outcome Projection Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-800">
                  <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] text-emerald-400 font-semibold block">
                        🎯 Ganancia Estimada (Take Profit):
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        Vender en: <strong className="text-white">${formatPrice(targetPrice)}</strong>
                      </span>
                    </div>
                    <span className="text-lg font-bold font-mono text-emerald-300">
                      +${potentialProfitUSDT.toFixed(2)} USDT
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] text-rose-400 font-semibold block">
                        🛡️ Riesgo Máximo (Stop Loss):
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        Cortar en: <strong className="text-white">${formatPrice(stopLossPrice)}</strong>
                      </span>
                    </div>
                    <span className="text-lg font-bold font-mono text-rose-300">
                      -${potentialLossUSDT.toFixed(2)} USDT
                    </span>
                  </div>
                </div>
              </div>

              {/* Fibonacci Recovery Targets */}
              <div className="bg-slate-950/60 rounded-2xl border border-slate-800 p-4">
                <h5 className="text-xs font-bold text-slate-300 mb-3 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
                  Niveles Fibonacci de Rebote Técnico hacia el Máximo de 24h:
                </h5>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Fib 23.6%</span>
                    <span className="text-white font-bold">${formatPrice(fib236)}</span>
                    <span className="text-emerald-400 block text-[10px]">
                      +{(((fib236 - entryPrice) / entryPrice) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Fib 38.2% (Pivote)</span>
                    <span className="text-white font-bold">${formatPrice(fib382)}</span>
                    <span className="text-emerald-400 block text-[10px]">
                      +{(((fib382 - entryPrice) / entryPrice) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Fib 50.0% (Equilibrio)</span>
                    <span className="text-white font-bold">${formatPrice(fib500)}</span>
                    <span className="text-emerald-400 block text-[10px]">
                      +{(((fib500 - entryPrice) / entryPrice) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Fib 61.8% (Golden)</span>
                    <span className="text-white font-bold">${formatPrice(fib618)}</span>
                    <span className="text-emerald-400 block text-[10px]">
                      +{(((fib618 - entryPrice) / entryPrice) * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CANDLESTICK CHART & HISTORICAL TIMEFRAMES */}
          {activeTab === 'chart' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">
                  Evolución Reciente de Precios en Binance:
                </span>
                <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                  {(['30m', '1h', '4h', '1d'] as const).map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setKlineInterval(tf)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition cursor-pointer ${
                        klineInterval === tf ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              {/* Chart Visualizer */}
              <div className="bg-slate-950 rounded-2xl border border-slate-800 p-4 h-64 flex flex-col justify-between">
                {isLoadingKlines ? (
                  <div className="h-full flex items-center justify-center gap-2 text-slate-400 text-xs">
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                    Cargando velas de Binance...
                  </div>
                ) : klines.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                    No se pudieron cargar las velas en este momento.
                  </div>
                ) : (
                  <div data-testid="candle-chart" data-bars={klines.length} className="h-full flex items-end gap-1 pt-6 overflow-x-auto">
                    {klines.map((k, i) => {
                      const minK = Math.min(...klines.map((x) => x.low));
                      const maxK = Math.max(...klines.map((x) => x.high));
                      const range = maxK - minK || 1;
                      
                      const isGreen = k.close >= k.open;
                      const bodyTop = Math.max(k.open, k.close);
                      const bodyBottom = Math.min(k.open, k.close);
                      const bodyHeightPercent = Math.max(2, ((bodyTop - bodyBottom) / range) * 100);
                      const bottomOffsetPercent = ((bodyBottom - minK) / range) * 100;

                      return (
                        <div
                          key={k.time}
                          className="flex-1 min-w-[6px] h-full flex flex-col justify-end items-center group relative cursor-pointer"
                        >
                          {/* Candle Wick */}
                          <div
                            className={`w-[1px] absolute ${isGreen ? 'bg-emerald-500' : 'bg-rose-500'}`}
                            style={{
                              bottom: `${((k.low - minK) / range) * 100}%`,
                              height: `${((k.high - k.low) / range) * 100}%`,
                            }}
                          />
                          {/* Candle Body */}
                          <div
                            className={`w-full max-w-[8px] rounded-xs z-10 ${
                              isGreen ? 'bg-emerald-400' : 'bg-rose-500'
                            }`}
                            style={{
                              height: `${bodyHeightPercent}%`,
                              marginBottom: `${bottomOffsetPercent}%`,
                            }}
                          />

                          {/* Hover Tooltip */}
                          <div className="hidden group-hover:block absolute bottom-full mb-2 z-30 bg-slate-900 border border-slate-700 rounded-lg p-2 text-[10px] font-mono text-white whitespace-nowrap shadow-xl">
                            <div>Apertura: ${formatPrice(k.open)}</div>
                            <div>Máximo: ${formatPrice(k.high)}</div>
                            <div>Mínimo: ${formatPrice(k.low)}</div>
                            <div>Cierre: ${formatPrice(k.close)}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'analysis' && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-amber-300">Lectura técnica de {coin.symbol}</h3>
              <p className="text-xs text-slate-400">Calculada en tu navegador con datos públicos de Binance. Se actualiza con el análisis del módulo activo; no requiere claves ni servicios de IA.</p>
              <EntryWatch coin={coin} module={module} timeframes={timeframes} now={Date.now()} /><SignalBadge signal={displayedSignal} />
              {(() => {
                const observed = coin.observedPace;
                const fresh = observed?.updatedAt && Date.now() - observed.updatedAt <= 15000;
                return <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs" data-testid="observed-pace">
                  <strong className="block text-slate-200">Movimiento observado · últimos 60 s</strong>
                  <p className="mt-1 text-slate-300">{fresh && observed?.range !== undefined
                    ? `${observed.direction === 'up' ? '↑ Subiendo' : observed.direction === 'down' ? '↓ Bajando' : '↔ Lateral'} · ${observed.label} · rango ${observed.range.toFixed(2)}% · neto ${observed.net !== undefined ? `${observed.net > 0 ? '+' : ''}${observed.net.toFixed(2)}%` : '—'} · actualizado ${new Date(observed.updatedAt!).toLocaleTimeString('es-CL')}`
                    : observed?.reason ?? 'Esperando un minuto observado'}</p>
                  <p className="mt-1 text-slate-500">Lectura separada del «Ritmo · minuto cerrado» de la tabla; describe solo las muestras recientes.</p>
                </div>;
              })()}
              <ul className="list-disc pl-5 space-y-2 text-sm text-slate-300">{displayedSignal.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
              {coin.history && <div className="space-y-2"><h4 className="text-sm text-slate-200">Contexto diario</h4><SignalBadge daily signal={coin.history.dailySignal} /><ul className="list-disc pl-5 space-y-2 text-sm text-slate-300">{coin.history.dailySignal.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>}
              <p className="text-xs text-slate-500">Fuerza y debilidad describen evidencia técnica; no son probabilidades de rentabilidad ni una orden de compra. La sobreventa o la cercanía a un mínimo no confirman por sí solas un giro.</p>
            </div>
          )}
        </div>

        {/* Modal Footer: Direct Binance Execution CTA */}
        <div className="p-4 sm:p-6 border-t border-slate-800 bg-slate-950 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Info className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Ejecución manual directa en el libro oficial de Binance Spot.
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={onClose}
              className="w-1/2 sm:w-auto px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
            >
              Cerrar
            </button>

            <a
              id="btn-execute-binance-spot"
              href={getBinanceTradeUrl(coin.baseAsset, coin.quoteAsset)}
              target="_blank"
              rel="noopener noreferrer"
              className="w-1/2 sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition cursor-pointer active:scale-95"
            >
              <span>Abrir Orden en Binance</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
