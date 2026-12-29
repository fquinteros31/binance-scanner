import React, { useState } from 'react';
import { simulateSpot } from '../utils/simulation';
import { formatPrice } from '../utils/binance';
import { Dialog } from './ui/Dialog';

export function OrderSimulatorModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [investment, setInvestment] = useState(500), [entry, setEntry] = useState(100), [gain, setGain] = useState(10), [loss, setLoss] = useState(5), [cost, setCost] = useState(0.2);
  const result = simulateSpot(investment, entry, gain, loss, cost);
  return <Dialog
    open={isOpen}
    onClose={onClose}
    title="Simulador Spot"
    description="Escenario hipotético con precios elegidos por ti. Para usar el precio de una moneda, abre su detalle en la tabla. Esta aplicación no envía órdenes ni necesita claves de Binance."
    width="lg"
    initialFocus="first-field"
  >
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {[
        { label: 'Capital USDT', value: investment, set: setInvestment }, { label: 'Precio de entrada USDT', value: entry, set: setEntry },
        { label: 'Objetivo de subida %', value: gain, set: setGain }, { label: 'Distancia al stop %', value: loss, set: setLoss },
        { label: 'Coste por operación %', value: cost, set: setCost },
      ].map(field => <label key={field.label} className="text-xs text-slate-400">{field.label}<input className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white" type="number" min="0" step="any" value={field.value} onChange={event => field.set(Number(event.target.value))} /></label>)}
    </div>
    {result
      ? <div className="mt-4 space-y-2 font-mono text-sm"><p>Unidades: {formatPrice(result.quantity)}</p><p>Objetivo: {formatPrice(result.target)} USDT · Resultado: {result.profit.toFixed(2)} USDT</p><p>Stop: {formatPrice(result.stop)} USDT · Pérdida: {result.loss.toFixed(2)} USDT</p><p>Beneficio/riesgo: {result.ratio?.toFixed(2) ?? '-'}</p></div>
      : <p role="alert" className="mt-4 text-sm text-rose-300">Revisa los valores: entrada positiva, stop entre 0 y 100 %, costes entre 0 y 100 %.</p>}
    <p className="mt-4 text-xs text-slate-500">El coste estimado incluye comisión y deslizamiento en cada operación. No garantiza el precio de ejecución del stop ni que se alcance el objetivo.</p>
  </Dialog>;
}
