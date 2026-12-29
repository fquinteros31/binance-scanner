import { mkdir,readFile,readdir,writeFile,rename,rm,lstat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Catalog } from '../src/bstocks/catalog';
import type { PersistentReportJob } from '../src/historical/reporter';
import type { StoredReportBatch, StoredReportJob } from '../src/historical/storageTypes';
import type { HistoricalConfig } from '../src/historical/types';

export type BatchDocument=StoredReportBatch&{catalog:Catalog;plan:PersistentReportJob[]};
export const format='binance-historical-batch-v1' as const;
export async function atomicJson(file:string,value:unknown){
  const temporary=`${file}.${randomUUID()}.tmp`;
  try{
    await writeFile(temporary,JSON.stringify(value,null,2),'utf8');
    // Windows can briefly lock the destination while the status endpoint reads it.
    // Keep the previous valid journal until the atomic replacement succeeds.
    const deadline=Date.now()+5000;
    for(let attempt=0;;attempt++){
      try{await rename(temporary,file);break;}
      catch(error){
        if(!['EPERM','EACCES','EBUSY'].includes((error as NodeJS.ErrnoException).code??'')||Date.now()>=deadline)throw error;
        await new Promise(resolve=>setTimeout(resolve,Math.min(25*(attempt+1),200)));
      }
    }
  }finally{await rm(temporary,{force:true});}
}
export async function readBatch(directory:string):Promise<BatchDocument|null>{
  try{const value=JSON.parse(await readFile(path.join(directory,'estado.json'),'utf8'));if(value.format!==format||!Array.isArray(value.jobs))throw new Error('La carpeta de reportes no tiene un estado válido');return value;}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}
}
export function publicBatch(document:BatchDocument|null):StoredReportBatch|null{
  if(!document)return null;
  const {catalog,plan,...batch}=document;return batch;
}
async function ordinaryDirectory(directory:string){
  try{const info=await lstat(directory);if(info.isSymbolicLink()||!info.isDirectory())throw new Error('La carpeta de reportes debe ser un directorio local de la aplicación');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
}
export class HistoricalStore{
  readonly root:string;readonly directory:string;
  constructor(workspace:string){this.root=path.resolve(workspace,'reportes_historicos');this.directory=path.join(this.root,'actual');}
  async read(){await ordinaryDirectory(this.root);await ordinaryDirectory(this.directory);return readBatch(this.directory);}
  // Recuperación determinista de un reemplazo interrumpido entre renombres.
  // Solo toca directorios con el patrón exacto de staging/respaldo propio.
  async recover(){
    await mkdir(this.root,{recursive:true});
    const uuidDir=/^\.(?:nuevo|anterior)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const entries=await readdir(this.root,{withFileTypes:true});
    const own:string[]=[];
    for(const entry of entries){
      if(!uuidDir.test(entry.name))continue;
      const full=path.join(this.root,entry.name),info=await lstat(full).catch(()=>null);
      if(info&&!info.isSymbolicLink()&&info.isDirectory())own.push(full);
    }
    const actual=await lstat(this.directory).catch(error=>{if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;});
    if(actual){
      if(actual.isSymbolicLink()||!actual.isDirectory())throw new Error('La carpeta de reportes debe ser un directorio local de la aplicación');
      let committed=false;try{committed=!!(await readBatch(this.directory));}catch{committed=false;}
      // Si el lote actual es válido, los renombres propios pendientes de limpieza ya no son ambiguos.
      if(committed)for(const full of own)await rm(full,{recursive:true,force:true});
      return;
    }
    const anterior=own.filter(full=>path.basename(full).startsWith('.anterior-'));
    if(!anterior.length){
      // Solo pueden quedar staging .nuevo-* de un primer inicio que nunca llegó a publicar.
      for(const full of own)await rm(full,{recursive:true,force:true});
      return;
    }
    const valid:string[]=[];
    for(const full of anterior){try{if(await readBatch(full))valid.push(full);}catch{/* respaldo dañado: no se usa */}}
    if(anterior.length===1&&valid.length===1){
      await rename(valid[0],this.directory);
      for(const full of own)if(path.basename(full).startsWith('.nuevo-'))await rm(full,{recursive:true,force:true});
      return;
    }
    throw new Error('La carpeta de reportes requiere recuperación manual: hay respaldos .anterior- ambiguos o dañados y no se modificó ningún archivo');
  }
  async begin(config:HistoricalConfig,catalog:Catalog,plan:PersistentReportJob[],now=Date.now()){
    await this.read();await mkdir(this.root,{recursive:true});
    const current=await lstat(this.directory).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(current&&!await this.read())throw new Error('No se reemplazará una carpeta que no contiene un lote de la aplicación');
    const id=randomUUID(),staging=path.join(this.root,`.nuevo-${id}`),previous=path.join(this.root,`.anterior-${id}`);
    const batch:BatchDocument={format,id,createdAt:now,updatedAt:now,state:'running',config,catalog,plan,progress:{done:0,total:plan.reduce((n,j)=>n+new Set(j.assets).size,0),processed:0,omitted:0,failed:0,savedFiles:0,message:'Preparando reportes…'},jobs:plan.map(job=>({id:job.id,title:job.file.title,start:job.file.start,end:job.file.end,state:'pending',assets:job.assets.map(symbol=>({symbol,state:'pending'}))}))};
    await mkdir(staging);await atomicJson(path.join(staging,'estado.json'),batch);
    if(current)await rename(this.directory,previous);
    try{await rename(staging,this.directory);}catch(error){if(current)await rename(previous,this.directory);throw error;}
    // These UUID directories are created here, inside the resolved application output root.
    if(path.dirname(previous)!==this.root||!path.basename(previous).startsWith('.anterior-'))throw new Error('Ruta de limpieza inválida');
    await rm(previous,{recursive:true,force:true});
    return batch;
  }
  async interrupt(message='La aplicación se cerró antes de terminar este lote',expectedId?:string){
    const batch=await this.read();if(!batch||batch.state!=='running'||(expectedId&&batch.id!==expectedId))return batch;
    // A crash may happen after the atomic file rename but before the journal update.
    for(const job of batch.jobs)if(job.state==='running'){
      const planned=batch.plan.find(value=>value.id===job.id);
      if(!planned||path.basename(planned.file.name)!==planned.file.name)continue;
      const info=await lstat(path.join(this.directory,planned.file.name)).catch(()=>null);
      if(info?.isFile()&&!info.isSymbolicLink()&&info.size>0){
        job.file={...planned.file,bytes:info.size};job.state='saved';
        for(const asset of job.assets)asset.state=asset.state==='processed'?'saved':asset.state==='saved'?'saved':asset.state==='omitted'?'omitted':'interrupted';
      }
    }
    batch.state='interrupted';batch.error=message;batch.updatedAt=Date.now();batch.progress.message=message;
    for(const job of batch.jobs)if(job.state==='running'||job.state==='pending'){
      job.state='interrupted';for(const asset of job.assets)if(asset.state!=='saved'&&asset.state!=='error'&&asset.state!=='omitted')asset.state='interrupted';
    }
    if(batch.jobs.every(job=>job.state==='saved'&&!job.generationPending)){batch.state='completed';batch.error=undefined;batch.progress.message='Archivos guardados recuperados correctamente';}
    await atomicJson(path.join(this.directory,'estado.json'),batch);return batch;
  }
  async resolveSavedFile(batch:BatchDocument|null|undefined,job:StoredReportJob|undefined){
    if(!batch||!job||!batch.jobs.includes(job)||job.state!=='saved'||!job.file||path.basename(job.file.name)!==job.file.name||!job.file.name.endsWith('.md'))throw new Error('El archivo no está guardado');
    const file=path.join(this.directory,job.file.name),info=await lstat(file);
    if(info.isSymbolicLink()||!info.isFile()||info.size!==job.file.bytes)throw new Error('El archivo guardado no está disponible o cambió de tamaño');
    return {file,metadata:job.file};
  }
  async file(jobId:string){
    const batch=await this.read();
    return this.resolveSavedFile(batch,batch?.jobs.find(j=>j.id===jobId));
  }
}
