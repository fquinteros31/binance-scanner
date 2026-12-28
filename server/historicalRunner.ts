import { open,rename,stat,access } from 'node:fs/promises';
import path from 'node:path';
import { MarkdownSizeWriter,historicalFileByteLimit,reportPartLabel } from '../src/historical/markdownSize';
import { historicalFileInfo,streamHistoricalJob } from '../src/historical/reporter';
import { marketClient } from '../src/services/market';
import { atomicJson,readBatch } from './historicalStore';

export async function runReportBatch(directory:string,byteLimit=historicalFileByteLimit){
  const batch=await readBatch(directory);if(!batch)throw new Error('No existe el lote de reportes');
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,queue=Promise.resolve();
  const persist=()=>{
    batch.updatedAt=Date.now();const snapshot=JSON.parse(JSON.stringify(batch));
    queue=queue.catch(()=>{}).then(()=>atomicJson(path.join(directory,'estado.json'),snapshot));return queue;
  };
  const update=()=>{if(timer)return;timer=setTimeout(()=>{timer=undefined;void persist().catch(error=>controller.abort(error));},1000);};
  const cancellation=setInterval(()=>{void access(path.join(directory,'cancelar')).then(()=>controller.abort(new Error('Generación cancelada'))).catch(()=>{});},500);
  const checkCancel=async()=>{if(await access(path.join(directory,'cancelar')).then(()=>true,()=>false))controller.abort();controller.signal.throwIfAborted();};
  try{
    await checkCancel();
    const allowed=await marketClient.symbols(controller.signal);
    for(const planned of [...batch.plan]){
      await checkCancel();const job=batch.jobs.find(j=>j.id===planned.id)!;
      job.generationPending=true;job.state='running';batch.progress.message=`Generando ${job.title}`;await persist();
      let output:Awaited<ReturnType<typeof open>>|undefined;
      let activeJob=job,activePlan=planned,temporary='',finalPath='',firstWrite=true;
      let partSymbols=new Set<string>();
      const assetStates=new Map(job.assets.map(asset=>[asset.symbol,{...asset}]));
      const rememberSymbols=(text:string)=>{for(const match of text.matchAll(/^## \[([^\]]+)\]/gm))if(assetStates.has(match[1]))partSymbols.add(match[1]);};
      try{
        const assets=planned.assets.filter(symbol=>allowed.has(symbol));
        if(!assets.length||(!batch.config.allAssets&&assets.length!==planned.assets.length))throw new Error(`No disponibles en Binance Spot: ${planned.assets.filter(symbol=>!allowed.has(symbol)).join(', ')}`);
        const writer=new MarkdownSizeWriter({
          open:async(index,header)=>{
            await checkCancel();partSymbols=new Set();rememberSymbols(header);
            const file=historicalFileInfo(planned.part,batch.createdAt,reportPartLabel(index));
            if(index===1){activePlan=planned;activePlan.file=file;activeJob=job;}
            else{
              activePlan={...planned,id:`${planned.id}-parte-${reportPartLabel(index)}`,file};
              activeJob={id:activePlan.id,title:file.title,start:file.start,end:file.end,state:'running',assets:[]};
              batch.plan.splice(batch.plan.indexOf(planned)+index-1,0,activePlan);
              batch.jobs.splice(batch.jobs.indexOf(job)+index-1,0,activeJob);
            }
            activeJob.title=file.title;activeJob.state='running';
            finalPath=path.join(directory,file.name);temporary=`${finalPath}.parcial`;
            await persist();output=await open(temporary,'wx');await output.writeFile(header,'utf8');
          },
          write:async text=>{await checkCancel();rememberSymbols(text);await output!.writeFile(text,'utf8');},
          close:async()=>{
            await checkCancel();await output!.sync();await output!.close();output=undefined;
            activeJob.assets=[...partSymbols].map(symbol=>({...assetStates.get(symbol)!,state:'processed' as const}));
            await persist(); // The journal can recover a crash between rename and publication.
            await rename(temporary,finalPath);
            activeJob.file={...activePlan.file,bytes:(await stat(finalPath)).size};activeJob.state='saved';
            activeJob.assets.forEach(asset=>{asset.state='saved';});
            batch.progress.message=`Guardado: ${activePlan.file.name}`;await persist();
          },
        },byteLimit);
        await streamHistoricalJob({...planned,assets},batch.catalog,batch.createdAt,controller.signal,{
          write:async chunk=>{if(firstWrite){firstWrite=false;await writer.start(chunk);}else await writer.append(chunk);},
          asset:async(symbol,state,warning)=>{
            const asset=assetStates.get(symbol)!;asset.state=state;asset.warning=warning;
            if(activeJob.state==='running')activeJob.assets=[...new Set([...partSymbols,symbol])].map(value=>({...assetStates.get(value)!}));
            for(const completed of batch.jobs)if(completed.id===planned.id||completed.id.startsWith(planned.id+'-parte-')){
              const saved=completed.assets.find(value=>value.symbol===symbol);if(saved)saved.warning=warning;
            }
            batch.progress.message=`${symbol} · ${state==='running'?'consultando y generando':'contenido procesado'}`;
            if(state==='processed')batch.progress.done++;await persist();
          },
          progress:message=>{batch.progress.message=message;update();},
        });
        await writer.finish();job.generationPending=false;await persist();
      }catch(error){
        if(output)await output.close().catch(()=>{});
        if(activeJob.state!=='saved'){
          activeJob.state=controller.signal.aborted?'cancelled':'error';activeJob.error=error instanceof Error?error.message:String(error);
          for(const asset of activeJob.assets)if(asset.state!=='saved')asset.state=activeJob.state;
        }else job.error=error instanceof Error?error.message:String(error);
        await persist();if(controller.signal.aborted)throw error;
      }finally{marketClient.releaseHistoryData();}
    }
    batch.state=batch.jobs.some(j=>j.state==='error'||!!j.error)?'completed_with_errors':'completed';
    batch.progress.message=batch.state==='completed'?'Reporte generado correctamente':'Lote terminado con errores; los archivos guardados están disponibles';
  }catch(error){
    batch.state=controller.signal.aborted?'cancelled':'error';batch.error=error instanceof Error?error.message:String(error);
    batch.progress.message=controller.signal.aborted?'Generación cancelada; se conservan los archivos guardados':batch.error;
    for(const job of batch.jobs)if(job.state==='pending'||job.state==='running'){
      job.state=controller.signal.aborted?'cancelled':'error';job.error=batch.error;
      for(const asset of job.assets)if(asset.state!=='saved')asset.state=job.state;
    }
  }finally{
    clearInterval(cancellation);if(timer)clearTimeout(timer);
    await persist();
  }
  return batch;
}
