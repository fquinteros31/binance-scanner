import type { Page } from '@playwright/test';
import { register } from 'tsx/esm/api';
import type { GeneratedHistoricalFile } from '../../src/historical/types';
import type { StoredReportBatch } from '../../src/historical/storageTypes';
import { downloadFixture } from './reportDownloadsFixture';

// Browser QA exercises the persisted API contract; storage/runner tests exercise real disk IO.
export async function generatedStorageFixture(page:Page,now:number){
  const scoped=register({namespace:`report-fixture-${now}`});
  const {generateHistoricalReports}=await scoped.import('../../src/historical/reporter.ts',import.meta.url);
  const {marketClient}=await scoped.import('../../src/services/market.ts',import.meta.url);
  const {historicalZip}=await scoped.import('../../src/historical/zip.ts',import.meta.url);
  let batch:StoredReportBatch|null=null,files:GeneratedHistoricalFile[]=[];
  const downloads=await downloadFixture(page,async url=>{
    if(url.pathname.endsWith('/zip'))return {name:'reportes.zip',type:'application/zip',body:Buffer.from(await historicalZip(files).arrayBuffer())};
    const file=files[Number(url.pathname.split('/').at(-1))];return {name:file.name,type:'text/markdown; charset=utf-8',body:file.content};
  });
  await page.route('**/api/historical-reports**',async route=>{
    const url=new URL(route.request().url());
    if(route.request().method()==='POST'){
      const payload=route.request().postDataJSON()??{};
      if(url.pathname.endsWith('/start')&&(batch?.id??null)!==payload.expectedBatchId)return route.fulfill({status:409,json:{error:'El lote cambió; actualiza la lista de reportes antes de reemplazarlo',code:'stale_batch',batch}});
      if(url.pathname.endsWith('/cancel')&&(!batch||payload.batchId!==batch.id))return route.fulfill({status:409,json:{error:'El lote cambió; actualiza la lista de reportes',code:'stale_batch',batch}});
    }
    if(url.pathname.endsWith('/start')){
      const {config,catalog}=route.request().postDataJSON(),original=marketClient.cached,originalNow=Date.now;
      Date.now=()=>now;
      marketClient.cached=async path=>{
        if(path==='/exchangeInfo')return {symbols:['COINBUSDT','MSTRBUSDT'].map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))};
        if(path==='/ticker/24hr')return [{symbol:'COINBUSDT',lastPrice:'100'}];
        const query=new URL(path,'https://example.test'),start=Number(query.searchParams.get('startTime')),end=Number(query.searchParams.get('endTime')),size=query.searchParams.get('interval')==='1s'?1000:60000;
        return Array.from({length:Math.min(1000,Math.floor((end-start)/size)+1)},(_,i)=>{const at=start+i*size;return [at,'100','101','99','100','1',at+size-1,'100',1,'.5','50','0'];});
      };
      try{files=await generateHistoricalReports(config,catalog,()=>{},new AbortController().signal);}finally{marketClient.cached=original;Date.now=originalNow;}
      batch={format:'binance-historical-batch-v1',id:String((Number(batch?.id)||0)+1),config,createdAt:now,updatedAt:now,state:'completed',progress:{done:files.length,total:files.length,message:'Reporte generado correctamente'},jobs:files.map((file,index)=>{const {content,...metadata}=file;return {id:String(index),title:file.title,start:file.start,end:file.end,state:'saved',file:{...metadata,bytes:Buffer.byteLength(content)},assets:[{symbol:config.symbols[0]??'COINBUSDT',state:'saved'}]};})};
    }
    if(url.pathname.includes('/file/')){
      return route.continue({url:downloads+url.pathname+url.search});
    }
    if(url.pathname.endsWith('/zip'))return route.continue({url:downloads+url.pathname+url.search});
    return route.fulfill({json:{directory:'reportes_historicos/actual',batch}});
  });
}
