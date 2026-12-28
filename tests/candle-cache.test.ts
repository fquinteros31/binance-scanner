import test from 'node:test';
import assert from 'node:assert/strict';
import { CandleCache } from '../src/services/candleCache';

const hour=3600000,signal=()=>new AbortController().signal;
function row(at:number,price=100){return [at,price,price+1,price-1,price,1,at+hour-1,100,1,1,50,0];}
function fixture(){
  let now=100*hour,price=100;
  const calls:URL[]=[];
  const cache=new CandleCache(async path=>{
    const url=new URL(path,'https://example.test');calls.push(url);
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    return Array.from({length:Math.min(1000,Math.floor((end-start)/hour)+1)},(_,i)=>row(start+i*hour,price));
  },()=>now);
  return {cache,calls,setNow:(value:number)=>{now=value;},setPrice:(value:number)=>{price=value;}};
}
test('moving minimum windows reuse all closed candles and download only the new hour',async()=>{
  const f=fixture();
  const first=await f.cache.range('AAAUSDT','1h',40*hour,100*hour-1,signal());
  f.setNow(101*hour);
  const next=await f.cache.range('AAAUSDT','1h',41*hour,101*hour-1,signal());
  assert.equal(first.length,60);assert.equal(next.length,60);assert.equal(f.calls.length,2);
  assert.equal(Number(f.calls[1].searchParams.get('startTime')),100*hour);
  assert.equal(Number(f.calls[1].searchParams.get('endTime')),100*hour);
  assert.equal(next[0],first[1]);
});
test('overlapping simultaneous consumers request only uncovered candles',async()=>{
  const f=fixture();
  const [a,b]=await Promise.all([f.cache.range('AAAUSDT','1h',40*hour,80*hour-1,signal()),f.cache.range('AAAUSDT','1h',50*hour,90*hour-1,signal())]);
  assert.equal(a.length,40);assert.equal(b.length,40);assert.equal(f.calls.length,2);
  assert.equal(Number(f.calls[1].searchParams.get('startTime')),80*hour);
});
test('a candle first seen open is refreshed after closing even within the TTL',async()=>{
  const f=fixture();f.setNow(100*hour+1000);
  const first=await f.cache.range('AAAUSDT','1h',100*hour,100*hour+1000,signal(),undefined,2*hour);
  f.setNow(101*hour);f.setPrice(110);
  const final=await f.cache.range('AAAUSDT','1h',100*hour,101*hour-1,signal(),undefined,2*hour);
  assert.equal(first[0].close,100);assert.equal(final[0].close,110);assert.equal(f.calls.length,2);
  f.setNow(102*hour);await f.cache.range('AAAUSDT','1h',100*hour,101*hour-1,signal(),undefined,0);
  assert.equal(f.calls.length,2);
});
test('missing candles are retried and never invented',async()=>{
  let requests=0;
  const cache=new CandleCache(async()=>{requests++;return requests===1?[row(hour),row(3*hour)]:[row(2*hour)];},()=>10*hour);
  const first=await cache.range('AAAUSDT','1h',hour,4*hour-1,signal());
  const repaired=await cache.range('AAAUSDT','1h',hour,4*hour-1,signal());
  assert.equal(first.length,2);assert.equal(repaired.length,3);assert.equal(requests,2);
});
