import React, { useEffect, useMemo, useState } from 'react';
import { X, History, ExternalLink, TrendingDown, ArrowUpRight, Clock } from 'lucide-react';
import type { AlertTrigger, ProcessedCoin } from '../types';
import { formatPrice, getBinanceTradeUrl } from '../utils/binance';
import { alertModuleLabel, alertReasonOptions, deliveryStatusLabel, filterAlertHistory, suppressedByLabel } from '../utils/alertHistory';
import { Dialog } from './ui/Dialog';

interface AlertHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  alerts: AlertTrigger[];
  currentCoins: ProcessedCoin[];
  onClearHistory: () => void;
  onSelectCoin: (coin: ProcessedCoin) => void;
}

const chileDateTime = (at: number) => new Date(at).toLocaleString('es-CL', { timeZone: 'America/Santiago' });
const statusTone: Record<AlertTrigger['delivery']['status'], string> = {
  delivered: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  muted: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  'no-permission': 'border-orange-500/40 bg-orange-500/10 text-orange-200',
  'log-only': 'border-slate-600 bg-slate-800 text-slate-200',
};

export const AlertHistoryDrawer: React.FC<AlertHistoryDrawerProps> = ({
  isOpen,
  onClose,
  alerts,
  currentCoins,
  onClearHistory,
  onSelectCoin,
}) => {
  const [query, setQuery] = useState('');
  const [reason, setReason] = useState('all');
  const [confirming, setConfirming] = useState(false);
  const reasonOptions = useMemo(() => alertReasonOptions(alerts), [alerts]);
  const filtered = useMemo(() => filterAlertHistory(alerts, query, reason), [alerts, query, reason]);
  useEffect(() => { if (!isOpen) setConfirming(false); }, [isOpen]);
  useEffect(() => { if (reason !== 'all' && !reasonOptions.some(option => option.code === reason)) setReason('all'); }, [reason, reasonOptions]);
  const clear = () => {
    onClearHistory();
    setConfirming(false);
    setQuery('');
    setReason('all');
  };
  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      side
      width="md"
      title="Historial de Alarmas"
      description={`${alerts.length} alertas guardadas`}
      actions={alerts.length > 0 ? (confirming ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-200">
          <span>¿Borrar las {alerts.length} alertas guardadas? No se puede deshacer.</span>
          <button type="button" onClick={clear} className="rounded-lg border border-rose-500 bg-rose-500/20 px-3 py-1.5 font-semibold text-rose-100">Confirmar limpieza</button>
          <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-slate-600 px-3 py-1.5 font-semibold text-slate-200">Cancelar</button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:border-rose-400">
          Limpiar registro de alarmas
        </button>
      )) : undefined}
    >
      <div className="space-y-3">
        {alerts.length === 0 ? (
          <div className="text-center py-16 text-slate-500 space-y-2">
            <History className="w-10 h-10 mx-auto text-slate-600 mb-2" />
            <p className="text-xs">No hay alertas registradas todavía.</p>
            <p className="text-xs text-slate-600">
              Aquí aparecerán las entradas confirmadas, el movimiento rápido, los mínimos, bStocks, tu seguimiento y Mercados abiertos.
            </p>
          </div>
        ) : <>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-xs text-slate-400">Buscar en el historial
              <input aria-label="Filtrar historial por texto" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Símbolo, módulo o motivo" className="min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100" />
            </label>
            <label className="grid gap-1 text-xs text-slate-400">Motivo
              <select aria-label="Filtrar historial por motivo" value={reason} onChange={event => setReason(event.target.value)} className="min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100">
                <option value="all">Todos los motivos</option>
                {reasonOptions.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
              </select>
            </label>
          </div>
          <p className="text-xs text-slate-500" data-testid="history-filter-count">{filtered.length} de {alerts.length} alertas</p>
          {filtered.length === 0 && <p className="py-8 text-center text-xs text-slate-400">Ninguna alerta coincide con el filtro.</p>}
          {filtered.map(alert => {
            const liveCoin = currentCoins.find(coin => coin.symbol === alert.symbol);
            const hasLivePrice = !!liveCoin && Number.isFinite(liveCoin.lastPrice) && liveCoin.lastPrice > 0;
            const performanceSinceAlert = hasLivePrice && alert.priceAtTrigger > 0
              ? ((liveCoin.lastPrice - alert.priceAtTrigger) / alert.priceAtTrigger) * 100
              : undefined;
            const isProfit = (performanceSinceAlert ?? 0) > 0;
            const suppressed = alert.delivery.suppressedBy.map(suppressedByLabel);
            return (
              <div key={alert.id} data-testid="alert-card" className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/90 space-y-2.5 hover:border-slate-700 transition">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={getBinanceTradeUrl(alert.baseAsset, alert.quoteAsset)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-white font-mono text-sm hover:text-amber-400 underline decoration-amber-500/40 hover:decoration-amber-400 flex items-center gap-1 group/link"
                      title="Abrir en Binance Spot"
                    >
                      <span>{alert.baseAsset || alert.symbol}<span className="text-xs text-slate-400">/{alert.quoteAsset || '—'}</span></span>
                      <ExternalLink className="w-3 h-3 text-slate-500 group-hover/link:text-amber-400" />
                    </a>
                    <span data-testid="alert-module" className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-900 text-xs text-slate-300">{alertModuleLabel(alert)}</span>
                  </div>
                  <time data-testid="alert-time" dateTime={new Date(alert.observedAt).toISOString()} className="text-xs text-slate-400 flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3" />{chileDateTime(alert.observedAt)} · Chile
                  </time>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {alert.reasons.map((reason, index) => (
                    <span key={`${reason.code}-${index}`} data-testid="alert-reason" className="px-1.5 py-0.5 rounded font-mono text-xs font-semibold border border-violet-500/30 bg-violet-500/15 text-violet-200">{reason.label}</span>
                  ))}
                </div>
                {alert.reasons.some(reason => reason.detail) && <p className="text-xs text-slate-400">{alert.reasons.filter(reason => reason.detail).map(reason => `${reason.label}: ${reason.detail}`).join(' · ')}</p>}
                {alert.unusualWindows?.length ? (
                  <div className="text-xs text-violet-300">
                    {alert.unusualWindows.map(window => (
                      <div key={window.period}>
                        {window.direction === 'up' ? 'Subida' : 'Caída'} {window.period}: {window.change >= 0 ? '+' : ''}{window.change.toFixed(2)}% · umbral {window.threshold.toFixed(2)}%
                        {window.context && <span className="block text-amber-200 text-xs">{window.context.label}</span>}
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="grid grid-cols-2 gap-2 text-xs font-mono bg-slate-900/60 p-2.5 rounded-xl border border-slate-800/60 sm:grid-cols-3">
                  <div>
                    <span className="text-slate-500 text-xs block">Precio al disparar</span>
                    <span className="text-slate-200 font-semibold">${formatPrice(alert.priceAtTrigger)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-xs block">Precio actual</span>
                    {hasLivePrice
                      ? <span className="text-white font-bold">${formatPrice(liveCoin.lastPrice)}</span>
                      : <span className="text-slate-400">No disponible</span>}
                  </div>
                  <div className="col-span-2 sm:col-span-1 sm:text-right">
                    {performanceSinceAlert !== undefined ? <>
                      <span className="text-slate-500 text-xs block">Desde la alerta</span>
                      <span className={`font-bold flex items-center justify-end gap-0.5 ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isProfit ? <ArrowUpRight className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {performanceSinceAlert > 0 ? `+${performanceSinceAlert.toFixed(2)}%` : `${performanceSinceAlert.toFixed(2)}%`}
                      </span>
                    </> : <span className="text-xs text-slate-500" data-testid="alert-snapshot">Instantánea del aviso: ${formatPrice(alert.priceAtTrigger)}{alert.dropPercent ? ` · variación ${alert.dropPercent.toFixed(2)}%` : ''}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="alert-delivery" data-status={alert.delivery.status}>
                  <span className={`px-1.5 py-0.5 rounded border font-semibold ${statusTone[alert.delivery.status]}`}>{deliveryStatusLabel[alert.delivery.status]}</span>
                  <span className="text-slate-400">Audio: {alert.delivery.channels.audio ? 'sí' : 'no'} · Notificación: {alert.delivery.channels.notification ? 'sí' : 'no'} · Registro: {alert.delivery.channels.record ? 'sí' : 'no'}</span>
                  {suppressed.map(label => <span key={label} className="px-1.5 py-0.5 rounded border border-slate-700 text-slate-400">{label}</span>)}
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  {liveCoin ? (
                    <button
                      type="button"
                      onClick={() => { onSelectCoin(liveCoin); onClose(); }}
                      className="text-amber-400 hover:text-amber-300 font-medium text-xs cursor-pointer"
                    >
                      Ver Calculadora &rarr;
                    </button>
                  ) : <span className="text-slate-500">Par sin cotización actual: se conserva la instantánea del aviso.</span>}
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
          })}
        </>}
      </div>
    </Dialog>
  );
};
