import { useEffect, useMemo, useState } from 'react';
import { marketClient } from '../services/market';
import { useMarketQuotes } from '../hooks/useMarketQuotes';
import { fetchCatalog, initialCatalog } from '../bstocks/catalog';
import { usSession } from '../bstocks/session';
import { basketMood, btcMood, type Mood } from '../utils/marketMood';
import { FRESHNESS_MS, isQuoteFresh } from '../utils/freshness';
import { Button } from './ui/Button';

const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
const color = (m?: Mood) => m === 'Al alza' ? 'text-emerald-300' : m === 'En baja' ? 'text-rose-300' : 'text-slate-200';

export function MarketOverview() {
  const [now, setNow] = useState(Date.now);
  const [expanded, setExpanded] = useState(false);
  const { tickers } = useMarketQuotes();
  const coins = useMemo(() => [...tickers.values()].map(t => ({
    symbol: t.symbol, priceUpdatedAt: Number(t.closeTime), quoteVolume24h: Number(t.quoteVolume), priceChangePercent: Number(t.priceChangePercent),
  })), [tickers]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const [catalog, setCatalog] = useState(initialCatalog);
  const [btc, setBtc] = useState<ReturnType<typeof btcMood>>();
  const [stocks, setStocks] = useState<ReturnType<typeof basketMood>>();
  useEffect(() => { const controller = new AbortController(); fetchCatalog(controller.signal).then(setCatalog).catch(() => {}); return () => controller.abort(); }, []);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try { const candles = await marketClient.candles('BTCUSDT', '5m', 55, controller.signal); const reading = btcMood(candles, Date.now()); if (reading && !controller.signal.aborted) setBtc(reading); } catch { /* Conserva la última referencia con fecha. */ }
      if (!controller.signal.aborted) timer = setTimeout(run, Math.max(2000, 60000 - Date.now() % 60000 + 1500));
    };
    void run(); return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  useEffect(() => {
    const symbols = new Set(catalog.assets.filter(a => !a.conflict).map(a => a.symbol));
    const available = coins.filter(c => symbols.has(c.symbol));
    const fresh = available.filter(c => isQuoteFresh(c.priceUpdatedAt, now, FRESHNESS_MS.quoteAcrossModules) && c.quoteVolume24h > 0 && Number.isFinite(c.priceChangePercent));
    const reading = basketMood(fresh.map(c => c.priceChangePercent), available.length, Math.min(...fresh.map(c => c.priceUpdatedAt!)));
    if (reading) setStocks(reading);
  }, [coins, catalog, now]);
  const btcStale = !!btc && now - btc.at > 360000, stocksStale = !!stocks && now - stocks.at > 30000;
  const btcAge = btc ? Math.max(0, Math.round((now - (btc.at + 1)) / 1000)) : undefined;
  const stocksAge = stocks ? Math.max(0, Math.round((now - stocks.at) / 1000)) : undefined;
  return <section aria-label="Panorama del mercado" data-testid="market-overview" className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2" title="Referencia BTC con velas cerradas de 5 minutos. Dirección por cambio de 1 h: alza >0,30%, baja <-0,30%; resto neutro. 4 h aporta contexto. No representa todas las criptomonedas ni confirma una entrada.">
        <h2 className={`text-xs font-semibold ${color(btc?.mood)}`}>Cripto · BTC: {btcStale ? 'Última lectura — ' : ''}{btc?.mood ?? 'Cargando referencia'}</h2>
        {btc && <span className="hidden text-slate-300 sm:inline">1 h {pct(btc.hour)} · 4 h {pct(btc.fourHours)}</span>}
        {btcAge !== undefined && <span className="text-slate-500">hace {btcAge} s</span>}
      </div>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2" title="Cesta de tokens bStocks Spot disponibles, con igual peso. Alza/baja: mediana 24 h supera ±0,30% y al menos 60% acompaña esa dirección. Exige 5 activos y 60% de cobertura. Neutro también incluye un mercado dividido. No es un índice bursátil oficial.">
        <h2 className={`text-xs font-semibold ${color(stocks?.mood)}`}>bStocks: {stocksStale ? 'Última lectura — ' : ''}{stocks?.mood ?? 'Cobertura insuficiente'}</h2>
        {stocks && <span className="hidden text-slate-300 sm:inline">mediana 24 h {pct(stocks.median)} · {stocks.count}/{stocks.total} activos</span>}
        {stocksAge !== undefined && <span className="text-slate-500">hace {stocksAge} s</span>}
      </div>
      <Button variant="ghost" size="sm" className="ml-auto" aria-expanded={expanded} aria-controls="market-overview-detail" onClick={() => setExpanded(value => !value)}>{expanded ? 'Ocultar detalle' : 'Ver detalle'}</Button>
    </div>
    {expanded && <div id="market-overview-detail" className="mt-2 grid gap-2 border-t border-slate-800 pt-2 md:grid-cols-2">
      <div>
        {btc && <p className="text-slate-300">1 h {pct(btc.hour)} · 4 h {pct(btc.fourHours)}</p>}
        <p className="text-slate-400">Dirección de 1 h · cierres de 5 min{btc ? ` · cierre ${new Date(btc.at + 1).toLocaleTimeString('es-CL')}` : ''}{btcStale ? ' · referencia desactualizada' : ''}</p>
      </div>
      <div>
        {stocks && <p className="text-slate-300">Mediana 24 h {pct(stocks.median)} · ▲ {stocks.rising} · → {stocks.flat} · ▼ {stocks.falling}</p>}
        <p className="text-slate-400">Cesta de tokens · {usSession(now).label}{stocks ? ` · ${stocks.count}/${stocks.total} con precio reciente · ${new Date(stocks.at).toLocaleTimeString('es-CL')}` : ''}{stocksStale ? ' · referencia desactualizada' : ''}</p>
      </div>
    </div>}
  </section>;
}
