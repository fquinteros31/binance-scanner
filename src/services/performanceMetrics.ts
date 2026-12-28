export class PerformanceMetrics {
  requests = 0;
  bytes = 0;
  failures = 0;
  cacheHits = 0;
  sharedRequests = 0;
  candleHits = 0;
  restoredCandles = 0;
  storedCandles = 0;
  storageErrors = 0;
  calculations = 0;
  reusedCalculations = 0;
  active = 0;
  queued = 0;
  private elapsed = 0;
  private recent: number[] = [];
  constructor(private clock = () => Date.now()) {}
  request() { this.requests++;this.recent.push(this.clock());this.trim(); }
  response(bytes: number, elapsed: number) { this.bytes += bytes;this.elapsed += elapsed; }
  private trim() { const cutoff=this.clock()-60000;while(this.recent.length&&this.recent[0]<cutoff)this.recent.shift(); }
  snapshot() {
    this.trim();
    return { requests:this.requests, requestsPerMinute:this.recent.length, bytes:this.bytes, failures:this.failures,
      cacheHits:this.cacheHits, sharedRequests:this.sharedRequests, candleHits:this.candleHits,
      restoredCandles:this.restoredCandles, storedCandles:this.storedCandles, storageErrors:this.storageErrors,
      calculations:this.calculations, reusedCalculations:this.reusedCalculations, active:this.active, queued:this.queued,
      averageRequestMs:this.requests?this.elapsed/this.requests:0 };
  }
}
