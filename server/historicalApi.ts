import type { IncomingMessage,ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { Plugin } from 'vite';
import { persistentReportPlan } from '../src/historical/reporter';
import type { HistoricalConfig } from '../src/historical/types';
import type { Catalog } from '../src/bstocks/catalog';
import { HistoricalStore,publicBatch } from './historicalStore';
import { streamReportZip } from './reportZip';

type Task={stop:()=>Promise<void>};
type Launch=(directory:string,exit:(error?:Error)=>void)=>Task;
function launchWorker(root:string):Launch{return(directory,exit)=>{
  const worker=new Worker(path.join(root,'scripts/report-worker.mjs'),{workerData:{directory}});let error:Error|undefined;
  worker.once('error',cause=>{error=cause;});worker.once('exit',code=>exit(error??(code?new Error(`La tarea terminó inesperadamente (${code})`):undefined)));
  return {stop:async()=>{await worker.terminate();}};
};}
async function body(request:IncomingMessage){
  let size=0;const chunks:Buffer[]=[];
  for await(const chunk of request){size+=chunk.length;if(size>1048576)throw new Error('Configuración demasiado grande');chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function input(value:any):{config:HistoricalConfig;catalog:Catalog}{
  const c=value?.config,catalog=value?.catalog,types=['bstocks','bstocks_summary','bstocks_daily','bstocks_opening','crypto','weekend'];
  if(!c||!Array.isArray(c.types)||!c.types.length||c.types.length>6||new Set(c.types).size!==c.types.length||c.types.some(t=>!types.includes(t)))throw new Error('Selecciona tipos de reporte válidos');
  if(!['4h','16h',1,2,5,10,15,20,30,'custom'].includes(c.periodDays)||!['4h','16h',1,3,5,10,15,20,'custom'].includes(c.weekends))throw new Error('Período no válido');
  if(typeof c.start!=='string'||typeof c.end!=='string'||![c.start,c.end].every(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))))throw new Error('Fechas no válidas');
  if(!Array.isArray(c.symbols)||c.symbols.length>5000||c.symbols.some(s=>typeof s!=='string'||!/^[A-Z0-9]+USDT$/.test(s)))throw new Error('Símbolos no válidos');
  if(typeof c.allAssets!=='boolean'||typeof c.includeBTC!=='boolean'||typeof c.includeETH!=='boolean')throw new Error('Configuración de activos no válida');
  if(c.bstocksTimeRanges&&(!Array.isArray(c.bstocksTimeRanges)||c.bstocksTimeRanges.length>32))throw new Error('Horarios no válidos');
  if(c.dayFilters&&(typeof c.dayFilters!=='object'||Array.isArray(c.dayFilters)||Object.entries(c.dayFilters).some(([type,filter])=>!types.includes(type)||!['all','weekdays','weekends'].includes(String(filter)))))throw new Error('Filtro de días no válido');
  if(!catalog||!Array.isArray(catalog.assets)||catalog.assets.length>5000||catalog.assets.some(a=>!a||typeof a.symbol!=='string'||!/^[A-Z0-9]+USDT$/.test(a.symbol)||typeof a.underlying!=='string'))throw new Error('Catálogo no válido');
  return {config:c,catalog};
}
export function createHistoricalApi(root:string,launch:Launch=launchWorker(root)){
  const store=new HistoricalStore(root);let initializationError:unknown;
  const ready=store.interrupt().catch(error=>{initializationError=error;});let task:Task|undefined,starting=false,readers=0,closed=false;
  const snapshot=async()=>{let batch=await store.read();if(batch?.state==='running'&&!task&&!starting)batch=await store.interrupt();return {directory:store.directory,batch:publicBatch(batch)};};
  const json=(response:ServerResponse,status:number,value:unknown)=>{response.statusCode=status;response.setHeader('Content-Type','application/json; charset=utf-8');response.end(JSON.stringify(value));};
  const handler=async(request:IncomingMessage,response:ServerResponse,next:()=>void)=>{
    const url=new URL(request.url??'/','http://localhost');if(!url.pathname.startsWith('/api/historical-reports'))return next();
    response.setHeader('Cache-Control','no-store');
    try{
      await ready;if(initializationError)throw initializationError;if(closed)throw new Error('La aplicación se está cerrando');
      if(request.method==='POST'){
        const origin=request.headers.origin;
        if(request.headers['x-report-storage']!=='1'||(origin&&new URL(origin).host!==request.headers.host)){json(response,403,{error:'Solicitud de almacenamiento no autorizada'});return;}
      }
      if(request.method==='GET'&&url.pathname==='/api/historical-reports'){json(response,200,await snapshot());return;}
      if(request.method==='POST'&&url.pathname==='/api/historical-reports/start'){
        if(task||starting||readers){json(response,409,{error:'Espera a que termine la generación o descarga actual; puedes cancelar el lote en curso'});return;}
        starting=true;
        try{
          const {config,catalog}=input(await body(request)),now=Date.now(),plan=persistentReportPlan(config,catalog,now);
          const batch=await store.begin(config,catalog,plan,now);
          task=launch(store.directory,error=>{task=undefined;void store.interrupt(error?.message??'La tarea se interrumpió antes de guardar todos los archivos',batch.id).catch(()=>{});});
          json(response,202,await snapshot());
        }catch(error){await store.interrupt(error instanceof Error?error.message:'No se pudo iniciar la tarea');throw error;}finally{starting=false;}
        return;
      }
      if(request.method==='POST'&&url.pathname==='/api/historical-reports/cancel'){
        if((await store.read())?.state==='running')await writeFile(path.join(store.directory,'cancelar'),'cancelar','utf8');
        json(response,200,await snapshot());return;
      }
      if(request.method==='GET'&&(url.pathname==='/api/historical-reports/zip'||url.pathname.startsWith('/api/historical-reports/file/'))){
        if(starting){json(response,409,{error:'El nuevo lote se está preparando'});return;}readers++;
        try{
          const batch=await store.read();if(!batch||url.searchParams.get('batch')!==batch.id){json(response,409,{error:'El lote cambió; actualiza la lista de reportes'});return;}
          if(url.pathname.endsWith('/zip')){
            const files=[];for(const job of batch.jobs.filter(j=>j.state==='saved')){const saved=await store.file(job.id);files.push({...saved,name:saved.metadata.name,bytes:saved.metadata.bytes});}
            if(!files.length)throw new Error('No hay archivos guardados para descargar');
            response.setHeader('Content-Type','application/zip');response.setHeader('Content-Disposition',`attachment; filename="reportes_historicos_${batch.createdAt}.zip"`);
            await streamReportZip(response,files);
          }else{
            const saved=await store.file(decodeURIComponent(url.pathname.slice('/api/historical-reports/file/'.length)));
            response.setHeader('Content-Type','text/markdown; charset=utf-8');response.setHeader('Content-Length',saved.metadata.bytes);response.setHeader('Content-Disposition',`attachment; filename="${saved.metadata.name}"`);
            await pipeline(createReadStream(saved.file),response);
          }
        }finally{readers--;}
        return;
      }
      json(response,404,{error:'Ruta de reportes no disponible'});
    }catch(error){if(response.headersSent)response.destroy(error instanceof Error?error:undefined);else json(response,400,{error:error instanceof Error?error.message:'No se pudo acceder a los reportes'});}
  };
  return {handler,store,close:async()=>{closed=true;if(task)await task.stop();await store.interrupt();}};
}
export function historicalReportsPlugin():Plugin{
  return {name:'historical-reports-storage',
    configureServer(server){const api=createHistoricalApi(server.config.root);server.middlewares.use(api.handler);server.httpServer?.once('close',()=>{void api.close();});},
    configurePreviewServer(server){const api=createHistoricalApi(server.config.root);server.middlewares.use(api.handler);server.httpServer.once('close',()=>{void api.close();});},
  };
}
