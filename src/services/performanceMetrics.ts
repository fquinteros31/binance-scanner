export type DurationSummary = { count: number; lastMs: number; averageMs: number; p50Ms: number; p95Ms: number };
const MAX_DURATIONS = 200;
export function requestFamily(path?: string): string {
  if (!path) return 'other';
  if (path.startsWith('/exchangeInfo')) return 'exchangeInfo';
  if (path.startsWith('/ticker/24hr')) return 'tickers';
  if (path.startsWith('/ticker/bookTicker')) return 'bookTicker';
  if (path.startsWith('/klines')) return 'klines';
  return 'other';
}
function summarize(values: number[]): DurationSummary {
  if (!values.length) return { count: 0, lastMs: 0, averageMs: 0, p50Ms: 0, p95Ms: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (percentile: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(percentile * sorted.length) - 1))];
  return {
    count: values.length,
    lastMs: values[values.length - 1],
    averageMs: values.reduce((sum, value) => sum + value, 0) / values.length,
    p50Ms: at(0.5),
    p95Ms: at(0.95),
  };
}
function pushCapped(target: number[], value: number) {
  target.push(Math.max(0, Number.isFinite(value) ? value : 0));
  if (target.length > MAX_DURATIONS) target.splice(0, target.length - MAX_DURATIONS);
}

export class PerformanceMetrics {
  requests = 0;
  bytes = 0;
  failures = 0;
  aborted = 0;
  cacheHits = 0;
  sharedRequests = 0;
  candleHits = 0;
  diskHits = 0;
  restoredCandles = 0;
  storedCandles = 0;
  storageErrors = 0;
  calculations = 0;
  reusedCalculations = 0;
  active = 0;
  queued = 0;
  series = 0;
  private elapsed = 0;
  private recent: number[] = [];
  private familyCounts: Record<string, number> = {};
  private familyDurations: Record<string, number[]> = {};
  private errorsByType: Record<string, number> = {};
  private queueWaitTotal = 0;
  private queueWaitCount = 0;
  private queueWaits: number[] = [];
  private cycles: Record<string, number[]> = {};
  constructor(private clock = () => Date.now(), private monotonic = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {}
  now() { return this.monotonic(); }
  since(mark: number) { return Math.max(0, this.monotonic() - mark); }
  request(path?: string) {
    const family = requestFamily(path);
    this.requests++;
    this.familyCounts[family] = (this.familyCounts[family] ?? 0) + 1;
    this.recent.push(this.clock());
    this.trim();
    return family;
  }
  response(bytes: number, elapsed: number, family = 'other') {
    this.bytes += bytes;
    this.elapsed += elapsed;
    const target = this.familyDurations[family] ?? (this.familyDurations[family] = []);
    pushCapped(target, elapsed);
  }
  failure(kind = 'other') {
    this.failures++;
    this.errorsByType[kind] = (this.errorsByType[kind] ?? 0) + 1;
  }
  abort() { this.aborted++; }
  queueWait(ms: number) {
    const value = Math.max(0, Number.isFinite(ms) ? ms : 0);
    this.queueWaitTotal += value;
    this.queueWaitCount++;
    pushCapped(this.queueWaits, value);
  }
  recordCycle(family: string, ms: number) {
    const target = this.cycles[family] ?? (this.cycles[family] = []);
    pushCapped(target, ms);
  }
  private trim() { const cutoff = this.clock() - 60000; while (this.recent.length && this.recent[0] < cutoff) this.recent.shift(); }
  snapshot() {
    this.trim();
    const requestDurations: Record<string, DurationSummary> = {};
    for (const [family, values] of Object.entries(this.familyDurations)) requestDurations[family] = summarize(values);
    const cycles: Record<string, DurationSummary> = {};
    for (const [family, values] of Object.entries(this.cycles)) cycles[family] = summarize(values);
    const queue = summarize(this.queueWaits);
    return {
      requests: this.requests, requestsPerMinute: this.recent.length, bytes: this.bytes, failures: this.failures, aborted: this.aborted,
      cacheHits: this.cacheHits, sharedRequests: this.sharedRequests, candleHits: this.candleHits, memoryHits: this.candleHits,
      diskHits: this.diskHits, restoredCandles: this.restoredCandles, storedCandles: this.storedCandles, storageErrors: this.storageErrors,
      calculations: this.calculations, reusedCalculations: this.reusedCalculations, active: this.active, queued: this.queued,
      averageRequestMs: this.requests ? this.elapsed / this.requests : 0,
      byFamily: { ...this.familyCounts }, requestDurations, errorsByType: { ...this.errorsByType },
      averageQueueWaitMs: this.queueWaitCount ? this.queueWaitTotal / this.queueWaitCount : 0,
      queueWaitP95Ms: queue.p95Ms, queueWaitMaxMs: Math.max(0, ...this.queueWaits),
      cycles, series: this.series,
    };
  }
}
