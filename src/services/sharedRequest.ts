type Flight<T> = { controller: AbortController; promise: Promise<T>; users: number; settled: boolean };

// A consumer can leave without cancelling work still needed by another consumer.
export class SharedRequests<T> {
  constructor(private onShare?:()=>void) {}
  private flights = new Map<string, Flight<T>>();
  run(key: string, work: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    let flight = this.flights.get(key);
    if (!flight || flight.controller.signal.aborted) {
      const controller = new AbortController();
      flight = { controller, users: 0, settled: false, promise: undefined! };
      const owned = flight;
      this.flights.set(key, owned);
      try { owned.promise = work(controller.signal); } catch (error) { owned.promise = Promise.reject(error); }
      owned.promise = owned.promise.finally(() => {
        owned.settled = true;
        if (this.flights.get(key) === owned) this.flights.delete(key);
      });
    }
    const owned = flight;
    if(owned.users)this.onShare?.();
    owned.users++;
    return new Promise<T>((resolve, reject) => {
      let done = false;
      const finish = (callback: () => void) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', abort);
        owned.users--;
        if (!owned.users && !owned.settled) owned.controller.abort();
        callback();
      };
      const abort = () => finish(() => reject(signal!.reason));
      signal?.addEventListener('abort', abort, { once: true });
      owned.promise.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
      if (signal?.aborted) abort();
    });
  }
}
