import test from 'node:test';
import assert from 'node:assert/strict';
import { RequestScheduler } from '../src/services/requestScheduler';
import { PerformanceMetrics } from '../src/services/performanceMetrics';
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
