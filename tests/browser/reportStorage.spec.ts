import { test,expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { StoredReportBatch } from '../../src/historical/storageTypes';
import { downloadFixture } from './reportDownloadsFixture';

test('I04: un error de API en reportería se limpia al recuperar la consulta',async({page})=>{
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://www.binance.com/bapi/**',route=>route.fulfill({json:{code:'000000',data:[{type:3,cs:'COINBUSDT',ticker:'COIN',chainId:56}]}}));
  await page.route('https://data-api.binance.vision/**',route=>route.fulfill({json:route.request().url().includes('exchangeInfo')?{symbols:[]}:[]}));
  let failing=true;
  await page.route('**/api/historical-reports**',route=>failing?route.fulfill({status:503,json:{error:'Servicio de reportes simulado no disponible',code:'simulated_failure'}}):route.fulfill({json:{directory:'reportes_historicos/actual',batch:null}}));
  await page.goto('/');
  await page.getByRole('tab',{name:/Reportería histórica/}).click();
  const section=page.getByRole('region',{name:'Reportería histórica'});
  await expect(section.getByRole('alert').filter({hasText:'Servicio de reportes simulado no disponible'})).toBeVisible();
  failing=false;
  const started=Date.now();
  await section.getByRole('button',{name:'Volver a comprobar',exact:true}).click();
  await expect.poll(()=>section.getByRole('alert').filter({hasText:'Servicio de reportes simulado no disponible'}).count(),{timeout:10000}).toBe(0);
  await expect(section.getByRole('button',{name:'Generar reporte',exact:true})).toBeEnabled();
  expect(Date.now()-started).toBeLessThan(10000);
});

test('saved reports remain visible after reload and can be downloaded while another report is running',async({page})=>{
  test.setTimeout(120000);
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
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
    if(route.request().method()==='POST'){
      const payload=route.request().postDataJSON()??{};
      if(url.pathname.endsWith('/cancel')){
        if(payload.batchId!==batch.id)return route.fulfill({status:409,json:{error:'El lote cambió; actualiza la lista de reportes',code:'stale_batch',batch}});
        batch={...batch,state:'cancelled',progress:{...batch.progress,message:'Generación cancelada; se conservan los archivos guardados'},jobs:batch.jobs.map(job=>job.state==='saved'?job:{...job,state:'cancelled',assets:job.assets.map(a=>({...a,state:'cancelled'}))})};
      }
      if(url.pathname.endsWith('/start')){
        if(payload.expectedBatchId!==batch.id)return route.fulfill({status:409,json:{error:'El lote cambió; actualiza la lista de reportes antes de reemplazarlo',code:'stale_batch',batch}});
        batch={...batch,id:'lote-2',state:'running',jobs:[],progress:{done:0,total:1,message:'Preparando nuevo lote'}};
      }
    }
    return route.fulfill({json:{directory:'reportes_historicos/actual',batch}});
  });
  await page.goto('/');await page.getByRole('tab',{name:/Reportería histórica/}).click();
  const section=page.getByRole('region',{name:'Reportería histórica'});
  await expect(section).toContainText('hasta 10 MiB por parte');
  await expect(section).not.toContainText('hasta 10 días calendario');
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await expect(section.locator('article[data-report-state="running"]')).toContainText('MSTRBUSDT');
  const meta=section.getByTestId('report-batch-meta');
  await expect(meta).toContainText('Lote lote-1');
  await expect(meta).toContainText('avance 1/2');
  await expect(section).toContainText('Estado del lote · 1/2 guardados');
  await expect(section).toContainText('La tarea sigue en el servidor');
  await expect(section.locator('article').first()).toContainText('COINBUSDT');
  await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Reportería histórica/}).click();
  await expect(section.getByTestId('report-batch-meta')).toContainText('Lote lote-1');
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await section.getByRole('button',{name:'Copiar diagnóstico',exact:true}).click();
  await expect(section.getByTestId('diagnostic-status')).toContainText('Diagnóstico copiado');
  await expect(section.getByRole('button',{name:'Generar reporte',exact:true})).toHaveCount(0);
  const pending=page.waitForEvent('download');await section.getByRole('button',{name:'Descargar .md',exact:true}).click();
  expect(await readFile((await (await pending).path())!,'utf8')).toBe('# guardado');
  await page.reload();await page.getByRole('tab',{name:/Reportería histórica/}).click();
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await expect(section).toContainText('reportes_historicos');
  await expect(section.getByLabel('Período general')).toHaveValue('1');
  await expect(section.getByTestId('report-summary-headline')).toContainText('símbolos');
  await section.getByRole('button',{name:'Cancelar',exact:true}).click();
  await expect(section.locator('article[data-report-state="cancelled"]')).toContainText('MSTRBUSDT');
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await section.getByRole('checkbox',{name:'Usar todos los activos correspondientes al reporte'}).check();
  await expect(section.locator('article[data-report-state="saved"]')).toContainText('COINBUSDT');
  await section.getByRole('button',{name:'Generar reporte',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/Se reemplazarán 1 archivo del lote del \d{2}\/\d{2}\/\d{4}/);
  await dialog.getByRole('button',{name:'Reemplazar y generar',exact:true}).click();
  await expect(section.locator('article')).toHaveCount(0);
  await expect(section.getByRole('status')).toContainText('Preparando nuevo lote');
});
