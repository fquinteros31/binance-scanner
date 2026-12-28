import test from 'node:test';
import assert from 'node:assert/strict';
import { CandleCache, MAX_EMPTY_PAGES_PER_CYCLE } from '../src/services/candleCache';
import { parseCandles } from '../src/utils/analysis';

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

test('B05: una página inicial vacía avanza y solicita la cola de 1.002 aperturas aunque no esté en caché',async()=>{
  const calls:URL[]=[],now=2000*hour;
  const cache=new CandleCache(async path=>{
    const url=new URL(path,'https://example.test');calls.push(url);
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    if(start===0)return [];
    return Array.from({length:Math.min(1000,Math.floor((end-start)/hour)+1)},(_,i)=>row(start+i*hour));
  },()=>now);
  const result=await cache.rangeWithCoverage('AAAUSDT','1h',0,1002*hour-1,signal());
  assert.equal(calls.length,2);
  assert.equal(Number(calls[0].searchParams.get('startTime')),0);
  assert.equal(Number(calls[0].searchParams.get('endTime')),999*hour);
  assert.equal(Number(calls[1].searchParams.get('startTime')),1000*hour);
  assert.equal(Number(calls[1].searchParams.get('endTime')),1001*hour);
  assert.deepEqual(result.candles.map(c=>c.time),[1000*hour,1001*hour]);
  assert.equal(result.coverage.expected,1002);
  assert.equal(result.coverage.actual,2);
  assert.equal(result.coverage.complete,false);
  assert.equal(result.coverage.pending,false);
  assert.deepEqual(result.coverage.gaps,[{start:0,end:999*hour}]);
});

test('B05: una cola ya conocida se conserva aunque la primera página venga vacía y no se pide de nuevo',async()=>{
  const calls:URL[]=[],now=2000*hour;
  let cache!:CandleCache;
  cache=new CandleCache(async path=>{calls.push(new URL(path,'https://example.test'));return [];},()=>now);
  cache.seed('AAAUSDT','1h',parseCandles([row(1000*hour),row(1001*hour)],hour));
  const result=await cache.rangeWithCoverage('AAAUSDT','1h',0,1002*hour-1,signal());
  assert.equal(calls.length,1);
  assert.equal(Number(calls[0].searchParams.get('startTime')),0);
  assert.deepEqual(result.candles.map(c=>c.time),[1000*hour,1001*hour]);
  assert.equal(result.coverage.complete,false);
  assert.deepEqual(result.coverage.gaps,[{start:0,end:999*hour}]);
});

test('B05: un hueco central impide cobertura completa y se reintenta en la próxima consulta acotada',async()=>{
  const calls:URL[]=[],now=100*hour,size=hour;
  let missing=true;
  const full=Array.from({length:10},(_,i)=>row(i*size));
  const cache=new CandleCache(async path=>{
    const url=new URL(path,'https://example.test');calls.push(url);
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    return full.filter(b=>b[0]>=start&&b[0]<=end&&!(missing&&b[0]===4*size));
  },()=>now);
  const first=await cache.rangeWithCoverage('AAAUSDT','1h',0,10*size-1,signal());
  assert.equal(first.candles.length,9);
  assert.equal(first.coverage.expected,10);
  assert.equal(first.coverage.actual,9);
  assert.equal(first.coverage.complete,false);
  assert.deepEqual(first.coverage.gaps,[{start:4*size,end:4*size}]);
  assert.equal(calls.length,1);
  missing=false;
  const second=await cache.rangeWithCoverage('AAAUSDT','1h',0,10*size-1,signal());
  assert.equal(calls.length,2);
  assert.equal(Number(calls[1].searchParams.get('startTime')),4*size);
  assert.equal(Number(calls[1].searchParams.get('endTime')),4*size);
  assert.equal(second.candles.length,10);
  assert.equal(second.coverage.expected,10);
  assert.equal(second.coverage.actual,10);
  assert.equal(second.coverage.complete,true);
  assert.deepEqual(second.coverage.gaps,[]);
  assert.equal(second.coverage.pending,false);
});

test('B05: un tramo enorme sin datos limita las páginas por ciclo y devuelve cursor pendiente',async()=>{
  const size=hour,count=20_000,now=30_000*size,calls:URL[]=[];
  const cache=new CandleCache(async path=>{calls.push(new URL(path,'https://example.test'));return [];},()=>now);
  const first=await cache.rangeWithCoverage('AAAUSDT','1h',0,(count-1)*size,signal());
  assert.equal(calls.length,MAX_EMPTY_PAGES_PER_CYCLE);
  assert.equal(first.candles.length,0);
  assert.equal(first.coverage.expected,count);
  assert.equal(first.coverage.actual,0);
  assert.equal(first.coverage.complete,false);
  assert.equal(first.coverage.pending,true);
  assert.equal(first.coverage.cursor,4000*size);
  assert.deepEqual(first.coverage.gaps,[{start:0,end:(count-1)*size}]);
  assert.deepEqual(calls.map(url=>Number(url.searchParams.get('startTime'))),[0,1000*size,2000*size,3000*size]);
  assert.equal(Number(calls.at(-1)!.searchParams.get('endTime')),3999*size);

  const second=await cache.rangeWithCoverage('AAAUSDT','1h',first.coverage.cursor!,(count-1)*size,signal());
  assert.equal(calls.length,MAX_EMPTY_PAGES_PER_CYCLE*2);
  assert.deepEqual(calls.slice(MAX_EMPTY_PAGES_PER_CYCLE).map(url=>Number(url.searchParams.get('startTime'))),[4000*size,5000*size,6000*size,7000*size]);
  assert.equal(second.coverage.pending,true);
  assert.equal(second.coverage.cursor,8000*size);
  assert.equal(second.coverage.complete,false);
  assert.equal(second.coverage.actual,0);
});

test('B05: la cancelación se comprueba tras la carga y no deja la cola bloqueada',async()=>{
  const size=hour,now=100*size;let calls=0;
  let resolveLoad!:(value:unknown)=>void;
  const cache=new CandleCache((_path,_ttl,_signal)=>{
    calls++;
    if(calls===1)return new Promise(resolve=>{resolveLoad=resolve;});
    return Promise.resolve([row(0)]);
  },()=>now);
  const controller=new AbortController();
  const pending=cache.rangeWithCoverage('AAAUSDT','1h',0,size-1,controller.signal);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1);
  controller.abort();
  await assert.rejects(pending,error=>error instanceof DOMException&&error.name==='AbortError');
  // El cargador ignora la señal y resuelve después: al volver se comprueba el aborto y se libera la cola.
  resolveLoad([]);
  await new Promise(resolve=>setImmediate(resolve));
  const after=await cache.rangeWithCoverage('AAAUSDT','1h',0,size-1,signal());
  assert.equal(calls,2);
  assert.equal(after.candles.length,1);
  assert.equal(after.candles[0].time,0);
  assert.equal(after.coverage.complete,true);
});
