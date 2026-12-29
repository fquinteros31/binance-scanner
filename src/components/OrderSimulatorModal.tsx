import React, { useState } from 'react';
import { simulateSpot } from '../utils/simulation';
import { formatPrice } from '../utils/binance';
import { Dialog } from './ui/Dialog';
import { NumberField } from './ui/NumberField';

export function OrderSimulatorModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [investment, setInvestment] = useState(500), [entry, setEntry] = useState(100), [gain, setGain] = useState(10), [loss, setLoss] = useState(5), [cost, setCost] = useState(0.2);
  const result = simulateSpot(investment, entry, gain, loss, cost);
  const fields = [
    { label: 'Capital USDT', value: investment, set: setInvestment, min: 0, max: undefined, unit: 'USDT', help: 'Importe máximo dispuesto para la operación simulada.' },
    { label: 'Precio de entrada USDT', value: entry, set: setEntry, min: 0, max: undefined, unit: 'USDT', help: 'Debe ser mayor que cero.' },
    { label: 'Objetivo de subida %', value: gain, set: setGain, min: 0, max: undefined, unit: '%', help: 'Se expresa en puntos porcentuales: 10 equivale a +10 %.' },
    { label: 'Distancia al stop %', value: loss, set: setLoss, min: 0, max: 100, unit: '%', help: 'Entre 0 y 100 %. 5 equivale a −5 %.' },
    { label: 'Coste por operación %', value: cost, set: setCost, min: 0, max: 100, unit: '%', help: 'Comisión y deslizamiento estimados; 2 equivale a 2 %, no a 0,02 %.' },
  ];
  return <Dialog
    open={isOpen}
    onClose={onClose}
    title="Simulador Spot"
    description="Escenario hipotético con precios elegidos por ti. Para usar el precio de una moneda, abre su detalle en la tabla. Esta aplicación no envía órdenes ni necesita claves de Binance."
    width="lg"
    initialFocus="first-field"
  >
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map(field => <NumberField
        key={field.label}
        label={field.label}
        value={field.value}
        onChange={field.set}
        min={field.min}
        max={field.max}
        unit={field.unit}
        help={field.help}
        required
      />)}
    </div>
    {result
      ? <div className="mt-4 space-y-2 font-mono text-sm"><p>Unidades: {formatPrice(result.quantity)}</p><p>Objetivo: {formatPrice(result.target)} USDT · Resultado: {result.profit.toFixed(2)} USDT</p><p>Stop: {formatPrice(result.stop)} USDT · Pérdida: {result.loss.toFixed(2)} USDT</p><p>Beneficio/riesgo: {result.ratio?.toFixed(2) ?? '-'}</p></div>
      : <p role="alert" className="mt-4 text-sm text-rose-300">Revisa los valores: entrada positiva, stop entre 0 y 100 %, costes entre 0 y 100 %.</p>}
    <p className="mt-4 text-xs text-slate-500">El coste estimado incluye comisión y deslizamiento en cada operación. No garantiza el precio de ejecución del stop ni que se alcance el objetivo.</p>
  </Dialog>;
}
