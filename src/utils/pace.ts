import { FRESHNESS_MS } from './freshness';

export type PriceSample = [number, number];
export type Pace = { buyerRatio?: number; relativeVolume?: number; quoteVolume?: number; trendNet?: number; efficiency?: number; closedMinute?: boolean; label: string; range?: number; net?: number; direction?: 'up' | 'down' | 'sideways'; updatedAt?: number; seconds?: number; reason: string };

export function appendPrice(samples: PriceSample[], at: number, price: number, now: number): PriceSample[] {
  const recent = samples.filter(([t]) => t >= now - 120_000);
  if (!Number.isFinite(at) || !Number.isFinite(price) || price <= 0 || at > now || at <= (recent.at(-1)?.[0] ?? 0)) return recent;
  return [...recent, [at, price] as PriceSample].slice(-180);
}

// Compare equal 60-second windows, not tick counts or summed tick returns.
export function measurePace(samples: PriceSample[], now: number): Pace {
  const last = samples.at(-1);
  if (!last || now - last[0] > FRESHNESS_MS.observedMovement) return { label: 'Sin datos', reason: 'Faltan precios de los últimos 15 s' };
  const target = now - 60_000;
  let index = samples.length - 1;
  while (index >= 0 && samples[index][0] > target) index--;
  if (index < 0) return { label: 'Midiendo', seconds: Math.max(1, Math.ceil((samples[0][0] + 60_000 - now) / 1000)), reason: 'Se necesita un minuto observado completo' };
  const window = samples.slice(index);
  if (target - window[0][0] > 10_000 || window.some(([t], i) => i > 0 && t - window[i - 1][0] > 20_000)) return { label: 'Sin datos', reason: 'Hay un hueco en la observación; esperando continuidad' };
  const prices = window.map(([, price]) => price);
  const range = (Math.max(...prices) / Math.min(...prices) - 1) * 100;
  const net = (last[1] / window[0][1] - 1) * 100;
  return { label: range + 1e-10 < 0.1 ? 'Lento' : range + 1e-10 < 0.5 ? 'Moderado' : range + 1e-10 < 1.5 ? 'Rápido' : 'Muy rápido',
    range, net, direction: Math.abs(net) < 0.02 ? 'sideways' : net > 0 ? 'up' : 'down', updatedAt: last[0],
    reason: 'Rango observado ≈60 s: <0,1% lento; <0,5% moderado; <1,5% rápido; ≥1,5% muy rápido. No predice la próxima dirección.' };
}

export function closedMinutePace(candles: import('./analysis').Candle[], now: number): Pace | undefined {
  const closed=candles.filter(k=>k.closeTime<now),k=closed.at(-1);
  if(!k || now-k.closeTime>FRESHNESS_MS.closedMinutePace || k.closeTime-k.time!==59999 || !(k.low>0)) return;
  const range=(k.high/k.low-1)*100, net=(k.close/k.open-1)*100;
  const ref=candles.filter(c=>c.closeTime<k.time).slice(-20);
  const continuous=ref.length===20&&ref.at(-1)!.time===k.time-60000&&ref.every((c,i)=>!i||c.time-ref[i-1].time===60000);
  const mean=continuous?ref.reduce((s,c)=>s+c.quoteVolume,0)/20:0;
  // Tendencia de 5 min: toma las últimas 6 velas cerradas de 1 minuto.
  // trendNet compara apertura de la primera vela con cierre de la sexta (6 min de duración).
  // efficiency divide ese mismo desplazamiento entre la suma de los 5 tramos cierre-cierre.
  const trend=closed.slice(-6),trendNet=trend.length===6?(trend.at(-1)!.close/trend[0].open-1)*100:net;
  const path=trend.slice(1).reduce((sum,c,i)=>sum+Math.abs(c.close-trend[i].close),0),efficiency=path>0?Math.min(1,Math.abs(trend.at(-1)!.close-trend[0].open)/path):0;
  const direction=Math.abs(trendNet)<.05?'sideways':trendNet>0?'up':'down';
  return {closedMinute:true,range,net,trendNet,efficiency,quoteVolume:k.quoteVolume,buyerRatio:k.quoteVolume>0?k.buyQuoteVolume/k.quoteVolume*100:undefined,relativeVolume:mean>0?k.quoteVolume/mean:undefined,direction,updatedAt:k.closeTime,label:range<.1?'Lento':range<.5?'Moderado':range<1.5?'Rápido':'Muy rápido',reason:`Minuto cerrado ${new Date(k.time).toLocaleTimeString('es-CL')}–${new Date(k.closeTime+1).toLocaleTimeString('es-CL')}. Dirección: resultado de 5 min y eficiencia del recorrido; tolera retrocesos intermedios. Se conserva hasta el próximo minuto completo.`};
}
