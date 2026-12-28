import React, { useEffect, useRef, useState } from 'react';
import { formatPrice } from '../utils/binance';
import { formatPercent } from '../utils/scanner';
import { targetDistance, type PriceTarget } from '../utils/priceTargets';

export function PriceTargetCell({ symbol, target, current, onEdit }: { symbol: string; target?: PriceTarget; current: number; onEdit: (symbol: string) => void }) {
  const distance = targetDistance(target?.price, current);
  return <button type="button" aria-label={`Precio objetivo ${symbol}`} onClick={() => onEdit(symbol)} className="text-left min-w-24 hover:text-amber-200" title="Editar precio objetivo. Distancia = (objetivo / precio actual − 1) × 100. Positivo: objetivo arriba; negativo: objetivo abajo.">
    <span className="block font-mono text-amber-200">{target ? String(target.price) : 'NA'}</span>
    {target && <><span className={`block font-mono text-[11px] ${distance === undefined ? 'text-slate-500' : distance >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{formatPercent(distance)}</span><small className="block text-slate-500">{target.triggeredAt ? 'Alerta disparada' : 'Alerta activa'}</small></>}
  </button>;
}
export function PriceTargetModal({ symbol, target, current, onSave, onRemove, onClose }: { symbol: string; target?: PriceTarget; current?: number; onSave: (price: number) => void; onRemove: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const [price,setPrice] = useState(target ? String(target.price) : ''), [error,setError] = useState('');
  useEffect(() => { ref.current?.showModal(); input.current?.focus(); input.current?.select(); return () => ref.current?.close(); }, []);
  return <dialog ref={ref} onCancel={onClose} aria-labelledby="price-target-title" className="m-auto w-[min(94vw,440px)] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 p-5 backdrop:bg-black/70">
    <form onSubmit={e => { e.preventDefault(); const value = Number(price.trim().replace(',', '.')); if (!Number.isFinite(value) || value <= 0) { setError('Ingresa un precio mayor que cero, usando punto o coma decimal.'); return; } onSave(value); }}>
      <h2 id="price-target-title" className="font-bold text-lg">Precio objetivo · {symbol}</h2>
      <p className="text-xs text-slate-400 mt-2">Precio actual: {current ? formatPrice(current) + ' USDT' : 'pendiente'}.</p>
      <label className="block mt-4 text-sm">Objetivo en USDT<input ref={input} aria-label="Objetivo en USDT" inputMode="decimal" value={price} onChange={e => { setPrice(e.target.value); setError(''); }} className="mt-2 block w-full rounded border border-slate-600 bg-slate-950 px-3 py-2" /></label>
      {error && <p role="alert" className="text-rose-300 text-xs mt-2">{error}</p>}
      <p className="text-xs text-slate-400 mt-3">La distancia es (objetivo / actual − 1) × 100: positiva si el objetivo está arriba, negativa si está abajo.</p>
      <p className="text-xs text-slate-400 mt-3">Compartido entre módulos. Vigila la moneda aunque no pase los filtros. Suena una vez al tocar o cruzar el nivel en cualquier dirección; guardar lo reactiva. Requiere la aplicación abierta y cotizaciones recientes. Respeta el sonido y silencio globales.</p>
      {target?.triggeredAt && <p className="text-xs text-amber-300 mt-2">Último aviso: {new Date(target.triggeredAt).toLocaleString('es-CL')}.</p>}
      <div className="flex flex-wrap justify-end gap-2 mt-5 text-sm"><button type="button" onClick={onClose} className="px-3 py-2 rounded border border-slate-700">Cancelar</button>{target && <button type="button" onClick={onRemove} className="px-3 py-2 text-rose-300">Quitar objetivo</button>}<button type="submit" className="rounded bg-amber-300 text-slate-950 px-3 py-2 font-semibold">{target?.triggeredAt ? 'Guardar y reactivar' : 'Guardar objetivo'}</button></div>
    </form>
  </dialog>;
}
