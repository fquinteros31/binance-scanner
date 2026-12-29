import { BinanceTicker, ProcessedCoin } from '../types';

export const QUOTE_ASSETS = ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY'];

export function isSpotPairAllowed(symbol: string, _baseAsset?: string): boolean {
  if (!symbol) return false;
  const upper = symbol.toUpperCase();
  
  // Check leveraged tokens
  if (
    upper.endsWith('UPUSDT') || upper.endsWith('DOWNUSDT') ||
    upper.endsWith('UPUSDC') || upper.endsWith('DOWNUSDC') ||
    upper.endsWith('UPBTC') || upper.endsWith('DOWNBTC') ||
    upper.endsWith('BULLUSDT') || upper.endsWith('BEARUSDT')
  ) {
    return false;
  }

  return true;
}

export function parseSymbol(rawSymbol: string): { baseAsset: string; quoteAsset: string } {
  for (const quote of QUOTE_ASSETS) {
    if (rawSymbol.endsWith(quote)) {
      const base = rawSymbol.slice(0, -quote.length);
      return { baseAsset: base, quoteAsset: quote };
    }
  }
  return { baseAsset: rawSymbol, quoteAsset: 'OTHER' };
}

// Calculate standard deviation of price changes to detect abnormal drops
export function calculateAbnormalThresholds(tickers: BinanceTicker[]) {
  const changes = tickers
    .map((t) => parseFloat(t.priceChangePercent))
    .filter((v) => !isNaN(v) && isFinite(v));

  if (changes.length === 0) return { mean: 0, stdDev: 5 };

  const mean = changes.reduce((a, b) => a + b, 0) / changes.length;
  const variance =
    changes.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / changes.length;
  const stdDev = Math.sqrt(variance) || 5;

  return { mean, stdDev };
}

export function processBinanceTicker(
  raw: BinanceTicker,
  marketStats?: { mean: number; stdDev: number },
  existingCoin?: ProcessedCoin
): ProcessedCoin {
  const { baseAsset, quoteAsset } = parseSymbol(raw.symbol);
  const lastPrice = parseFloat(raw.lastPrice) || 0;
  const priceChangePercent = parseFloat(raw.priceChangePercent) || 0;
  const highPrice24h = parseFloat(raw.highPrice) || lastPrice;
  const lowPrice24h = parseFloat(raw.lowPrice) || lastPrice;
  const quoteVolume24h = parseFloat(raw.quoteVolume) || 0;
  const baseVolume24h = parseFloat(raw.volume) || 0;

  // Drop from 24h peak/high
  const dropFromHighPercent =
    highPrice24h > 0 ? ((lastPrice - highPrice24h) / highPrice24h) * 100 : 0;

  // Rebound from 24h bottom/low
  const reboundFromLowPercent =
    lowPrice24h > 0 ? ((lastPrice - lowPrice24h) / lowPrice24h) * 100 : 0;

  const resolveTimeframe = (_rawChange: number | undefined, rawBase: number | undefined, _existingChange: number | undefined, existingBase: number | undefined, _intraday = true) => {
    const base = rawBase ?? existingBase;
    return { base, change: base && Number.isFinite(base) && base > 0 && lastPrice > 0 ? (lastPrice / base - 1) * 100 : NaN };
  };

  const tf5m = resolveTimeframe(raw.priceChange5m, raw.basePrice5m, existingCoin?.priceChange5m, existingCoin?.basePrice5m);
  const basePrice5m = tf5m.base, priceChange5m = tf5m.change;
  const tf15m = resolveTimeframe(raw.priceChange15m, raw.basePrice15m, existingCoin?.priceChange15m, existingCoin?.basePrice15m, true);
  const basePrice15m = tf15m.base;
  const priceChange15m = tf15m.change;

  const tf30m = resolveTimeframe(raw.priceChange30m, raw.basePrice30m, existingCoin?.priceChange30m, existingCoin?.basePrice30m, true);
  const basePrice30m = tf30m.base;
  const priceChange30m = tf30m.change;

  const tf1h = resolveTimeframe(raw.priceChange1h, raw.basePrice1h, existingCoin?.priceChange1h, existingCoin?.basePrice1h, true);
  const basePrice1h = tf1h.base;
  const priceChange1h = tf1h.change;

  const tf2h = resolveTimeframe(raw.priceChange2h, raw.basePrice2h, existingCoin?.priceChange2h, existingCoin?.basePrice2h, true);
  const basePrice2h = tf2h.base;
  const priceChange2h = tf2h.change;

  const tf4h = resolveTimeframe(raw.priceChange4h, raw.basePrice4h, existingCoin?.priceChange4h, existingCoin?.basePrice4h, true);
  const basePrice4h = tf4h.base;
  const priceChange4h = tf4h.change;

  const tf8h = resolveTimeframe(raw.priceChange8h, raw.basePrice8h, existingCoin?.priceChange8h, existingCoin?.basePrice8h, true);
  const basePrice8h = tf8h.base;
  const priceChange8h = tf8h.change;

  const tf12h = resolveTimeframe(raw.priceChange12h, raw.basePrice12h, existingCoin?.priceChange12h, existingCoin?.basePrice12h, true);
  const basePrice12h = tf12h.base;
  const priceChange12h = tf12h.change;

  const tf4d = resolveTimeframe(raw.priceChange4d, raw.basePrice4d, existingCoin?.priceChange4d, existingCoin?.basePrice4d, false);
  const basePrice4d = tf4d.base, priceChange4d = tf4d.change;
  const tf7d = resolveTimeframe(raw.priceChange7d, raw.basePrice7d, existingCoin?.priceChange7d, existingCoin?.basePrice7d, false);
  const basePrice7d = tf7d.base;
  const priceChange7d = tf7d.change;

  const tf14d = resolveTimeframe(raw.priceChange14d, raw.basePrice14d, existingCoin?.priceChange14d, existingCoin?.basePrice14d, false);
  const basePrice14d = tf14d.base;
  const priceChange14d = tf14d.change;

  const priceChange24h = priceChangePercent;

  // Abnormal volatility calculation: how many standard deviations below the mean market movement
  let volatilityScore = 0;
  let isAbnormalDrop = false;
  // A coin can ONLY have an abnormal drop if it is actually in a real negative drop
  const isActualDrop = priceChangePercent < 0 || dropFromHighPercent <= -10;
  if (isActualDrop) {
    if (marketStats && marketStats.stdDev > 0) {
      volatilityScore = (priceChangePercent - marketStats.mean) / marketStats.stdDev;
      // If it's more than 2.2 standard deviations below the mean drop, or 24h change < -20%
      if (volatilityScore <= -2.2 || priceChangePercent <= -20) {
        isAbnormalDrop = true;
      }
    } else if (priceChangePercent <= -20 || dropFromHighPercent <= -25) {
      isAbnormalDrop = true;
    }
  }

  // Detect if dropping after a strong prior pump (user insight: drops after heavy run-ups have lower rebound probability)
  const isPostPumpDump = (priceChange7d >= 20 || priceChangePercent >= 14) && (priceChange15m <= -0.8 || priceChange1h <= -2.0);

  return {
    ...existingCoin,
    symbol: raw.symbol,
    baseAsset,
    quoteAsset,
    isUS: raw.isUS,
    isLessThan6Months: raw.isLessThan6Months ?? existingCoin?.isLessThan6Months ?? false,
    coinAgeDays: raw.coinAgeDays ?? existingCoin?.coinAgeDays,
    lastPrice,
    priceChangePercent,
    priceChange5m,
    priceChange15m,
    priceChange30m,
    priceChange1h,
    priceChange2h,
    priceChange4h,
    priceChange8h,
    priceChange12h,
    priceChange24h,
    priceChange4d,
    priceChange7d,
    priceChange14d,
    basePrice5m,
    basePrice15m,
    basePrice30m,
    basePrice1h,
    basePrice2h,
    basePrice4h,
    basePrice8h,
    basePrice12h,
    basePrice4d,
    basePrice7d,
    basePrice14d,
    isRetainedInTable: existingCoin?.isRetainedInTable,
    tableEnteredAt: existingCoin?.tableEnteredAt,
    tableRetainedUntil: existingCoin?.tableRetainedUntil,
    secondsRemainingInRetention: existingCoin?.secondsRemainingInRetention,
    isReboundedAboveThreshold: existingCoin?.isReboundedAboveThreshold,
    highPrice24h,
    lowPrice24h,
    dropFromHighPercent,
    reboundFromLowPercent,
    quoteVolume24h,
    baseVolume24h,
    count: raw.count || 0,
    isAbnormalDrop,
    volatilityScore,
    isSpotVerified: true,
    isPostPumpDump,
    reboundProbability: existingCoin?.technical?.score,
    continuationRisk: existingCoin?.technical?.risk,
    pumpContinuationProb: existingCoin?.technical?.score,
    pumpReversalRisk: existingCoin?.technical?.risk,
    buyerRatio: existingCoin?.technical?.buyerRatio,
    suggestedSlPercent: existingCoin?.technical?.support && existingCoin?.technical?.atr ? ((existingCoin.technical.support - existingCoin.technical.atr) / lastPrice - 1) * 100 : undefined,
    suggestedSlPrice: existingCoin?.technical?.support && existingCoin?.technical?.atr ? Math.max(0, existingCoin.technical.support - existingCoin.technical.atr) : undefined,
    suggestedPumpSlPercent: existingCoin?.technical?.support && existingCoin?.technical?.atr ? ((existingCoin.technical.support - existingCoin.technical.atr) / lastPrice - 1) * 100 : undefined,
    suggestedPumpSlPrice: existingCoin?.technical?.support && existingCoin?.technical?.atr ? Math.max(0, existingCoin.technical.support - existingCoin.technical.atr) : undefined,
    // Historical Lows (3M, 6M, 12M) & Distances
    low3m: raw.low3m ?? existingCoin?.low3m,
    low3mDaysAgo: raw.low3mDaysAgo ?? existingCoin?.low3mDaysAgo,
    dist3mPercent:
      (raw.low3m ?? existingCoin?.low3m) && (raw.low3m ?? existingCoin?.low3m)! > 0 && lastPrice > 0
        ? Number((((lastPrice - (raw.low3m ?? existingCoin?.low3m)!) / (raw.low3m ?? existingCoin?.low3m)!) * 100).toFixed(2))
        : raw.dist3mPercent ?? existingCoin?.dist3mPercent,
    low6m: raw.low6m ?? existingCoin?.low6m,
    low6mDaysAgo: raw.low6mDaysAgo ?? existingCoin?.low6mDaysAgo,
    dist6mPercent:
      (raw.low6m ?? existingCoin?.low6m) && (raw.low6m ?? existingCoin?.low6m)! > 0 && lastPrice > 0
        ? Number((((lastPrice - (raw.low6m ?? existingCoin?.low6m)!) / (raw.low6m ?? existingCoin?.low6m)!) * 100).toFixed(2))
        : raw.dist6mPercent ?? existingCoin?.dist6mPercent,
    low12m: raw.low12m ?? existingCoin?.low12m,
    low12mDaysAgo: raw.low12mDaysAgo ?? existingCoin?.low12mDaysAgo,
    dist12mPercent:
      (raw.low12m ?? existingCoin?.low12m) && (raw.low12m ?? existingCoin?.low12m)! > 0 && lastPrice > 0
        ? Number((((lastPrice - (raw.low12m ?? existingCoin?.low12m)!) / (raw.low12m ?? existingCoin?.low12m)!) * 100).toFixed(2))
        : raw.dist12mPercent ?? existingCoin?.dist12mPercent,
    high12m: raw.high12m ?? existingCoin?.high12m,
    dropFrom12mHighPercent:
      (raw.high12m ?? existingCoin?.high12m) && (raw.high12m ?? existingCoin?.high12m)! > 0 && lastPrice > 0
        ? Number((((lastPrice - (raw.high12m ?? existingCoin?.high12m)!) / (raw.high12m ?? existingCoin?.high12m)!) * 100).toFixed(2))
        : raw.dropFrom12mHighPercent ?? existingCoin?.dropFrom12mHighPercent,
  };
}

export function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  if (price > 0 && price < 0.00000001) return price.toPrecision(4);
  if (price === 0) return '0.00';
  if (price >= 1000) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (price >= 1) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (price >= 0.001) return price.toFixed(5);
  if (price >= 0.00001) return price.toFixed(7);
  return price.toFixed(8);
}

export function formatVolume(volumeUSDT: number): string {
  if (volumeUSDT >= 1_000_000_000) {
    return `$${(volumeUSDT / 1_000_000_000).toFixed(2)}B`;
  }
  if (volumeUSDT >= 1_000_000) {
    return `$${(volumeUSDT / 1_000_000).toFixed(2)}M`;
  }
  if (volumeUSDT >= 1_000) {
    return `$${(volumeUSDT / 1_000).toFixed(1)}K`;
  }
  return `$${volumeUSDT.toFixed(0)}`;
}

export function getBinanceTradeUrl(baseAsset: string, quoteAsset: string): string {
  return `https://www.binance.com/es/trade/${baseAsset}_${quoteAsset}?type=spot`;
}

