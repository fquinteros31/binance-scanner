import React, { useState } from 'react';
import { X } from 'lucide-react';
import { simulateSpot } from '../utils/simulation';
import { formatPrice } from '../utils/binance';

export function OrderSimulatorModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [investment, setInvestment] = useState(500), [entry, setEntry] = useState(100), [gain, setGain] = useState(10), [loss, setLoss] = useState(5), [cost, setCost] = useState(0.2);
  if (!isOpen) return null;
  const result = simulateSpot(investment, entry, gain, loss, cost);
  return <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"><section role="dialog" aria-label="Simulador Spot" aria-modal="true" className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"><div className="flex justify-between"><h2 className="font-bold">Simulador Spot</h2><button aria-label="Cerrar simulador" onClick={onClose}><X size={20} /></button></div><p className="text-xs text-slate-400">Escenario hipotético con precios elegidos por ti. Para usar el precio de una moneda, abre su detalle en la tabla. Esta aplicación no envía órdenes ni necesita claves de Binance.</p><div className="grid grid-cols-2 gap-3">{[
    { label: 'Capital USDT', value: investment, set: setInvestment }, { label: 'Precio de entrada USDT', value: entry, set: setEntry }, { label: 'Objetivo de subida %', value: gain, set: setGain }, { label: 'Distancia al stop %', value: loss, set: setLoss }, { label: 'Coste por operación %', value: cost, set: setCost },
  ].map(field => <label key={field.label} className="text-xs text-slate-400">{field.label}<input className="block w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg p-2 text-white" type="number" min="0" step="any" value={field.value} onChange={e => field.set(Number(e.target.value))} /></label>)}</div>
    {result ? <div className="space-y-2 text-sm font-mono"><p>Unidades: {formatPrice(result.quantity)}</p><p>Objetivo: {formatPrice(result.target)} USDT · Resultado: {result.profit.toFixed(2)} USDT</p><p>Stop: {formatPrice(result.stop)} USDT · Pérdida: {result.loss.toFixed(2)} USDT</p><p>Beneficio/riesgo: {result.ratio?.toFixed(2) ?? '—'}</p></div> : <p role="alert" className="text-rose-300 text-sm">Revisa los valores: entrada positiva, stop entre 0 y 100 %, costes entre 0 y 100 %.</p>}
    <p className="text-xs text-slate-500">El coste estimado incluye comisión y deslizamiento en cada operación. No garantiza el precio de ejecución del stop ni que se alcance el objetivo.</p>
  </section></div>;
}
