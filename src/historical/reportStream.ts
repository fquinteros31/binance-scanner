import { MarkdownSizeWriter,reportPartLabel } from './markdownSize';
import type { Catalog } from '../bstocks/catalog';
import type { GeneratedHistoricalFile,HistoricalConfig,HistoricalProgress } from './types';
import { marketClient } from '../services/market';
import { historicalFileInfo,reportParts,requestedAssets,selectedDates,type Part,type PersistentReportJob } from './reportPlan';
import { SharedHistory,collect,spotQuotes,type Collected,type SpotQuote } from './reportData';
import { buildReportMarkdown } from './reportMarkdown';

async function physicalFiles(part:Part,assets:string[],catalog:Catalog,data:Map<string,Collected>,now:number,quotes:Map<string,SpotQuote>){
  const files:GeneratedHistoricalFile[]=[];let content='',index=0;
  const writer=new MarkdownSizeWriter({open:async(number,header)=>{index=number;content=header;},write:async text=>{content+=text;},close:async()=>{files.push({...historicalFileInfo(part,now,reportPartLabel(index)),content});}});
  await writer.start(buildReportMarkdown(part,assets,catalog,data,now,quotes,'header'));
  await writer.append(buildReportMarkdown(part,assets,catalog,data,now,quotes,'sections')+'\n');
  await writer.finish();return files;
}
export async function generateHistoricalReports(config:HistoricalConfig,catalog:Catalog,onProgress:(p:HistoricalProgress)=>void,signal:AbortSignal):Promise<GeneratedHistoricalFile[]>{if(!config.types.length)throw new Error('Selecciona al menos un tipo de reporte');const generatedAt=Date.now(),plan=reportParts(config,generatedAt),allowed=await marketClient.symbols(signal),requested=plan.map(part=>({part,symbols:part.assetGroup??(part.symbol?[part.symbol]:requestedAssets(part.type,config,catalog))}));if(!config.allAssets){const unavailable=[...new Set(requested.flatMap(j=>j.symbols).filter(s=>!allowed.has(s)))];if(unavailable.length)throw new Error(`No disponibles en Binance Spot: ${unavailable.join(', ')}`);}const jobs=requested.map(({part,symbols})=>({part,assets:symbols.filter(s=>allowed.has(s))}));if(jobs.some(j=>!j.assets.length))throw new Error('No hay activos Spot válidos para uno de los reportes');if(!jobs.length)throw new Error('No hay fechas que coincidan con los filtros de días');const total=jobs.reduce((n,j)=>n+j.assets.length,0);let done=0,requests=0;onProgress({done,total,message:'Verificando símbolos en Binance…'});const source=new SharedHistory(generatedAt,signal,()=>{requests++;onProgress({done,total,message:`Consultando Binance · solicitud ${requests}`});}),files:GeneratedHistoricalFile[]=[];for(const job of jobs){const data=new Map<string,Collected>(),queue=[...job.assets];const workers=Array.from({length:2},async()=>{while(queue.length){const symbol=queue.shift()!;onProgress({done,total,message:`Procesando ${symbol} · ${requests} solicitudes nuevas`});data.set(symbol,await collect(job.part.type,symbol,job.part,source));done++;onProgress({done,total,message:`Procesado ${symbol} (${done}/${total}) · ${requests} solicitudes nuevas`});}});await Promise.all(workers);const quotes=job.part.type==='bstocks_summary'?new Map<string,SpotQuote>():await spotQuotes(job.assets,signal);files.push(...await physicalFiles(job.part,job.assets,catalog,data,generatedAt,quotes));}return files;}
export async function streamHistoricalJob(job:PersistentReportJob,catalog:Catalog,now:number,signal:AbortSignal,sink:{write:(chunk:string)=>Promise<void>;asset:(symbol:string,state:'running'|'processed',warning?:string)=>Promise<void>;progress:(message:string)=>void}){
  await sink.write(buildReportMarkdown(job.part,job.assets,catalog,new Map(),now,new Map(),'header'));
  for(const symbol of job.assets){
    signal.throwIfAborted();await sink.asset(symbol,'running');
    try{
      let warning:string|undefined;
      // Summary/minute reports keep their shared ranges; seconds are released each day.
      const units=(job.part.type==='bstocks'||job.part.type==='bstocks_opening')&&job.part.rollingStart===undefined
        ?selectedDates(job.part).map(date=>({...job.part,start:date,end:date})):[job.part];
      const quotes=job.part.type==='bstocks_summary'?new Map<string,SpotQuote>():await spotQuotes([symbol],signal);
      for(const part of units){
        signal.throwIfAborted();
        const source=new SharedHistory(now,signal,()=>sink.progress(`Consultando Binance · ${symbol} · ${part.start}`));
        const data=await collect(part.type,symbol,part,source),datasets=[...data.minutes,...data.seconds];
        const notice=datasets.some(d=>d.errors.length)?'Errores de Binance; revisar cobertura':datasets.some(d=>d.bars.length<d.expected||d.invalidLocal)?'Datos faltantes; revisar cobertura':datasets.some(d=>d.ongoing)?'Período en curso; datos parciales':undefined;
        warning=warning??notice;
        if(datasets.some(d=>d.errors.length)&&!datasets.some(d=>d.bars.length))throw new Error(datasets.flatMap(d=>d.errors).join('; '));
        signal.throwIfAborted();
        await sink.write(buildReportMarkdown(part,[symbol],catalog,new Map([[symbol,data]]),now,quotes,'sections')+'\n');
        marketClient.releaseHistoryData(symbol,'1s');
      }
      await sink.asset(symbol,'processed',warning);
    }finally{marketClient.releaseHistoryData(symbol,'1s');}
  }
}
