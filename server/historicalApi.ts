import type { IncomingMessage,ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { Plugin } from 'vite';
import { persistentReportPlan } from '../src/historical/reporter';
import { parseReportRequest, ReportConfigError } from '../src/historical/validateConfig';
import { HistoricalStore,publicBatch } from './historicalStore';
import { streamReportZip } from './reportZip';

const API_PREFIX = '/api/historical-reports';
const PUBLIC_DIRECTORY = 'reportes_historicos/actual';
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export class HttpError extends Error {
  status: number; code: string; issues?: unknown;
  constructor(status: number, message: string, code = 'error', issues?: unknown) {
    super(message); this.name = 'HttpError'; this.status = status; this.code = code; this.issues = issues;
  }
}

// Solo se atiende a clientes locales (socket y Host localhost/loopback). Si el navegador
// envía Origin, debe coincidir en esquema, host y puerto; Sec-Fetch-Site cross-site se rechaza.
export function isAuthorizedLocalRequest(request: IncomingMessage): boolean {
  const host = request.headers.host;
  if (typeof host !== 'string' || !LOCAL_HOST.test(host)) return false;
  const remote = request.socket?.remoteAddress;
  if (!remote || !LOOPBACK_ADDRESSES.has(remote)) return false;
  const origin = request.headers.origin;
  if (origin !== undefined) {
    if (typeof origin !== 'string' || origin === 'null') return false;
    let parsed: URL;
    try { parsed = new URL(origin); } catch { return false; }
    if (parsed.username || parsed.password) return false;
    const scheme = (request.socket as { encrypted?: boolean }).encrypted ? 'https:' : 'http:';
    if (parsed.protocol !== scheme || parsed.host.toLowerCase() !== host.toLowerCase()) return false;
  }
  if (request.headers['sec-fetch-site'] === 'cross-site') return false;
  return true;
}

type Task={stop:()=>Promise<void>};
type Launch=(directory:string,exit:(error?:Error)=>void)=>Task;
function launchWorker(root:string):Launch{return(directory,exit)=>{
  const worker=new Worker(path.join(root,'scripts/report-worker.mjs'),{workerData:{directory}});let error:Error|undefined;
  worker.once('error',cause=>{error=cause;});worker.once('exit',code=>exit(error??(code?new Error(`La tarea terminó inesperadamente (${code})`):undefined)));
  return {stop:async()=>{await worker.terminate();}};
};}
async function body(request:IncomingMessage){
  let size=0;const chunks:Buffer[]=[];
  for await(const chunk of request){size+=chunk.length;if(size>1048576)throw new HttpError(413,'Configuración demasiado grande','payload_too_large');chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch{throw new HttpError(400,'La configuración no es un JSON válido','invalid_config');}
}
export function createHistoricalApi(root:string,launch:Launch=launchWorker(root)){
  const store=new HistoricalStore(root);let initializationError:unknown;
  const ready=store.interrupt().catch(error=>{initializationError=error;});let task:Task|undefined,starting=false,readers=0,closed=false;
  const snapshot=async()=>{let batch=await store.read();if(batch?.state==='running'&&!task&&!starting)batch=await store.interrupt();return {directory:PUBLIC_DIRECTORY,batch:publicBatch(batch)};};
  const json=(response:ServerResponse,status:number,value:unknown)=>{response.statusCode=status;response.setHeader('Content-Type','application/json; charset=utf-8');response.end(JSON.stringify(value));};
  const methodNotAllowed=(response:ServerResponse,allow:string)=>{response.setHeader('Allow',allow);json(response,405,{error:'Método no permitido',code:'method_not_allowed'});};
  const storageHeader=(request:IncomingMessage)=>{if(request.headers['x-report-storage']!=='1')throw new HttpError(403,'Solicitud de almacenamiento no autorizada','forbidden');};
  const handler=async(request:IncomingMessage,response:ServerResponse,next:()=>void)=>{
    const url=new URL(request.url??'/','http://localhost');
    if(url.pathname!==API_PREFIX&&!url.pathname.startsWith(`${API_PREFIX}/`))return next();
    if(!isAuthorizedLocalRequest(request)){json(response,403,{error:'Solicitud de almacenamiento no autorizada',code:'forbidden'});return;}
    response.setHeader('Cache-Control','no-store');
    const method=request.method??'GET',route=url.pathname;
    try{
      await ready;if(initializationError)throw initializationError;if(closed)throw new HttpError(503,'La aplicación se está cerrando','unavailable');
      if(route===API_PREFIX){
        if(method!=='GET'){methodNotAllowed(response,'GET');return;}
        json(response,200,await snapshot());return;
      }
      if(route===`${API_PREFIX}/start`){
        if(method!=='POST'){methodNotAllowed(response,'POST');return;}
        storageHeader(request);
        if(task||starting||readers){json(response,409,{error:'Espera a que termine la generación o descarga actual; puedes cancelar el lote en curso',code:'conflict'});return;}
        starting=true;
        let began=false;
        try{
          const raw=await body(request);
          const expected=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {expectedBatchId?:unknown}).expectedBatchId:undefined;
          if(expected!==null&&(typeof expected!=='string'||!expected))throw new HttpError(400,'Indica el lote esperado para iniciar la generación','invalid_config',[{field:'expectedBatchId',message:'expectedBatchId debe ser null (primer lote) o el ID del lote actual'}]);
          const {config,catalog,warnings}=parseReportRequest(raw);
          const current=await store.read();
          if((current?.id??null)!==expected){json(response,409,{error:'El lote cambió; actualiza la lista de reportes antes de reemplazarlo',code:'stale_batch',...(current?{batch:publicBatch(current)}:{})});return;}
          const now=Date.now(),plan=persistentReportPlan(config,catalog,now);
          const batch=await store.begin(config,catalog,plan,now);began=true;
          task=launch(store.directory,error=>{task=undefined;void store.interrupt(error?.message??'La tarea se interrumpió antes de guardar todos los archivos',batch.id).catch(()=>{});});
          json(response,202,{...await snapshot(),...(warnings.length?{warnings}:{})});
        }catch(error){if(began)await store.interrupt(error instanceof Error?error.message:'No se pudo iniciar la tarea');throw error;}finally{starting=false;}
        return;
      }
      if(route===`${API_PREFIX}/cancel`){
        if(method!=='POST'){methodNotAllowed(response,'POST');return;}
        storageHeader(request);
        if(starting){json(response,409,{error:'El nuevo lote se está preparando',code:'conflict'});return;}
        starting=true;
        try{
          const raw=await body(request);
          const batchId=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {batchId?:unknown}).batchId:undefined;
          if(typeof batchId!=='string'||!batchId)throw new HttpError(400,'Indica el lote que deseas cancelar','invalid_config',[{field:'batchId',message:'batchId debe ser el ID del lote actual'}]);
          const current=await store.read();
          if(!current||current.id!==batchId){json(response,409,{error:'El lote cambió; actualiza la lista de reportes',code:'stale_batch',...(current?{batch:publicBatch(current)}:{})});return;}
          if(current.state==='running')await writeFile(path.join(store.directory,'cancelar'),'cancelar','utf8');
          json(response,200,await snapshot());
        }finally{starting=false;}
        return;
      }
      const isZip=route===`${API_PREFIX}/zip`,isFile=route.startsWith(`${API_PREFIX}/file/`);
      if(!isZip&&!isFile){json(response,404,{error:'Ruta de reportes no disponible',code:'not_found'});return;}
      if(method!=='GET'){methodNotAllowed(response,'GET');return;}
      let jobId:string|undefined;
      if(isFile){
        const raw=route.slice(`${API_PREFIX}/file/`.length);
        try{jobId=decodeURIComponent(raw);}catch{json(response,404,{error:'Ruta de reportes no disponible',code:'not_found'});return;}
        if(!raw||!jobId||raw.includes('/')||jobId.includes('/')||jobId.includes('\\')||jobId==='.'||jobId==='..'){json(response,404,{error:'Ruta de reportes no disponible',code:'not_found'});return;}
      }
      if(starting){json(response,409,{error:'El nuevo lote se está preparando',code:'conflict'});return;}readers++;
      try{
        const batch=await store.read();if(!batch||url.searchParams.get('batch')!==batch.id){json(response,409,{error:'El lote cambió; actualiza la lista de reportes',code:'conflict'});return;}
        if(isZip){
          const files=[];for(const job of batch.jobs.filter(j=>j.state==='saved')){const saved=await store.file(job.id);files.push({...saved,name:saved.metadata.name,bytes:saved.metadata.bytes});}
          if(!files.length)throw new HttpError(404,'No hay archivos guardados para descargar','not_found');
          response.setHeader('Content-Type','application/zip');response.setHeader('Content-Disposition',`attachment; filename="reportes_historicos_${batch.createdAt}.zip"`);
          await streamReportZip(response,files);
        }else{
          const saved=await store.file(jobId!);
          response.setHeader('Content-Type','text/markdown; charset=utf-8');response.setHeader('Content-Length',saved.metadata.bytes);response.setHeader('Content-Disposition',`attachment; filename="${saved.metadata.name}"`);
          await pipeline(createReadStream(saved.file),response);
        }
      }finally{readers--;}
      return;
    }catch(error){
      if(response.headersSent){response.destroy(error instanceof Error?error:undefined);return;}
      if(error instanceof ReportConfigError)json(response,400,{error:error.message,code:'invalid_config',issues:error.issues});
      else if(error instanceof HttpError)json(response,error.status,{error:error.message,code:error.code,...(error.issues?{issues:error.issues}:{})});
      else json(response,500,{error:'No se pudo acceder a los reportes',code:'internal_error'});
    }
  };
  return {handler,store,close:async()=>{closed=true;if(task)await task.stop();await store.interrupt();}};
}
export function historicalReportsPlugin():Plugin{
  return {name:'historical-reports-storage',
    configureServer(server){const api=createHistoricalApi(server.config.root);server.middlewares.use(api.handler);server.httpServer?.once('close',()=>{void api.close();});},
    configurePreviewServer(server){const api=createHistoricalApi(server.config.root);server.middlewares.use(api.handler);server.httpServer.once('close',()=>{void api.close();});},
  };
}
