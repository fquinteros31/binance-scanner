import { test,expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { StoredReportBatch } from '../../src/historical/storageTypes';
import { downloadFixture } from './reportDownloadsFixture';

test('saved reports remain visible after reload and can be downloaded while another report is running',async({page})=>{
  test.setTimeout(120000);
  const now=Date.now(),config={types:['bstocks'] as const,periodDays:1 as const,start:'2026-10-16',end:'2026-10-16',weekends:1 as const,openingEndTime:'10:35',allAssets:false,separateBySymbol:true,symbols:['COINBUSDT','MSTRBUSDT'],includeBTC:false,includeETH:false};
  let batch:StoredReportBatch={format:'binance-historical-batch-v1',id:'lote-1',createdAt:now,updatedAt:now,state:'running',config:{...config,types:['bstocks']},progress:{done:1,total:2,message:'Generando MSTRBUSDT'},jobs:[
    {id:'1',title:'COINBUSDT · OHLC 15s',start:config.start,end:config.end,state:'saved',file:{name:'COINBUSDT.md',title:'COINBUSDT',start:config.start,end:config.end,bytes:12},assets:[{symbol:'COINBUSDT',state:'saved'}]},
    {id:'2',title:'MSTRBUSDT · OHLC 15s',start:config.start,end:config.end,state:'running',assets:[{symbol:'MSTRBUSDT',state:'running'}]},
  ]};
  const downloads=await downloadFixture(page,async()=>({name:'COINBUSDT.md',type:'text/markdown',body:'# guardado'}));
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://www.binance.com/bapi/**',route=>route.fulfill({json:{code:'000000',data:[{type:3,cs:'COINBUSDT',ticker:'COIN',chainId:56}]}}));
  await page.route('https://data-api.binance.vision/**',route=>route.fulfill({json:route.request().url().includes('exchangeInfo')?{symbols:[]}:[]}));
  await page.route('**/api/historical-reports**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.includes('/file/'))return route.continue({url:downloads+url.pathname+url.search});
    if(url.pathname.endsWith('/cancel')){batch={...batch,state:'cancelled',progress:{...batch.progress,message:'Generación cancelada; se conservan los archivos guardados'},jobs:batch.jobs.map(job=>job.state==='saved'?job:{...job,state:'cancelled',assets:job.assets.map(a=>({...a,state:'cancelled'}))})};}
    if(url.pathname.endsWith('/start'))batch={...batch,id:'lote-2',state:'running',jobs:[],progress:{done:0,total:1,message:'Preparando nuevo lote'}};
    return route.fulfill({json:{directory:'C:\\aplicacion\\reportes_historicos\\actual',batch}});
  });
  await page.goto('/');await page.getByRole('tab',{name:/Reportería histórica/}).click();
  const section=page.getByRole('region',{name:'Reportería histórica'});
  await expect(section).toContainText('hasta 10 MiB por parte');
  await expect(section).not.toContainText('hasta 10 días calendario');
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await expect(section.locator('article[data-report-state="running"]')).toContainText('MSTRBUSDT');
  await expect(section.getByRole('button',{name:'Generar reporte',exact:true})).toHaveCount(0);
  const pending=page.waitForEvent('download');await section.getByRole('button',{name:'Descargar .md',exact:true}).click();
  expect(await readFile((await (await pending).path())!,'utf8')).toBe('# guardado');
  await page.reload();await page.getByRole('tab',{name:/Reportería histórica/}).click();
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await expect(section).toContainText('reportes_historicos');
  await section.getByRole('button',{name:'Cancelar',exact:true}).click();
  await expect(section.locator('article[data-report-state="cancelled"]')).toContainText('MSTRBUSDT');
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await section.getByRole('checkbox',{name:'Usar todos los activos correspondientes al reporte'}).check();
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await section.getByRole('button',{name:'Generar reporte',exact:true}).click();
  await expect(section.locator('article')).toHaveCount(0);
  await expect(section.getByRole('status')).toContainText('Preparando nuevo lote');
});
