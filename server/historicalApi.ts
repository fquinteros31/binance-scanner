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
import { acquireStorageOwnership,releaseStorageOwnership,LOCKED_MESSAGE,type StorageOwnership } from './storageLock';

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
  const worker=new Worker(path.join(root,'scripts/report-worker.mjs'),{workerData:{directory}});let error:Error|undefined,markExited!:()=>void;
  const exited=new Promise<void>(resolve=>{markExited=resolve;});
  worker.once('error',cause=>{error=cause;});worker.once('exit',code=>{exit(error??(code?new Error(`La tarea terminó inesperadamente (${code})`):undefined));markExited();});
  return {stop:async()=>{await worker.terminate();await exited;}};
};}
async function body(request:IncomingMessage):Promise<unknown>{
  let size=0;const chunks:Buffer[]=[];
  for await(const chunk of request){size+=chunk.length;if(size>1048576)throw new HttpError(413,'Configuración demasiado grande','payload_too_large');chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;}
  catch{throw new HttpError(400,'La configuración no es un JSON válido','invalid_config');}
}
export function createHistoricalApi(root:string,launch:Launch=launchWorker(root)){
  const store=new HistoricalStore(root);let initializationError:unknown,ownership:StorageOwnership|undefined,owned=false,ownershipAttempt:Promise<boolean>|undefined;
  let task:Task|undefined,finishing:Promise<void>|undefined,starting=false,readers=0,closed=false,closePromise:Promise<void>|undefined;
  const attemptOwnership=():Promise<boolean>=>{
    if(owned)return Promise.resolve(true);
    if(ownershipAttempt)return ownershipAttempt;
    ownershipAttempt=(async()=>{
      const acquired=await acquireStorageOwnership(root);
      if(!acquired)return false;
      ownership=acquired;owned=true;
      try{await store.recover();await store.interrupt();}
      catch(error){initializationError=error;}
      return true;
    })().finally(()=>{ownershipAttempt=undefined;});
    return ownershipAttempt;
  };
  const ready=attemptOwnership().catch(error=>{initializationError=error;});
  const snapshot=async()=>{let batch=await store.read();if(batch?.state==='running'&&!task&&!finishing&&!starting)batch=await store.interrupt();return {directory:PUBLIC_DIRECTORY,batch:publicBatch(batch)};};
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
      await ready;
      if(!await attemptOwnership()){json(response,423,{error:LOCKED_MESSAGE,code:'storage_locked'});return;}
      if(initializationError){
        const message=initializationError instanceof Error?initializationError.message:'';
        const manual=/recuperación manual/.test(message);
        throw new HttpError(500,manual?message:'No se pudo acceder a los reportes','recovery_required');
      }
      if(closed)throw new HttpError(503,'La aplicación se está cerrando','unavailable');
      if(route===API_PREFIX){
        if(method!=='GET'){methodNotAllowed(response,'GET');return;}
        json(response,200,await snapshot());return;
      }
      if(route===`${API_PREFIX}/start`){
        if(method!=='POST'){methodNotAllowed(response,'POST');return;}
        storageHeader(request);
        if(starting){json(response,409,{error:'El nuevo lote se está preparando',code:'conflict'});return;}
        starting=true;
        let beganId:string|undefined;
        try{
          const raw=await body(request);
          const expected=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as {expectedBatchId?:unknown}).expectedBatchId:undefined;
          if(expected!==null&&(typeof expected!=='string'||!expected))throw new HttpError(400,'Indica el lote esperado para iniciar la generación','invalid_config',[{field:'expectedBatchId',message:'expectedBatchId debe ser null (primer lote) o el ID del lote actual'}]);
          const {config,catalog,warnings}=parseReportRequest(raw);
          if(task||finishing||readers){json(response,409,{error:'Espera a que termine la generación o descarga actual; puedes cancelar el lote en curso',code:'conflict'});return;}
          const current=await store.read();
          if((current?.id??null)!==expected){json(response,409,{error:'El lote cambió; actualiza la lista de reportes antes de reemplazarlo',code:'stale_batch',...(current?{batch:publicBatch(current)}:{})});return;}
          const now=Date.now(),plan=persistentReportPlan(config,catalog,now);
          const batch=await store.begin(config,catalog,plan,now);beganId=batch.id;
          // La salida del worker y su interrupt(expectedId) se serializan antes de permitir otro inicio.
          task=launch(store.directory,error=>{
            const expectedId=batch.id;
            finishing=(async()=>{
              try{await store.interrupt(error?.message??'La tarea se interrumpió antes de guardar todos los archivos',expectedId);}
              catch{/* La siguiente lectura vuelve a intentar la recuperación. */}
              finally{task=undefined;finishing=undefined;}
            })();
          });
          json(response,202,{...await snapshot(),...(warnings.length?{warnings}:{})});
        }catch(error){if(beganId)await store.interrupt(error instanceof Error?error.message:'No se pudo iniciar la tarea',beganId);throw error;}finally{starting=false;}
        return;
      }
      if(route===`${API_PREFIX}/cancel`){
        if(method!=='POST'){methodNotAllowed(response,'POST');return;}
        storageHeader(request);
        if(starting||finishing){json(response,409,{error:'El nuevo lote se está preparando',code:'conflict'});return;}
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
          const files=[];for(const job of batch.jobs.filter(j=>j.state==='saved')){const saved=await store.resolveSavedFile(batch,job);files.push({...saved,name:saved.metadata.name,bytes:saved.metadata.bytes});}
          if(!files.length)throw new HttpError(404,'No hay archivos guardados para descargar','not_found');
          response.setHeader('Content-Type','application/zip');response.setHeader('Content-Disposition',`attachment; filename="reportes_historicos_${batch.createdAt}.zip"`);
          await streamReportZip(response,files);
        }else{
          const saved=await store.resolveSavedFile(batch,batch.jobs.find(j=>j.id===jobId));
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
  const close=()=>{
    if(closePromise)return closePromise;
    closePromise=(async()=>{
      closed=true;
      await ready.catch(()=>{});
      if(!owned)return;
      if(task){try{await task.stop();}catch{/* el worker ya terminó */}}
      while(finishing)await finishing;
      await new Promise<void>(resolve=>setImmediate(resolve));
      while(finishing)await finishing;
      try{await store.interrupt();}catch{/* el estado queda para la próxima apertura */}
      if(ownership){await releaseStorageOwnership(ownership);ownership=undefined;owned=false;}
    })();
    return closePromise;
  };
  return {handler,store,close};
}
export function historicalReportsPlugin():Plugin{
  return {name:'historical-reports-storage',
    configureServer(server){const api=createHistoricalApi(server.config.root);server.middlewares.use(api.handler);server.httpServer?.once('close',()=>{void api.close();});},
    configurePreviewServer(server){const api=createHistoricalApi(server.config.root);server.middlewares.use(api.handler);server.httpServer.once('close',()=>{void api.close();});},
  };
}
