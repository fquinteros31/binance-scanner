import { SharedRequests } from '../services/sharedRequest';
import { asRecord, readPreference, writePreference } from '../services/preferences';
import bundled from './catalog.json';
export const catalogUrl = 'https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/market/token/rwa/stock/detail/list/ai?type=3';
export type BStock = { symbol: string; asset: string; underlying: string; multiplier?: number; contract?: string; chain?: string; conflict: boolean };
export type CatalogSource = 'bundled' | 'cache' | 'network';
export type Catalog = { assets: BStock[]; fetchedAt: number; fallback: boolean; source?: CatalogSource };
export function catalogOriginLabel(catalog: Catalog) {
  return catalog.source === 'network' ? 'consulta en esta sesión' : catalog.source === 'cache' ? 'caché local verificada' : 'copia incluida en la app';
}
export function parseCatalog(raw: unknown): BStock[] {
  if (!Array.isArray(raw)) throw new Error('Catálogo bStocks inválido');
  const assets = new Map<string, BStock>();
  for (const r of raw) {
    if (r?.type !== 3 || !/^[A-Z0-9]+USDT$/.test(r.cs) || !/^[A-Z0-9]+$/.test(r.ticker)) continue;
    const next: BStock = { symbol: r.cs, asset: r.cs.slice(0, -4), underlying: r.ticker, multiplier: +r.multiplier > 0 && Number.isFinite(+r.multiplier) ? +r.multiplier : undefined, contract: /^0x[0-9a-fA-F]{40}$/.test(r.contractAddress) ? r.contractAddress : undefined, chain: String(r.chainId), conflict: false };
    const old = assets.get(next.symbol);
    if (old) {
      const conflict = old.conflict || old.underlying !== next.underlying || old.contract !== next.contract || old.multiplier !== next.multiplier;
      assets.set(next.symbol, { ...old, conflict, ...(conflict ? { contract: undefined, multiplier: undefined } : {}) });
    } else assets.set(next.symbol, next);
  }
  if (!assets.size) throw new Error('Catálogo bStocks vacío');
  return [...assets.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
}
let memoryCatalog: Catalog | undefined;
const catalogRequests = new SharedRequests<Catalog>();
export const catalogTtl = 60 * 60_000;
export function initialCatalog(): Catalog {
  if (memoryCatalog) return memoryCatalog;
  let best: Catalog = { assets: parseCatalog(bundled.data), fetchedAt: bundled.fetchedAt, fallback: true, source: 'bundled' };
  try {
    const saved = readPreference<{ data: unknown; fetchedAt: number } | undefined>('bstocks_catalog_v1', value => {
      const record = asRecord(value);
      return record && typeof record.fetchedAt === 'number' && Number.isFinite(record.fetchedAt) && Array.isArray(record.data)
        ? { data: record.data, fetchedAt: record.fetchedAt } : undefined;
    }, undefined);
    if (saved && saved.fetchedAt > best.fetchedAt && saved.fetchedAt <= Date.now()) best = { assets: parseCatalog(saved.data), fetchedAt: saved.fetchedAt, fallback: true, source: 'cache' };
  } catch { /* The bundled official snapshot works in restricted iframes too. */ }
  memoryCatalog = best;
  return best;
}
export async function fetchCatalog(signal: AbortSignal): Promise<Catalog> {
  signal.throwIfAborted();
  const saved = initialCatalog();
  if (Date.now()-saved.fetchedAt < catalogTtl && saved.fetchedAt <= Date.now()) return saved;
  return catalogRequests.run(catalogUrl, async sharedSignal => {
    const response = await fetch(catalogUrl, { signal: AbortSignal.any([sharedSignal, AbortSignal.timeout(12_000)]) });
    if (!response.ok) throw new Error(`Catálogo HTTP ${response.status}`);
    const raw = await response.json();
    if (raw.code !== '000000') throw new Error('Catálogo no disponible');
    const assets = parseCatalog(raw.data), fetchedAt = Date.now();
    writePreference('bstocks_catalog_v1', { data: raw.data, fetchedAt });
    memoryCatalog = { assets, fetchedAt, fallback: false, source: 'network' };
    return memoryCatalog;
  }, signal);
}
