import type { HistoricalConfig,HistoricalProgress } from './types';
export type ReportState='pending'|'running'|'processed'|'saved'|'error'|'cancelled'|'interrupted'|'omitted';
export type ReportFailureKind='cancelled'|'disk'|'provider';
export type StoredReportFile={name:string;title:string;start:string;end:string;generatedAt?:number;bytes:number};
export type StoredReportJob={generationPending?:boolean;id:string;title:string;start:string;end:string;state:ReportState;error?:string;failureKind?:ReportFailureKind;file?:StoredReportFile;assets:{symbol:string;state:ReportState;warning?:string;reason?:string}[]};
export type StoredReportBatch={format:'binance-historical-batch-v1';id:string;createdAt:number;updatedAt:number;state:'running'|'completed'|'completed_with_errors'|'cancelled'|'interrupted'|'error';jobs:StoredReportJob[];progress:HistoricalProgress;error?:string;failureKind?:ReportFailureKind;config:HistoricalConfig};
export type ReportStorageSnapshot={directory:string;batch:StoredReportBatch|null};
export const reportStateLabels:Record<ReportState,string>={pending:'Pendiente',running:'Generando',processed:'Procesado · archivo pendiente',saved:'✓ Guardado',error:'✗ Error',cancelled:'Cancelado',interrupted:'Interrumpido',omitted:'Omitido'};
// Compatible con lotes v1: processed/omitted/failed/savedFiles son opcionales y se derivan si faltan.
export function reportProgressDetail(progress:HistoricalProgress,running:boolean,savedFilesFallback=0):string{
  if(!(progress.total>0))return '';
  const omitted=progress.omitted??0,failed=progress.failed??0;
  const processed=progress.processed??Math.max(0,progress.done-omitted-failed);
  const savedFiles=progress.savedFiles??savedFilesFallback;
  return `${progress.done}/${progress.total} ${running?'activos':'resueltos'} · ${processed} procesados · ${omitted} omitidos${failed>0?` · ${failed} fallidos`:''} · ${savedFiles} ${savedFiles===1?'archivo guardado':'archivos guardados'}`;
}
