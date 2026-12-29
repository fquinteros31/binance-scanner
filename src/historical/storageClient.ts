import type { Catalog } from '../bstocks/catalog';
import type { HistoricalConfig } from './types';
import type { ReportStorageSnapshot } from './storageTypes';

export type ReportStartPayload = { config: HistoricalConfig; catalog: Catalog; expectedBatchId: string | null };
export type ReportCancelPayload = { batchId: string };
export class ReportStorageError extends Error {
  status: number; code?: string; issues?: Array<{ field: string; message: string }>;
  constructor(status: number, code: string | undefined, message: string, issues?: Array<{ field: string; message: string }>) {
    super(message); this.name = 'ReportStorageError'; this.status = status; this.code = code; this.issues = issues;
  }
}

export async function reportStorage(action: '' | 'start' | 'cancel' = '', payload?: ReportStartPayload | ReportCancelPayload, signal?: AbortSignal): Promise<ReportStorageSnapshot> {
  const response = await fetch(`/api/historical-reports${action ? `/${action}` : ''}`, { method: action ? 'POST' : 'GET', cache: 'no-store', signal, headers: action ? { 'Content-Type': 'application/json', 'X-Report-Storage': '1' } : undefined, body: payload ? JSON.stringify(payload) : undefined });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Guardar en carpeta requiere el servidor local. Inicia la aplicación con npm run dev, npm start o npm run preview.');
  const result = await response.json();
  if (!response.ok) throw new ReportStorageError(response.status, typeof result.code === 'string' ? result.code : undefined, result.error ?? 'No se pudo acceder a la carpeta de reportes', Array.isArray(result.issues) ? result.issues : undefined);
  return result;
}
export const reportDownloadUrl = (batch: string, id?: string) => `/api/historical-reports/${id ? `file/${encodeURIComponent(id)}` : 'zip'}?batch=${encodeURIComponent(batch)}`;
