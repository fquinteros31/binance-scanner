import test from 'node:test';
import assert from 'node:assert/strict';
import { RequestScheduler } from '../src/services/requestScheduler';
import { PerformanceMetrics, requestFamily } from '../src/services/performanceMetrics';
import { InputMemo } from '../src/utils/inputMemo';
import { MarketService } from '../src/services/market';

test('reports reserve a slot for live data; live requests overtake queued reports',async()=>{
  const metrics=new PerformanceMetrics(),scheduler=new RequestScheduler(metrics),order:string[]=[],releases:Array<()=>void>=[];
  for(let i=0;i<3;i++)releases.push(await scheduler.acquire(`report${i}`,'report'));
  const background=scheduler.acquire('queued','report').then(release=>{order.push('report');return release;});
  const live=await scheduler.acquire('prices','live');order.push('prices');
  assert.equal(metrics.active,4);assert.equal(metrics.queued,1);assert.deepEqual(order,['prices']);
  live();releases.shift()!();const finish=await background;
  assert.deepEqual(order,['prices','report']);finish();releases.forEach(release=>release());
  assert.equal(metrics.active,0);assert.equal(metrics.queued,0);
});
test('cancelled queue entries are removed immediately, and shared queued work can be promoted',async()=>{
  const metrics=new PerformanceMetrics(),scheduler=new RequestScheduler(metrics),release=[] as Array<()=>void>;
  for(let i=0;i<3;i++)release.push(await scheduler.acquire(String(i),'report'));
  const controller=new AbortController(),cancelled=scheduler.acquire('cancel','report',controller.signal);
  controller.abort();await assert.rejects(cancelled,{name:'AbortError'});assert.equal(metrics.queued,0);
  const promoted=scheduler.acquire('shared','report');assert.equal(metrics.queued,1);
  scheduler.promote('shared','live');const finish=await promoted;assert.equal(metrics.active,4);
  finish();release.forEach(done=>done());
});
test('B04: la reserva de plaza para datos en vivo se conserva al cancelar trabajos de reportes',async()=>{
  const metrics=new PerformanceMetrics(),scheduler=new RequestScheduler(metrics),releases:Array<()=>void>=[];
  for(let i=0;i<3;i++)releases.push(await scheduler.acquire(`report${i}`,'report'));
  assert.equal(metrics.active,3);assert.equal(metrics.queued,0);
  const cancelledController=new AbortController();
  const cancelled=scheduler.acquire('report-cancelado','report',cancelledController.signal);
  const queuedReport=scheduler.acquire('report-siguiente','report');
  const live=await scheduler.acquire('live','live');
  assert.equal(metrics.active,4);assert.equal(metrics.queued,2);
  cancelledController.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  assert.equal(metrics.active,4);assert.equal(metrics.queued,1,'el reporte encolado sigue esperando');
  live();
  assert.equal(metrics.active,3);assert.equal(metrics.queued,1,'la cuarta plaza queda reservada para datos en vivo');
  const nextLive=await scheduler.acquire('live-2','live');
  assert.equal(metrics.active,4);assert.equal(metrics.queued,1);
  nextLive();releases.shift()!();
  const finishReport=await queuedReport;
  assert.equal(metrics.active,3);assert.equal(metrics.queued,0);
  finishReport();releases.forEach(release=>release());
  assert.equal(metrics.active,0);assert.equal(metrics.queued,0);
});
test('metrics measure actual transfers, HTTP hits, deduplication and the rolling minute',async()=>{
  let now=100000,calls=0;
  const service=new MarketService((async()=>{calls++;return new Response('{"ok":true}');}) as typeof fetch,()=>now);
  await Promise.all([service.cached('/test',1000),service.cached('/test',1000)]);await service.cached('/test',1000);
  const stats=service.metrics.snapshot();assert.equal(calls,1);assert.equal(stats.requests,1);assert.equal(stats.sharedRequests,1);assert.equal(stats.cacheHits,1);assert.equal(stats.bytes,11);
  now+=60001;assert.equal(service.metrics.snapshot().requestsPerMinute,0);
});
test('per-symbol memoization skips unchanged inputs but expires on a clock or data change',()=>{
  const memo=new InputMemo();let calls=0;
  const calculate=()=>++calls;
  assert.equal(memo.get('AAA',[100,1000],calculate),1);
  assert.equal(memo.get('BBB',[200,1000],calculate),2);
  assert.equal(memo.get('AAA',[100,1000],calculate),1);
  assert.equal(memo.get('AAA',[100,2000],calculate),3);
  assert.equal(memo.get('AAA',[99,2000],calculate),4);
});

test('F03: métricas por familia, errores tipados, abortos, espera en cola, ciclos y límite de 200 muestras',()=>{
  let monotonic=1000;
  const metrics=new PerformanceMetrics(()=>50_000,()=>monotonic);
  assert.equal(requestFamily('/klines?symbol=AAA'),'klines');
  assert.equal(requestFamily('/ticker/24hr'),'tickers');
  assert.equal(requestFamily('/ticker/bookTicker'),'bookTicker');
  assert.equal(requestFamily('/exchangeInfo'),'exchangeInfo');
  assert.equal(requestFamily('/otro'),'other');
  const klines=metrics.request('/klines?symbol=AAA');
  metrics.request('/ticker/24hr');
  metrics.response(100,12,klines);
  metrics.response(50,8,'tickers');
  metrics.failure('recoverable');metrics.failure('rate-limit');metrics.failure('recoverable');metrics.abort();
  metrics.queueWait(10);metrics.queueWait(30);
  for(let i=0;i<250;i++){monotonic+=i;metrics.recordCycle('scanner',i);}
  metrics.series=4;metrics.candleHits=3;metrics.diskHits=2;
  const stats=metrics.snapshot();
  assert.deepEqual(stats.byFamily,{klines:1,tickers:1});
  assert.equal(stats.requestDurations.klines.count,1);
  assert.equal(stats.requestDurations.klines.p95Ms,12);
  assert.equal(stats.requestDurations.tickers.averageMs,8);
  assert.equal(stats.failures,3);assert.equal(stats.aborted,1);
  assert.deepEqual(stats.errorsByType,{recoverable:2,'rate-limit':1});
  assert.equal(stats.averageQueueWaitMs,20);assert.equal(stats.queueWaitP95Ms,30);assert.equal(stats.queueWaitMaxMs,30);
  assert.equal(stats.cycles.scanner.count,200,'solo conserva las últimas 200 duraciones');
  assert.equal(stats.cycles.scanner.lastMs,249);
  assert.ok(stats.cycles.scanner.p95Ms>=238);
  assert.equal(stats.series,4);assert.equal(stats.memoryHits,3);assert.equal(stats.diskHits,2);
});

test('F03: MarketService separa abortos de fallos y clasifica errores por tipo sin contar pausas previas',async()=>{
  const service=new MarketService((async()=>new Response('no-json')) as typeof fetch,()=>10_000);
  await assert.rejects(service.cached('/klines?symbol=AAA',0),{name:'MarketError'});
  const afterFailure=service.metrics.snapshot();
  assert.equal(afterFailure.failures,1);assert.equal(afterFailure.aborted,0);
  assert.deepEqual(afterFailure.errorsByType,{incoherent:1});
  assert.deepEqual(afterFailure.byFamily,{klines:1});
  assert.equal(afterFailure.requestDurations.klines.count,1);

  let fetchStarted:()=>void=()=>{};
  const started=new Promise<void>(resolve=>{fetchStarted=resolve;});
  const aborter=new MarketService(((_url,init)=>{
    fetchStarted();
    return new Promise<Response>((_resolve,reject)=>{
      const signal=(init as RequestInit).signal;
      signal?.addEventListener('abort',()=>reject(signal.reason ?? new DOMException('Aborted','AbortError')),{once:true});
    });
  }) as typeof fetch,()=>10_000);
  const controller=new AbortController();
  const pending=aborter.cached('/ticker/24hr',0,controller.signal);
  await started;
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  const stats=aborter.metrics.snapshot();
  assert.equal(stats.requests,1);assert.equal(stats.failures,0);assert.equal(stats.aborted,1);
  assert.deepEqual(stats.errorsByType,{});
  assert.deepEqual(stats.byFamily,{tickers:1});
  assert.equal(stats.requestDurations.tickers.count,1);
});
