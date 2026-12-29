import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCatalog, initialCatalog, catalogTtl, catalogOriginLabel } from '../src/bstocks/catalog';

test('catalogue shares downloads and cancellations, reuses fresh data and retries expired failures',async()=>{
  const originalFetch=globalThis.fetch,originalNow=Date.now;
  let now=Math.max(Date.now(),initialCatalog().fetchedAt+catalogTtl+1),calls=0,finish!:(response:Response)=>void,upstream:AbortSignal|undefined;
  Date.now=()=>now;
  globalThis.fetch=(async(_url,options)=>{calls++;upstream=options!.signal!;return new Promise<Response>(resolve=>{finish=resolve;});}) as typeof fetch;
  const a=new AbortController(),b=new AbortController();
  try{
    const first=fetchCatalog(a.signal),second=fetchCatalog(b.signal);
    a.abort();await assert.rejects(first,{name:'AbortError'});assert.equal(upstream?.aborted,false);
    finish(new Response(JSON.stringify({code:'000000',data:[{type:3,cs:'TESTBUSDT',ticker:'TEST'}]})));
    const catalog=await second;assert.equal(catalog.assets[0].symbol,'TESTBUSDT');
    assert.equal(catalog.fallback,false);assert.equal(catalog.source,'network');assert.equal(catalogOriginLabel(catalog),'consulta en esta sesión');
    assert.equal(await fetchCatalog(new AbortController().signal),catalog);assert.equal(calls,1);
    now+=catalogTtl+1;
    const expired=fetchCatalog(new AbortController().signal);finish(new Response('{}',{status:502}));
    await assert.rejects(expired,/502/);assert.equal(initialCatalog(),catalog);
    const retry=fetchCatalog(new AbortController().signal);finish(new Response('{}',{status:502}));
    await assert.rejects(retry,/502/);assert.equal(calls,3);
  }finally{globalThis.fetch=originalFetch;Date.now=originalNow;}
});
