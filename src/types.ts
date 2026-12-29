export interface BinanceTicker {
  symbol: string;
  priceChange: string;
  priceChangePercent: string;
  weightedAvgPrice: string;
  prevClosePrice: string;
  lastPrice: string;
  lastQty: string;
  bidPrice: string;
  bidQty: string;
  askPrice: string;
  askQty: string;
  openPrice: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
  quoteVolume: string;
  openTime: number;
  closeTime: number;
  firstId: number;
  lastId: number;
  count: number;
  isSpot?: boolean;
  isUS?: boolean;
  isLessThan6Months?: boolean;
  coinAgeDays?: number;
  priceChange5m?: number;
  priceChange15m?: number;
  priceChange30m?: number;
  priceChange1h?: number;
  priceChange2h?: number;
  priceChange4h?: number;
  priceChange8h?: number;
  priceChange12h?: number;
  priceChange24h?: number;
  priceChange4d?: number;
  priceChange7d?: number;
  priceChange14d?: number;
  basePrice5m?: number;
  basePrice15m?: number;
  basePrice30m?: number;
  basePrice1h?: number;
  basePrice2h?: number;
  basePrice4h?: number;
  basePrice8h?: number;
  basePrice12h?: number;
  basePrice4d?: number;
  basePrice7d?: number;
  basePrice14d?: number;
  low14d?: number;
  dist14dPercent?: number;
  low1m?: number;
  dist1mPercent?: number;
  low2m?: number;
  dist2mPercent?: number;
  low3m?: number;
  low3mDaysAgo?: number;
  dist3mPercent?: number;
  low6m?: number;
  low6mDaysAgo?: number;
  dist6mPercent?: number;
  low12m?: number;
  low12mDaysAgo?: number;
  dist12mPercent?: number;
  high12m?: number;
  dropFrom12mHighPercent?: number;
}

export interface ProcessedCoin {
  riseBases?: import('./utils/riseBases').RiseBaseReading[];
  rapidDropHistory?: import('./utils/rapidDrop').RapidDropSample[];
  earlySetup?: import('./utils/earlySetup').EarlySetup;
  recovery?: import('./utils/sustainedRecovery').RecoveryReading;
  lastUnusualDrop?: import('./utils/lastUnusualDrop').LastDrop;
  customRange?: import('./utils/customRangeTypes').RangeReading;
  bookSpread?: number;
  bookUpdatedAt?: number;
  priceRanges?: import('./utils/priceRange').PriceRanges;
  windowLows?: import('./utils/rollingLows').WindowLows;
  recentLow?: import('./utils/recentLow').RecentLow;
  momentum?: import('./utils/momentum').Momentum;
  unusual?: import('./utils/unusual').UnusualReading;
  isUnusualWatch?: boolean;
  isPinned?: boolean;
  isOutsideFilter?: boolean;
  pace?: import('./utils/pace').Pace;
  observedPace?: import('./utils/pace').Pace;
  technical?: import('./utils/analysis').Signal;
  history?: import('./utils/analysis').LowHistory;
  analysisUpdatedAt?: number;
  priceUpdatedAt?: number;
  analysisModule?: ScannerModule;
  displayMemory?: import('./utils/displayMemory').DisplayMemory;
  arrivalNumber?: number;
  opportunityReasons?: string[];
  analysisError?: string;
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  lastPrice: number;
  priceChangePercent: number; // 24h change %
  priceChange5m: number;
  priceChange15m: number; // 15m change %
  priceChange30m: number; // 30m change %
  priceChange1h: number; // 1h change %
  priceChange2h: number; // 2h change %
  priceChange4h: number; // 4h change %
  priceChange8h: number; // 8h change %
  priceChange12h: number; // 12h change %
  priceChange24h: number; // 24h change %
  priceChange4d: number;
  priceChange7d: number; // 7d change % (slow dip/pump)
  priceChange14d: number; // 14d change %
  basePrice5m?: number;
  basePrice15m?: number;
  basePrice30m?: number;
  basePrice1h?: number;
  basePrice2h?: number;
  basePrice4h?: number;
  basePrice8h?: number;
  basePrice12h?: number;
  basePrice4d?: number;
  basePrice7d?: number;
  basePrice14d?: number;
  highPrice24h: number;
  lowPrice24h: number;
  dropFromHighPercent: number; // ((last - high) / high) * 100 (negative value)
  reboundFromLowPercent: number; // ((last - low) / low) * 100 (positive value: rebound from lowest price)
  quoteVolume24h: number; // in USDT
  baseVolume24h: number;
  count: number;
  isAbnormalDrop: boolean;
  volatilityScore: number;
  rsi14?: number;
  sparkline?: number[];
  firstDetectedAt?: number;
  lastAlertAt?: number;
  priceAtAlert?: number;
  isNewAlert?: boolean;
  isSpotVerified?: boolean;
  isUS?: boolean;
  isLessThan6Months?: boolean;
  coinAgeDays?: number;
  // Sticky 2-minute table retention fields
  isRetainedInTable?: boolean;
  tableEnteredAt?: number;
  tableRetainedUntil?: number;
  secondsRemainingInRetention?: number;
  isReboundedAboveThreshold?: boolean;
  surpassedThreshold?: number; // e.g. 3, 5, 8, 10, 15, 20
  triggeredMetrics?: DropMetric[]; // Timeframes that met the threshold
  deepestDrop?: number; // Deepest drop % among active timeframes
  strongestPump?: number; // Strongest pump % among active timeframes
  // Dynamic metrics calculated strictly for table coins
  reboundProbability?: number; // 0 to 100 (legacy field: heuristic score, not probability)
  continuationRisk?: number; // 0 to 100 (legacy field: independent weakness score)
  pumpContinuationProb?: number; // 0 to 100 (legacy field: heuristic continuation score)
  pumpReversalRisk?: number; // 0 to 100 (legacy field: independent weakness score)
  isPostPumpDump?: boolean; // true if falling after an aggressive 24h/7d pump
  buyerRatio?: number; // 0 to 100 (% taker aggressive buy volume in recent market trades)
  suggestedSlPercent?: number; // e.g. -3.2 (stop loss in %)
  suggestedSlPrice?: number; // exact target price for Stop Loss
  slBufferPercent?: number; // buffer applied below low
  suggestedPumpSlPercent?: number; // stop loss for long pump position
  suggestedPumpSlPrice?: number;
  // Historical lows and distances (14d, 1M, 2M, 3M, 6M, 12M)
  low14d?: number;
  dist14dPercent?: number;
  low1m?: number;
  dist1mPercent?: number;
  low2m?: number;
  dist2mPercent?: number;
  low3m?: number;
  low3mDaysAgo?: number;
  dist3mPercent?: number; // % above 3-month low (e.g. +3.5%)
  low6m?: number;
  low6mDaysAgo?: number;
  dist6mPercent?: number; // % above 6-month low
  low12m?: number;
  low12mDaysAgo?: number;
  dist12mPercent?: number; // % above 12-month low
  high12m?: number;
  dropFrom12mHighPercent?: number;
  // Reversal from bottoms evaluation
  bottomReversalProb?: number; // 0 to 100 (legacy field: heuristic reversal score)
  bottomReversalRisk?: number; // 0 to 100 (legacy field: independent weakness score)
  suggestedBottomSlPercent?: number; // Suggested SL placed just below the floor
  suggestedBottomSlPrice?: number;
  nearestBottomDistance?: number; // Lowest distance % among selected timeframes
}

export type DropMetric =
  | '5mChange'
  | '15mChange'
  | '30mChange'
  | '1hChange'
  | '2hChange'
  | '4hChange'
  | '8hChange'
  | '12hChange'
  | '24hChange'
  | '4dChange'
  | '7dChange'
  | '14dChange'
  | 'dropFromHigh'
  | 'reboundFromLow'
  | 'abnormalVolatility';

export interface FilterConfig {
  market: 'Global' | 'US';
  thresholdPercent: number; // Neutral threshold magnitude e.g. 3, 5, 8, 10, 15, 20, 25, 30
  minDropPercent: number; // Negative for table 1 e.g. -3, -5
  minPumpPercent: number; // Positive for table 2 e.g. +3, +5
  dropMetric: DropMetric; // primary or first active metric
  selectedMetrics: DropMetric[]; // array of multi-selected drop metrics e.g. ['30mChange', '1hChange', '8hChange']
  selectedPumpMetrics?: DropMetric[]; // array of multi-selected pump metrics for subidas table
  minVolumeUSDT: number; // e.g. 500000
  quoteAsset: string; // Strictly 'USDT'
  searchQuery: string;
  onlyOversold: boolean;
  onlyRebounding: boolean;
  sortBy:
    | 'unusual'
    | 'pace'
    | 'paceNet'
    | 'decision'
    | 'entryDistance'
    | 'score'
    | 'tableEnteredAt'
    | 'symbol'
    | 'lastPrice'
    | 'priceChangePercent'
    | 'priceChange5m'
    | 'priceChange15m'
    | 'priceChange30m'
    | 'priceChange1h'
    | 'priceChange2h'
    | 'priceChange4h'
    | 'priceChange8h'
    | 'priceChange12h'
    | 'priceChange4d'
    | 'priceChange7d'
    | 'priceChange14d'
    | 'dropFromHighPercent'
    | 'reboundFromLowPercent'
    | 'reboundProbability'
    | 'pumpContinuationProb'
    | 'suggestedSlPercent'
    | 'quoteVolume24h'
    | 'firstDetectedAt';
  sortOrder: 'asc' | 'desc';
}

export type AlertDeliveryStatus = 'delivered' | 'muted' | 'no-permission' | 'log-only';
export type AlertSource = 'scanner' | 'rapid-drop' | 'rapid-rise' | 'low-break' | 'bstocks' | 'watch' | 'open-markets';
export interface AlertReason { code: string; label: string; detail?: string; }
export interface AlertDeliveryChannels { record: boolean; visual: boolean; audio: boolean; notification: boolean; vibration: boolean; }
export interface AlertDeliveryDetails { channels: AlertDeliveryChannels; suppressedBy: string[]; status: AlertDeliveryStatus; }

export interface AlertTrigger {
  id: string;
  source: AlertSource;
  sourceLabel?: string;
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  observedAt: number;
  quoteAt?: number;
  episode?: string;
  reasons: AlertReason[];
  priceAtTrigger: number;
  currentPrice?: number;
  delivery: AlertDeliveryDetails;
  kind?: 'filter' | 'confirmation' | 'movement' | 'unusual' | 'rapid-drop' | 'rapid-rise' | 'low-break' | 'open-markets' | 'risk' | string;
  unusualWindows?: import('./utils/unusual').UnusualWindow[];
  movementRange?: number;
  movementNet?: number;
  entryReference?: number;
  module?: ScannerModule | 'bstocks' | 'watch' | 'markets';
  timestamp: number;
  dropPercent: number;
  dropMetric: DropMetric;
  triggeredMetrics?: DropMetric[];
  highPrice24h: number;
  lowPrice24h: number;
  volumeUSDT: number;
  reboundPercent: number;
  isNew: boolean;
  surpassedThreshold?: number; // e.g. -5, -10, -15, -20
  isEscalatedTier?: boolean; // true if it reached a deeper tier than previous alert
}

export type SoundTone = 'siren' | 'radar' | 'sonar' | 'chime' | 'pulse' | 'confirmation';

export interface SoundConfig {
  enabled: boolean;
  dipAlarmEnabled: boolean;
  pumpAlarmEnabled: boolean;
  bottomAlarmEnabled: boolean;
  opportunityAlarmEnabled?: boolean;
  paceAlarmEnabled?: boolean;
  volume: number; // 0.0 to 1.0
  tone: SoundTone;
  pumpTone?: SoundTone;
  bottomTone?: SoundTone;
  repeatIntervalSec: number; // 0 for once, or seconds between repeating
  muteAll: boolean;
}

export interface NotificationConfig {
  browserPushEnabled: boolean;
  vibrateMobile: boolean;
  notifyOnNewDip: boolean;
  notifyOnRebound: boolean;
  minDropForPush: number; // e.g. -30
}

export type ScannerModule = 'dips' | 'pumps' | 'bottoms' | 'opportunities' | 'pace';

export const bottomTimeframes = ['14d','1m','2m','3m','6m','12m'] as const;
export type BottomTimeframe = typeof bottomTimeframes[number];

export type BottomSortField =
  | 'tableEnteredAt'
  | 'symbol'
  | 'lastPrice'
  | 'nearestBottomDistance'
  | 'dist14dPercent'
  | 'dist1mPercent'
  | 'dist2mPercent'
  | 'dist3mPercent'
  | 'dist6mPercent'
  | 'dist12mPercent'
  | 'bottomReversalProb'
  | 'reboundFromLowPercent'
  | 'suggestedBottomSlPercent'
  | 'quoteVolume24h';

export interface KlineData {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
