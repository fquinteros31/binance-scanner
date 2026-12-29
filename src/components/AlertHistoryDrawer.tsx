import React from 'react';
import {
  X,
  History,
  Trash2,
  ExternalLink,
  TrendingDown,
  ArrowUpRight,
  TrendingUp,
  Clock,
  Flame,
} from 'lucide-react';
import { AlertTrigger, ProcessedCoin } from '../types';
import { formatPrice, getBinanceTradeUrl } from '../utils/binance';
import { Dialog } from './ui/Dialog';

interface AlertHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  alerts: AlertTrigger[];
  currentCoins: ProcessedCoin[];
  onClearHistory: () => void;
  onSelectCoin: (coin: ProcessedCoin) => void;
}

export const AlertHistoryDrawer: React.FC<AlertHistoryDrawerProps> = ({
  isOpen,
  onClose,
  alerts,
  currentCoins,
  onClearHistory,
  onSelectCoin,
}) => {
  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      side
      width="md"
      title="Historial de Alarmas"
      description={`${alerts.length} alertas guardadas`}
      actions={alerts.length > 0 ? <button type="button" onClick={onClearHistory} className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:border-rose-400">Limpiar registro de alarmas</button> : undefined}
    >
      <div className="space-y-3">
          {alerts.length === 0 ? (
            <div className="text-center py-16 text-slate-500 space-y-2">
              <History className="w-10 h-10 mx-auto text-slate-600 mb-2" />
              <p className="text-xs">No hay alertas registradas todavía.</p>
              <p className="text-xs text-slate-600">
                Aquí aparecerán las entradas confirmadas, el movimiento rápido y las subidas o caídas inusuales.
              </p>
            </div>
          ) : (
            alerts.map((alert) => {
              // Find current real-time data for this coin
              const liveCoin = currentCoins.find((c) => c.symbol === alert.symbol);
              const currentPrice = liveCoin ? liveCoin.lastPrice : alert.currentPrice;
              
              // Performance since alert was triggered
              const performanceSinceAlert =
                alert.priceAtTrigger > 0
                  ? ((currentPrice - alert.priceAtTrigger) / alert.priceAtTrigger) * 100
                  : 0;

              const isProfit = performanceSinceAlert > 0;

              return (
                <div
                  key={alert.id}
                  className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/90 space-y-2.5 hover:border-slate-700 transition"
                >
                  {/* Top: Symbol & Timestamp */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <a
                        href={getBinanceTradeUrl(alert.baseAsset, alert.quoteAsset)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-white font-mono text-sm hover:text-amber-400 underline decoration-amber-500/40 hover:decoration-amber-400 flex items-center gap-1 group/link"
                        title="Abrir en Binance Spot"
                      >
                        <span>{alert.baseAsset} <span className="text-xs text-slate-400">{alert.module === 'watch' ? 'Mi seguimiento' : alert.module === 'bstocks' ? 'bStocks' : alert.module === 'opportunities' ? 'Oportunidades' : alert.module === 'bottoms' ? 'Mínimos' : alert.module === 'pumps' ? 'Subidas' : 'Caídas'}</span></span>
                        <span className="text-xs text-slate-400 font-mono">/{alert.quoteAsset}</span>
                        <ExternalLink className="w-3 h-3 text-slate-500 group-hover/link:text-amber-400" />
                      </a>
                      <span className={`px-1.5 py-0.5 rounded font-mono text-xs font-bold border ${alert.kind === 'confirmation' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : alert.kind === 'unusual' ? 'bg-violet-500/20 text-violet-300 border-violet-500/30' : alert.kind === 'movement' ? 'bg-sky-500/20 text-sky-300 border-sky-500/30' : 'bg-rose-500/20 text-rose-300 border-rose-500/30'}`}>
                        {alert.kind === 'confirmation' ? 'Entrada confirmada' : alert.kind === 'unusual' ? 'Movimiento inusual' : alert.kind === 'movement' ? `Movimiento observado · últimos 60 s: ${alert.movementRange?.toFixed(2)}%` : `Filtro: ${alert.dropPercent.toFixed(1)}%`}
                      </span>
                      {alert.surpassedThreshold !== undefined && (
                        <span className={`px-1.5 py-0.5 rounded font-mono text-xs font-bold border ${
                          alert.isEscalatedTier
                            ? 'bg-amber-500/25 text-amber-300 border-amber-500/40'
                            : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                        }`}>
                          {alert.isEscalatedTier ? `Nuevo Umbral ${alert.surpassedThreshold}% ⚡` : `Umbral ${alert.surpassedThreshold}%`}
                        </span>
                      )}
                    </div>

                    <span className="text-xs text-slate-500 flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" />
                      {new Date(alert.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>

                  {alert.unusualWindows?.length ? <div className="text-xs text-violet-300">{alert.unusualWindows.map(w => <div key={w.period}>{w.direction === 'up' ? '↑ Subida' : '↓ Caída'} {w.period}: {w.change >= 0 ? '+' : ''}{w.change.toFixed(2)}% · umbral {w.threshold.toFixed(2)}%{w.context && <span className="block text-amber-200 text-xs">{w.context.label}</span>}</div>)}</div> : null}
                  {/* Mid: Trigger price vs Current price & Performance since alert */}
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono bg-slate-900/60 p-2.5 rounded-xl border border-slate-800/60">
                    <div>
                      <span className="text-slate-500 text-xs block">Precio Alerta</span>
                      <span className="text-slate-300 font-semibold">
                        ${formatPrice(alert.priceAtTrigger)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-xs block">Precio Actual</span>
                      <span className="text-white font-bold">
                        ${formatPrice(currentPrice)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500 text-xs block">Desde Alerta</span>
                      <span className={`font-bold flex items-center justify-end gap-0.5 ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isProfit ? <ArrowUpRight className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {performanceSinceAlert > 0 ? `+${performanceSinceAlert.toFixed(2)}%` : `${performanceSinceAlert.toFixed(2)}%`}
                      </span>
                    </div>
                  </div>

                  {/* Bottom: Action links */}
                  <div className="flex items-center justify-between pt-1 text-xs">
                    {liveCoin && (
                      <button
                        onClick={() => {
                          onSelectCoin(liveCoin);
                          onClose();
                        }}
                        className="text-amber-400 hover:text-amber-300 font-medium text-xs cursor-pointer"
                      >
                        Ver Calculadora &rarr;
                      </button>
                    )}
                    <a
                      href={getBinanceTradeUrl(alert.baseAsset, alert.quoteAsset)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-400 hover:text-white flex items-center gap-1 text-xs"
                      title="Abrir en Binance Spot"
                    >
                      <span>Abrir en Binance Spot</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              );
            })
          )}
      </div>
    </Dialog>
  );
};
