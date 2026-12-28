import type { HistoricalConfig,HistoricalProgress } from './types';
export type ReportState='pending'|'running'|'processed'|'saved'|'error'|'cancelled'|'interrupted';
export type StoredReportFile={name:string;title:string;start:string;end:string;generatedAt?:number;bytes:number};
export type StoredReportJob={generationPending?:boolean;id:string;title:string;start:string;end:string;state:ReportState;error?:string;file?:StoredReportFile;assets:{symbol:string;state:ReportState;warning?:string}[]};
export type StoredReportBatch={format:'binance-historical-batch-v1';id:string;createdAt:number;updatedAt:number;state:'running'|'completed'|'completed_with_errors'|'cancelled'|'interrupted'|'error';jobs:StoredReportJob[];progress:HistoricalProgress;error?:string;config:HistoricalConfig};
export type ReportStorageSnapshot={directory:string;batch:StoredReportBatch|null};
export const reportStateLabels:Record<ReportState,string>={pending:'Pendiente',running:'Generando',processed:'Procesado · archivo pendiente',saved:'✓ Guardado',error:'✗ Error',cancelled:'Cancelado',interrupted:'Interrumpido'};
