import { marketClient } from './market';

export type MarketQuote = { symbol: string; lastPrice: string; closeTime: number; [key: string]: any };
type Listener = (items: MarketQuote[], live: boolean) => void;

// One socket and one REST fallback for every active consumer in this tab.
export class MarketFeed {
  private listeners = new Map<Listener, Set<string> | undefined>();
  private quotes = new Map<string, MarketQuote>();
  private rawSnapshot: unknown;
  private controller?: AbortController;
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setTimeout>;
  private lastMessage = 0;
  private accept(items: MarketQuote[]): MarketQuote[] {
    const accepted: MarketQuote[] = [], now = Date.now();
    for (const item of items) {
      if (!item?.symbol || !Number.isFinite(+item.lastPrice) || +item.lastPrice <= 0 || !Number.isFinite(+item.closeTime) || +item.closeTime > now+60000) continue;
      const old=this.quotes.get(item.symbol);
      if (old && old.closeTime > +item.closeTime) continue;
      const next={...old,...item,closeTime:+item.closeTime};
      if(old&&Object.keys(next).every(key=>Object.is(old[key],next[key])))continue;
      this.quotes.set(item.symbol,next);accepted.push(next);
    }
    return accepted;
  }
  async snapshot(signal?: AbortSignal): Promise<ReadonlyMap<string,MarketQuote>> {
    const raw=await marketClient.cached('/ticker/24hr',10000,signal);
    if (!Array.isArray(raw)) throw new Error('Respuesta de mercado inválida');
    if (raw!==this.rawSnapshot) { this.accept(raw);this.rawSnapshot=raw; }
    return this.quotes;
  }
  subscribe(listener: Listener, symbols?: Iterable<string>): () => void {
    const wanted=symbols?new Set(symbols):undefined;
    this.listeners.set(listener,wanted);
    if(this.quotes.size)listener(wanted?[...wanted].flatMap(symbol=>{const quote=this.quotes.get(symbol);return quote?[quote]:[];}):[...this.quotes.values()],false);
    if(!this.controller)this.start();
    return()=>{this.listeners.delete(listener);if(!this.listeners.size)this.stop();};
  }
  private start() {
    const controller=new AbortController();this.controller=controller;
    const emit=(items:MarketQuote[],live:boolean)=>{
      const changed=new Map(items.map(item=>[item.symbol,item]));
      for(const [listener,wanted] of this.listeners)listener(wanted?[...wanted].flatMap(symbol=>{const quote=changed.get(symbol);return quote?[quote]:[];}):items,live);
    };
    const connect=()=>{
      if(controller.signal.aborted || typeof WebSocket==='undefined')return;
      const socket=new WebSocket('wss://data-stream.binance.vision:443/ws/!ticker@arr');this.socket=socket;
      socket.onmessage=event=>{
        if(controller.signal.aborted)return;
        try {
          const raw=JSON.parse(event.data);if(!Array.isArray(raw))return;
          const items=raw.filter(t=>[t.c,t.h,t.l,t.P,t.q,t.v].every(v=>v!=null&&Number.isFinite(+v))&&+t.l>0&&+t.h>=+t.c&&+t.l<=+t.c).map(t=>({symbol:t.s,lastPrice:t.c,openPrice:t.o,highPrice:t.h,lowPrice:t.l,priceChangePercent:t.P,priceChange:t.p,quoteVolume:t.q,volume:t.v,count:t.n,closeTime:+t.E}));
          const accepted=this.accept(items);if(accepted.length){this.lastMessage=Date.now();emit(accepted,true);}
        }catch{ /* REST remains available. */ }
      };
      socket.onerror=()=>socket.close();
      socket.onclose=()=>{if(!controller.signal.aborted)this.retry=setTimeout(connect,5000);};
    };
    const poll=async()=>{
      try {
        // Periodic snapshots also cover quiet symbols omitted by the stream.
        const quotes=await this.snapshot(controller.signal);
        if(!controller.signal.aborted)emit([...quotes.values()],false);
      }catch{ /* Preserve timestamps; retry after the normal interval. */ }
      finally{if(!controller.signal.aborted){
        if(this.lastMessage&&Date.now()-this.lastMessage>30000)this.socket?.close();
        this.timer=setTimeout(poll,Date.now()-this.lastMessage<15000?20000:10000);
      }}
    };
    connect();void poll();
  }
  private stop() {
    this.controller?.abort();this.controller=undefined;
    clearTimeout(this.retry);clearTimeout(this.timer);this.socket?.close();this.socket=undefined;this.lastMessage=0;
  }
}
export const marketFeed=new MarketFeed();
