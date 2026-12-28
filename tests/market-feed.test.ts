import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketFeed } from '../src/services/marketFeed';
import { marketClient } from '../src/services/market';

test('one feed shares a socket, filters subscriptions and preserves newer streaming prices over REST',async()=>{
  const originalSocket=globalThis.WebSocket,originalCached=marketClient.cached;
  const sockets:FakeSocket[]=[],now=Date.now();
  class FakeSocket {
    onmessage?: (event:{data:string})=>void;onerror?:()=>void;onclose?:()=>void;closed=false;
    constructor(){sockets.push(this);}
    close(){this.closed=true;this.onclose?.();}
    send(items:unknown){this.onmessage?.({data:JSON.stringify(items)});}
  }
  globalThis.WebSocket=FakeSocket as unknown as typeof WebSocket;
  let raw=[{symbol:'AAAUSDT',lastPrice:'100',closeTime:now},{symbol:'BBBUSDT',lastPrice:'200',closeTime:now}];
  marketClient.cached=async()=>raw;
  const feed=new MarketFeed(),seen:string[]=[],other:string[]=[];
  let off=()=>{},offOther=()=>{};
  try{
    off=feed.subscribe(items=>seen.push(...items.map(item=>`${item.symbol}:${item.lastPrice}`)),['AAAUSDT']);
    offOther=feed.subscribe(items=>other.push(...items.map(item=>item.symbol)));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(sockets.length,1);assert.deepEqual(seen,['AAAUSDT:100']);assert.deepEqual(other,['AAAUSDT','BBBUSDT']);
    sockets[0].send([{s:'AAAUSDT',c:'105',h:'110',l:'90',P:'5',q:'1000',v:'10',E:now+1000}]);
    assert.equal(seen.at(-1),'AAAUSDT:105');
    raw=[{symbol:'AAAUSDT',lastPrice:'99',closeTime:now}];
    assert.equal((await feed.snapshot()).get('AAAUSDT')?.lastPrice,'105');
    sockets[0].send([{s:'AAAUSDT',c:'999',h:'1000',l:'90',P:'5',q:'1000',v:'10',E:now+120000}]);
    assert.equal((await feed.snapshot()).get('AAAUSDT')?.lastPrice,'105');
    off();assert.equal(sockets[0].closed,false);offOther();assert.equal(sockets[0].closed,true);
  }finally{off();offOther();globalThis.WebSocket=originalSocket;marketClient.cached=originalCached;}
});
