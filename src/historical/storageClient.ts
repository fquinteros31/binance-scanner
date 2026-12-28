import type { Catalog } from '../bstocks/catalog';
import type { HistoricalConfig } from './types';
import type { ReportStorageSnapshot } from './storageTypes';

export async function reportStorage(action:''|'start'|'cancel'='',payload?:{config:HistoricalConfig;catalog:Catalog},signal?:AbortSignal):Promise<ReportStorageSnapshot>{
  const response=await fetch(`/api/historical-reports${action?`/${action}`:''}`,{method:action?'POST':'GET',cache:'no-store',signal,headers:action?{'Content-Type':'application/json','X-Report-Storage':'1'}:undefined,body:payload?JSON.stringify(payload):undefined});
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('El guardado en carpeta requiere iniciar esta aplicación con npm run dev, npm start o npm run preview');
  const result=await response.json();if(!response.ok)throw new Error(result.error??'No se pudo acceder a la carpeta de reportes');return result;
}
export const reportDownloadUrl=(batch:string,id?:string)=>`/api/historical-reports/${id?`file/${encodeURIComponent(id)}`:'zip'}?batch=${encodeURIComponent(batch)}`;
