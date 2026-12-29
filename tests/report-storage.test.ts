import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,writeFile,mkdir,rm,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { HistoricalStore,atomicJson } from '../server/historicalStore';
import { runReportBatch } from '../server/historicalRunner';
import { createHistoricalApi } from '../server/historicalApi';
import { persistentReportPlan } from '../src/historical/reporter';
import { marketClient } from '../src/services/market';
import type { HistoricalConfig } from '../src/historical/types';

const config:HistoricalConfig={types:['bstocks_opening'],periodDays:'custom',start:'2026-08-14',end:'2026-08-14',weekends:1,openingStartTime:'09:30',openingEndTime:'09:31',allAssets:false,separateBySymbol:true,symbols:['COINBUSDT','MSTRBUSDT','CRCLBUSDT'],includeBTC:false,includeETH:false};
const catalog={assets:[],fetchedAt:0,fallback:true},now=Date.parse('2026-10-16T15:00:00Z');
async function temporary(t:any){const directory=await mkdtemp(path.join(tmpdir(),'binance-reports-'));t.after(()=>{assert.equal(path.dirname(path.resolve(directory)),path.resolve(tmpdir()));assert.ok(path.basename(directory).startsWith('binance-reports-'));return rm(directory,{recursive:true,force:true});});return directory;}
function mockMarket(t:any,onSymbol?:(symbol:string)=>Promise<void>){
  const original=marketClient.cached;t.after(()=>{marketClient.cached=original;marketClient.releaseHistoryData();});
  marketClient.cached=async(request)=>{
    if(request==='/exchangeInfo')return {symbols:config.symbols.map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))};
    if(request==='/ticker/24hr')return config.symbols.map(symbol=>({symbol,lastPrice:'100'}));
    const url=new URL(request,'https://example.test');assert.equal(url.pathname,'/klines');
    await onSymbol?.(url.searchParams.get('symbol')!);
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    return Array.from({length:Math.min(1000,(end-start)/1000+1)},(_,i)=>[start+i*1000,'100','103','99','102','1',start+i*1000+999,'100',1,'.5','50','0']);
  };
}

test('persistent generation saves one file before starting the next, records errors and survives reloading',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root),plan=persistentReportPlan(config,catalog,now);
  await store.begin(config,catalog,plan,now);
  mockMarket(t,async symbol=>{
    if(symbol!=='MSTRBUSDT')return;
    const batch=(await store.read())!;assert.equal(batch.jobs[0].state,'saved');
    assert.match(await readFile((await store.file(plan[0].id)).file,'utf8'),/09:30:00/);
    throw new Error('Fallo de prueba de Binance');
  });
  await runReportBatch(store.directory);
  const restored=(await new HistoricalStore(root).read())!;
  assert.equal(restored.state,'completed_with_errors');assert.deepEqual(restored.jobs.map(job=>job.state),['saved','error','saved']);
  assert.equal(restored.jobs[0].assets[0].state,'saved');assert.equal(restored.jobs[1].assets[0].state,'error');
  assert.match(restored.jobs[1].error!,/Fallo de prueba/);
  assert.ok(!(await store.file(plan[0].id)).metadata.name.endsWith('.parcial'));
  await assert.rejects(store.file(plan[1].id),/no está guardado/);
  const oldName=restored.jobs[0].file!.name;
  await store.begin(config,catalog,persistentReportPlan(config,catalog,now+60000),now+60000);
  await assert.rejects(readFile(path.join(store.directory,oldName)),/ENOENT/);
  assert.deepEqual(await readdir(store.directory),['estado.json']);
});

test('cancelling preserves saved reports and marks unfinished assets without publishing partial files',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root),plan=persistentReportPlan(config,catalog,now);
  await store.begin(config,catalog,plan,now);
  mockMarket(t,async symbol=>{if(symbol==='MSTRBUSDT')await writeFile(path.join(store.directory,'cancelar'),'cancelar');});
  await runReportBatch(store.directory);
  const batch=(await store.read())!;assert.equal(batch.state,'cancelled');assert.deepEqual(batch.jobs.map(j=>j.state),['saved','cancelled','cancelled']);
  await store.file(plan[0].id);await assert.rejects(store.file(plan[1].id));
  assert.ok((await readdir(store.directory)).some(name=>name.endsWith('.parcial')));
});

test('interruptions keep completed files and cleanup refuses folders not created by the app',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root),plan=persistentReportPlan(config,catalog,now);
  const batch=await store.begin(config,catalog,plan,now);
  batch.jobs[0].state='saved';batch.jobs[0].file={...plan[0].file,bytes:4};batch.jobs[0].assets[0].state='saved';
  await writeFile(path.join(store.directory,plan[0].file.name),'test');batch.jobs[1].state='running';
  await atomicJson(path.join(store.directory,'estado.json'),batch);await store.interrupt();
  assert.deepEqual((await store.read())!.jobs.map(j=>j.state),['saved','interrupted','interrupted']);
  await store.file(plan[0].id);
  const otherRoot=await temporary(t),otherStore=new HistoricalStore(otherRoot);await mkdir(otherStore.directory,{recursive:true});
  await writeFile(path.join(otherStore.directory,'personal.txt'),'conservar');
  await assert.rejects(otherStore.begin(config,catalog,plan),/No se reemplazará/);
  assert.equal(await readFile(path.join(otherStore.directory,'personal.txt'),'utf8'),'conservar');
});

test('streamed ZIP and file endpoints read completed files from disk and reject stale batches or cross-origin writes',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root),plan=persistentReportPlan(config,catalog,now),batch=await store.begin(config,catalog,plan,now);
  for(const [index,job] of batch.jobs.entries()){
    const content=`# archivo ${index} ñ\n`;await writeFile(path.join(store.directory,plan[index].file.name),content);
    job.state='saved';job.file={...plan[index].file,bytes:Buffer.byteLength(content)};
  }
  batch.state='completed';await atomicJson(path.join(store.directory,'estado.json'),batch);
  const api=createHistoricalApi(root),server=createServer((request,response)=>void api.handler(request,response,()=>{response.statusCode=404;response.end();}));
  t.after(async()=>{await api.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});
  server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  const zip=await fetch(`${origin}/api/historical-reports/zip?batch=${batch.id}`),bytes=Buffer.from(await zip.arrayBuffer());
  assert.equal(zip.status,200);assert.equal(bytes.readUInt32LE(0),0x04034b50);assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  for(const job of batch.jobs)assert.ok(bytes.includes(Buffer.from(job.file!.name)));
  assert.ok(bytes.includes(Buffer.from('# archivo 0 ñ')));
  const file=await fetch(`${origin}/api/historical-reports/file/${plan[0].id}?batch=${batch.id}`);assert.match(await file.text(),/archivo 0 ñ/);
  assert.equal((await fetch(`${origin}/api/historical-reports/zip?batch=viejo`)).status,409);
  assert.equal((await fetch(`${origin}/api/historical-reports/start`,{method:'POST',headers:{origin:'https://example.test','X-Report-Storage':'1'},body:'{}'})).status,403);
});

test('the background worker loads TypeScript and recovers a cancellation without external network',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root);await store.begin(config,catalog,persistentReportPlan(config,catalog,now),now);
  await writeFile(path.join(store.directory,'cancelar'),'cancelar');
  const worker=new Worker(path.resolve('scripts/report-worker.mjs'),{workerData:{directory:store.directory}});
  const [code]=await once(worker,'exit');assert.equal(code,0);assert.equal((await store.read())!.state,'cancelled');
});

test('second reports retain their date range and published files are recovered after a crash',async t=>{
  const daily={...config,separateBySymbol:false,types:['bstocks'] as HistoricalConfig['types'],start:'2026-08-14',end:'2026-08-17'};
  const plan=persistentReportPlan(daily,catalog,now);
  assert.equal(plan.length,1);assert.equal(plan[0].part.start,'2026-08-14');assert.equal(plan[0].part.end,'2026-08-17');
  const root=await temporary(t),store=new HistoricalStore(root),single={...config,symbols:['COINBUSDT']};
  const batch=await store.begin(single,catalog,persistentReportPlan(single,catalog,now),now),job=batch.jobs[0];
  job.state='running';job.assets[0].state='processed';
  await atomicJson(path.join(store.directory,'estado.json'),batch);
  await writeFile(path.join(store.directory,batch.plan[0].file.name),'# terminado');
  await store.interrupt();
  assert.equal((await store.read())!.state,'completed');assert.equal((await store.read())!.jobs[0].assets[0].state,'saved');
  assert.equal((await store.file(job.id)).metadata.bytes,Buffer.byteLength('# terminado'));
  const next=await store.begin(single,catalog,persistentReportPlan(single,catalog,now+60000),now+60000);
  await store.interrupt('Salida tardía de una tarea anterior',batch.id);
  assert.equal((await store.read())!.id,next.id);assert.equal((await store.read())!.state,'running');
});

test('separate symbols plan their whole date range without fixed day cuts',()=>{
  for(const type of ['bstocks','bstocks_opening','bstocks_daily','crypto'] as const){
    const plan=persistentReportPlan({...config,types:[type],start:'2026-08-01',end:'2026-08-25',symbols:['BTCUSDT','ETHUSDT']},catalog,now);
    assert.equal(plan.length,2,type);
    for(const symbol of ['BTCUSDT','ETHUSDT']){
      const jobs=plan.filter(job=>job.part.symbol===symbol);
      assert.deepEqual(jobs.map(job=>[job.part.start,job.part.end]),[['2026-08-01','2026-08-25']],type);
      assert.ok(jobs.every(job=>job.file.name.startsWith(symbol+'_')));
    }
  }
});

test('the HTTP start endpoint runs jobs in the background and rejects invalid replacement without deleting output',async t=>{
  const root=await temporary(t);mockMarket(t);
  const api=createHistoricalApi(root,(directory,exit)=>{
    const work=runReportBatch(directory);void work.then(()=>exit(),error=>exit(error));
    return {stop:async()=>{await writeFile(path.join(directory,'cancelar'),'cancelar');await work;}};
  });
  const server=createServer((request,response)=>void api.handler(request,response,()=>response.end()));
  t.after(async()=>{await api.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});
  server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  const post=(payload:unknown)=>fetch(`${origin}/api/historical-reports/start`,{method:'POST',headers:{'Content-Type':'application/json','X-Report-Storage':'1',origin},body:JSON.stringify(payload)});
  const started=await post({config,catalog,expectedBatchId:null});assert.equal(started.status,202);
  let batch=(await started.json()).batch;
  for(let i=0;i<100&&batch.state==='running';i++){
    await new Promise(resolve=>setTimeout(resolve,10));batch=(await (await fetch(`${origin}/api/historical-reports`)).json()).batch;
  }
  assert.equal(batch.state,'completed',JSON.stringify(batch));assert.equal(batch.jobs.filter(job=>job.state==='saved').length,3);
  const invalid=await post({config:{...config,types:['invalid']},catalog,expectedBatchId:batch.id});assert.equal(invalid.status,400);
  const invalidDays=await post({config:{...config,dayFilters:{bstocks:'invalid'}},catalog,expectedBatchId:batch.id});assert.equal(invalidDays.status,400);
  const restored=(await (await fetch(`${origin}/api/historical-reports`)).json()).batch;
  assert.equal(restored.id,batch.id);assert.equal(restored.jobs[0].state,'saved');
});


test('stored reports cut by actual bytes, combine dates and keep the same rows in stable part order',async t=>{
  mockMarket(t);
  const selection={...config,start:'2026-08-14',end:'2026-08-17',symbols:['COINBUSDT']};
  const root=await temporary(t),store=new HistoricalStore(root),plan=persistentReportPlan(selection,catalog,now);
  assert.equal(plan.length,1);
  await store.begin(selection,catalog,plan,now);await runReportBatch(store.directory,4096);
  const batch=(await store.read())!;assert.equal(batch.state,'completed');
  assert.ok(batch.jobs.length>1);assert.equal(batch.progress.done,1);assert.equal(batch.progress.total,1);
  const rows:string[]=[];
  for(const [index,job] of batch.jobs.entries()){
    const saved=await store.file(job.id);assert.ok(saved.metadata.bytes<=4096);
    assert.ok(saved.metadata.name.endsWith('_parte_'+String(index+1).padStart(6,'0')+'.md'));
    const content=await readFile(saved.file,'utf8');assert.equal(Buffer.byteLength(content),saved.metadata.bytes);
    assert.ok(content.includes('## [COINBUSDT]'));
    rows.push(...content.match(/^\| 2026-08-.*$/gm)??[]);
  }
  assert.equal(rows.length,120);assert.equal(new Set(rows).size,120);
  const otherRoot=await temporary(t),otherStore=new HistoricalStore(otherRoot);
  await otherStore.begin(selection,catalog,persistentReportPlan(selection,catalog,now),now);
  await runReportBatch(otherStore.directory,1024*1024);
  const combined=(await otherStore.read())!;assert.equal(combined.jobs.length,1);
  const full=await readFile((await otherStore.file(combined.jobs[0].id)).file,'utf8');
  assert.deepEqual(rows,full.match(/^\| 2026-08-.*$/gm));
});

test('cancellation within a combined report preserves already published size parts',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root);
  const selection={...config,separateBySymbol:false,symbols:['COINBUSDT','MSTRBUSDT']};
  await store.begin(selection,catalog,persistentReportPlan(selection,catalog,now),now);
  mockMarket(t,async symbol=>{if(symbol==='MSTRBUSDT'){
    const batch=(await store.read())!;assert.ok(batch.jobs.some(job=>job.state==='saved'));
    await writeFile(path.join(store.directory,'cancelar'),'cancelar');
  }});
  await runReportBatch(store.directory,4096);
  const batch=(await store.read())!;assert.equal(batch.state,'cancelled');
  const saved=batch.jobs.filter(job=>job.state==='saved');assert.ok(saved.length>0);
  for(const job of saved)await store.file(job.id);
  assert.ok(batch.jobs.some(job=>job.state==='cancelled'));
});


test('a crash between size parts does not mistake a saved first part for a completed report',async t=>{
  const root=await temporary(t),store=new HistoricalStore(root),selection={...config,symbols:['COINBUSDT']};
  const batch=await store.begin(selection,catalog,persistentReportPlan(selection,catalog,now),now);
  const job=batch.jobs[0];job.state='saved';job.generationPending=true;
  const content='# Primera parte guardada';await writeFile(path.join(store.directory,batch.plan[0].file.name),content);
  job.file={...batch.plan[0].file,bytes:Buffer.byteLength(content)};
  await atomicJson(path.join(store.directory,'estado.json'),batch);
  await store.interrupt();
  const restored=(await store.read())!;assert.equal(restored.state,'interrupted');assert.equal(restored.jobs[0].state,'saved');
  assert.equal((await store.file(job.id)).metadata.bytes,Buffer.byteLength(content));
});


test('background output compacts seconds before file sizing and preserves original coverage counts',async t=>{
  mockMarket(t);const mock=marketClient.cached;
  marketClient.cached=async(...args)=>{const result=await mock(...args);return args[0].startsWith('/klines?')&&Array.isArray(result)?result.map(bar=>Array.isArray(bar)?[bar[0],'100','100','100','100',...bar.slice(5)]:bar):result;};
  const root=await temporary(t),store=new HistoricalStore(root),selection={...config,symbols:['COINBUSDT']};
  await store.begin(selection,catalog,persistentReportPlan(selection,catalog,now),now);
  await runReportBatch(store.directory,4096);
  const batch=(await store.read())!;assert.equal(batch.state,'completed');assert.equal(batch.jobs.length,1);
  const file=await store.file(batch.jobs[0].id),content=await readFile(file.file,'utf8');
  assert.ok(file.metadata.bytes<=4096);assert.match(content,/SIN_MOVIMIENTO × 60/);
  assert.equal(content.match(/^\| 2026-08-/gm)?.length,1);
  assert.match(content,/COINBUSDT \| 1s \| 60 \| 60/);
});
