import assert from 'node:assert/strict';
import test from 'node:test';
import { MarketService } from '../src/services/market';
import { needsMatch, normalizeHistoryNeeds, scannerHistoryNeeds } from '../src/utils/scannerNeeds';
import type { BinanceTicker } from '../src/types';

test('F05 matriz de necesidades: Mínimos 1h sin métricas largas evita 1h y pide 1d; métricas/distancias lo activan', () => {
  assert.deepEqual(scannerHistoryNeeds('bottoms', [], '1h', []), { hourly: false, daily: true });
  assert.deepEqual(scannerHistoryNeeds('bottoms', [], '7d', []), { hourly: true, daily: true });
  assert.deepEqual(scannerHistoryNeeds('bottoms', ['14dChange'], '4h', []), { hourly: true, daily: true });
  assert.deepEqual(scannerHistoryNeeds('bottoms', [], '4h', ['2d']), { hourly: true, daily: true });
  assert.deepEqual(scannerHistoryNeeds('dips', ['24hChange'], '2d', []), { hourly: false, daily: false });
  assert.deepEqual(scannerHistoryNeeds('dips', ['24hChange'], '4h', ['30d']), { hourly: false, daily: true });
  assert.deepEqual(scannerHistoryNeeds('dips', ['4dChange'], '4h', []), { hourly: true, daily: false });
  assert.deepEqual(scannerHistoryNeeds('opportunities', ['14dChange'], '4h', []), { hourly: true, daily: false });
  assert.deepEqual(scannerHistoryNeeds('pumps', ['7dChange'], '4h', ['2m']), { hourly: true, daily: true });
  assert.equal(needsMatch({ hourly: false, daily: false }, { samples: {}, lowBars: {} }), false);
  assert.equal(needsMatch({ hourly: true, daily: false }, { samples: {} }), true);
  assert.equal(needsMatch({ hourly: false, daily: true }, { samples: { hourly: [] } }), true);
  assert.equal(needsMatch({ hourly: true, daily: true }, { samples: { hourly: [] }, lowBars: { daily: [] } }), false);
  assert.deepEqual(normalizeHistoryNeeds(false, 'dips'), { hourly: true, daily: false });
  assert.deepEqual(normalizeHistoryNeeds(false, 'bottoms'), { hourly: false, daily: true });
  assert.deepEqual(normalizeHistoryNeeds(true, 'dips'), { hourly: true, daily: true });
});

test('F05 MarketService.scan pide solo los intervalos largos solicitados y reutiliza el índice de tickers', async () => {
  const now = 1_800_000_000_000;
  const cases: Array<[{ hourly: boolean; daily: boolean }, string]> = [
    [{ hourly: false, daily: false }, 'AAAUSDT'],
    [{ hourly: true, daily: false }, 'BBBUSDT'],
    [{ hourly: false, daily: true }, 'CCCUSDT'],
    [{ hourly: true, daily: true }, 'DDDUSDT'],
  ];
  const symbols = cases.map(([, symbol]) => symbol);
  const restTicker = (symbol: string) => ({ symbol, lastPrice: '100', openPrice: '100', highPrice: '101', lowPrice: '99', priceChange: '0', priceChangePercent: '0', quoteVolume: '1000', volume: '10', closeTime: now, count: 10 });
  const index = new Map(symbols.map(symbol => [symbol, { ...restTicker(symbol), openTime: 0, weightedAvgPrice: '0', prevClosePrice: '0', lastQty: '0', bidPrice: '0', bidQty: '0', askPrice: '0', askQty: '0', firstId: 0, lastId: 0 } as unknown as BinanceTicker]));
  async function intervalsFor(needs: { hourly: boolean; daily: boolean }, symbol: string) {
    const intervals: string[] = [];
    const service = new MarketService((async (input: string) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/exchangeInfo')) return new Response(JSON.stringify({ symbols: symbols.map(symbol => ({ symbol, baseAsset: symbol.slice(0, -4), quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true })) }));
      if (url.pathname.endsWith('/klines')) {
        const interval = url.searchParams.get('interval') ?? '';
        intervals.push(interval);
        const size = interval === '1d' ? 86_400_000 : interval === '1h' ? 3_600_000 : interval === '1m' ? 60_000 : 300_000;
        const limit = Math.max(1, Math.min(5, Number(url.searchParams.get('limit') ?? 1)));
        const end = Math.floor(now / size) * size;
        const bars = Array.from({ length: limit }, (_, i) => { const at = end - (limit - 1 - i) * size; return [at, '100', '101', '99', '100', '1', at + size - 1, '100', 1, '0.5', '50', '0']; });
        return new Response(JSON.stringify(bars));
      }
      return new Response(JSON.stringify([restTicker(symbol)]));
    }) as typeof fetch, () => now);
    const result = await service.scan([symbol], 'dips', undefined, needs, index);
    assert.equal(result.length, 1);
    return [...new Set(intervals)].sort();
  }
  assert.deepEqual(await intervalsFor(cases[0][0], cases[0][1]), ['1m', '5m']);
  assert.deepEqual(await intervalsFor(cases[1][0], cases[1][1]), ['1h', '1m', '5m']);
  assert.deepEqual(await intervalsFor(cases[2][0], cases[2][1]), ['1d', '1m', '5m']);
  assert.deepEqual(await intervalsFor(cases[3][0], cases[3][1]), ['1d', '1h', '1m', '5m']);
});
