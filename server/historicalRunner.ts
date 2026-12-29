import { access, open, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { MarkdownSizeWriter, historicalFileByteLimit, reportPartLabel } from '../src/historical/markdownSize';
import { historicalFileInfo, streamHistoricalJob } from '../src/historical/reporter';
import { marketClient } from '../src/services/market';
import { atomicJson, readBatch } from './historicalStore';
import type { ReportState, StoredReportJob } from '../src/historical/storageTypes';

type FailureKind = 'cancelled' | 'disk' | 'provider';
type UnitState = 'pending' | 'processed' | 'omitted' | 'failed' | 'cancelled';
type WorkUnit = { jobId: string; symbol: string; state: UnitState };
type JobAsset = StoredReportJob['assets'][number];

class ReportRunError extends Error {
  readonly kind: FailureKind;
  constructor(message: string, kind: FailureKind, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ReportRunError';
    this.kind = kind;
  }
}
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const asDiskError = (error: unknown, prefix: string) => error instanceof ReportRunError
  ? error
  : new ReportRunError(`${prefix}: ${messageOf(error)}`, 'disk', { cause: error });
const failureKind = (error: unknown): FailureKind => error instanceof ReportRunError ? error.kind : 'provider';

export async function runReportBatch(directory: string, byteLimit = historicalFileByteLimit) {
  const batch = await readBatch(directory);
  if (!batch) throw new Error('No existe el lote de reportes');
  const originalPlan = [...batch.plan];
  // Una unidad de trabajo es (trabajo lógico original, símbolo). Las partes por byte no suman unidades nuevas.
  const work = new Map<string, WorkUnit>();
  for (const planned of originalPlan) {
    for (const symbol of new Set(planned.assets)) work.set(`${planned.id}:${symbol}`, { jobId: planned.id, symbol, state: 'pending' });
  }
  const counts = () => {
    let processed = 0, omitted = 0, failed = 0;
    for (const unit of work.values()) {
      if (unit.state === 'processed') processed++;
      else if (unit.state === 'omitted') omitted++;
      else if (unit.state === 'failed') failed++;
    }
    return { processed, omitted, failed, done: processed + omitted + failed };
  };
  const refreshProgress = () => {
    const current = counts();
    batch.progress = {
      ...batch.progress,
      total: work.size,
      done: current.done,
      processed: current.processed,
      omitted: current.omitted,
      failed: current.failed,
      savedFiles: batch.jobs.filter(job => job.state === 'saved' && !!job.file).length,
    };
  };
  refreshProgress();

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined, queue = Promise.resolve();
  const persist = () => {
    if (timer) { clearTimeout(timer); timer = undefined; }
    refreshProgress();
    batch.updatedAt = Date.now();
    const snapshot = JSON.parse(JSON.stringify(batch));
    queue = queue.catch(() => {}).then(() => atomicJson(path.join(directory, 'estado.json'), snapshot)).catch(error => {
      throw asDiskError(error, 'No se pudo guardar el estado del lote');
    });
    return queue;
  };
  const update = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void persist().catch(error => { if (!controller.signal.aborted) controller.abort(error); });
    }, 1000);
  };
  const cancel = () => {
    if (!controller.signal.aborted) controller.abort(new ReportRunError('Generación cancelada', 'cancelled'));
  };
  const cancellation = setInterval(() => { void access(path.join(directory, 'cancelar')).then(cancel, () => {}); }, 500);
  const checkCancel = async () => {
    if (await access(path.join(directory, 'cancelar')).then(() => true, () => false)) cancel();
    controller.signal.throwIfAborted();
  };
  const disk = async <T>(prefix: string, operation: () => Promise<T>): Promise<T> => {
    try { return await operation(); } catch (error) { throw asDiskError(error, prefix); }
  };

  try {
    await checkCancel();
    const allowed = await marketClient.symbols(controller.signal);
    for (const planned of originalPlan) {
      await checkCancel();
      const job = batch.jobs.find(value => value.id === planned.id)!;
      job.generationPending = true; job.state = 'running'; job.error = undefined; job.failureKind = undefined;
      batch.progress.message = `Generando ${job.title}`;
      let output: Awaited<ReturnType<typeof open>> | undefined;
      let activeJob = job, activePlan = planned, temporary = '', finalPath = '', firstWrite = true;
      let partSymbols = new Set<string>();
      const originalAssets = [...new Set(planned.assets)];
      const assetStates = new Map<string, JobAsset>(originalAssets.map(symbol => [symbol, { symbol, state: 'pending' as const }]));
      const rememberSymbols = (text: string) => {
        for (const match of text.matchAll(/^## \[([^\]]+)\]/gm)) if (assetStates.has(match[1])) partSymbols.add(match[1]);
      };
      const composeAssets = (symbols: Iterable<string>, includeOmitted: boolean): JobAsset[] => {
        const selected = new Set(symbols);
        return originalAssets
          .filter(symbol => selected.has(symbol) || (includeOmitted && assetStates.get(symbol)?.state === 'omitted'))
          .map(symbol => ({ ...assetStates.get(symbol)! }));
      };
      const savedSymbols = () => new Set(batch.jobs
        .filter(candidate => candidate.state === 'saved' && (candidate.id === planned.id || candidate.id.startsWith(`${planned.id}-parte-`)))
        .flatMap(candidate => candidate.assets.filter(asset => asset.state === 'saved').map(asset => asset.symbol)));
      try {
        const missing = originalAssets.filter(symbol => !allowed.has(symbol));
        if (!batch.config.allAssets && missing.length) throw new Error(`No disponibles en Binance Spot: ${missing.join(', ')}`);
        if (batch.config.allAssets) {
          for (const symbol of missing) {
            const asset = assetStates.get(symbol)!;
            asset.state = 'omitted'; asset.reason = 'No disponible en Binance Spot';
            const unit = work.get(`${planned.id}:${symbol}`); if (unit) unit.state = 'omitted';
          }
        }
        const assets = originalAssets.filter(symbol => allowed.has(symbol));
        job.assets = originalAssets.map(symbol => ({ ...assetStates.get(symbol)! }));
        if (!assets.length) {
          job.generationPending = false; job.state = 'omitted'; job.error = undefined;
          batch.progress.message = `Omitido: ${job.title} (sin activos disponibles)`;
          refreshProgress(); await persist(); continue;
        }
        refreshProgress(); await persist();

        const writer = new MarkdownSizeWriter({
          open: async (index, header) => {
            await checkCancel(); partSymbols = new Set(); rememberSymbols(header);
            const file = historicalFileInfo(planned.part, batch.createdAt, reportPartLabel(index));
            if (index === 1) { activePlan = planned; activeJob = job; }
            else {
              activePlan = { ...planned, id: `${planned.id}-parte-${reportPartLabel(index)}`, file };
              activeJob = { id: activePlan.id, title: file.title, start: file.start, end: file.end, state: 'running', assets: [] };
              batch.plan.splice(batch.plan.indexOf(planned) + index - 1, 0, activePlan);
              batch.jobs.splice(batch.jobs.indexOf(job) + index - 1, 0, activeJob);
            }
            activeJob.title = file.title; activeJob.state = 'running';
            finalPath = path.join(directory, file.name); temporary = `${finalPath}.parcial`;
            refreshProgress(); await persist();
            output = await disk('No se pudo abrir el archivo de salida', () => open(temporary, 'wx'));
            await disk('No se pudo escribir el archivo de salida', () => output!.writeFile(header, 'utf8'));
          },
          write: async text => {
            await checkCancel(); rememberSymbols(text);
            await disk('No se pudo escribir el archivo de salida', () => output!.writeFile(text, 'utf8'));
          },
          close: async () => {
            await checkCancel();
            await disk('No se pudo sincronizar el archivo de salida', () => output!.sync());
            await disk('No se pudo cerrar el archivo de salida', () => output!.close());
            output = undefined;
            activeJob.assets = composeAssets(partSymbols, activeJob.id === planned.id);
            for (const asset of activeJob.assets) if (asset.state !== 'omitted') asset.state = 'processed';
            refreshProgress(); await persist(); // The journal can recover a crash between rename and publication.
            await disk('No se pudo publicar el archivo de salida', () => rename(temporary, finalPath));
            activeJob.file = { ...activePlan.file, bytes: (await disk('No se pudo verificar el archivo de salida', () => stat(finalPath))).size };
            activeJob.state = 'saved';
            activeJob.assets.forEach(asset => { if (asset.state !== 'omitted') asset.state = 'saved'; });
            batch.progress.message = `Guardado: ${activePlan.file.name}`;
            refreshProgress(); await persist();
          },
        }, byteLimit);
        await streamHistoricalJob({ ...planned, assets }, batch.catalog, batch.createdAt, controller.signal, {
          write: async chunk => { if (firstWrite) { firstWrite = false; await writer.start(chunk); } else await writer.append(chunk); },
          asset: async (symbol, state, warning) => {
            const asset = assetStates.get(symbol)!; asset.state = state; asset.warning = warning;
            if (activeJob.state === 'running') activeJob.assets = composeAssets(new Set([...partSymbols, symbol]), activeJob.id === planned.id);
            for (const completed of batch.jobs) {
              if (completed.id === planned.id || completed.id.startsWith(`${planned.id}-parte-`)) {
                const saved = completed.assets.find(value => value.symbol === symbol); if (saved) saved.warning = warning;
              }
            }
            if (state === 'processed') {
              const unit = work.get(`${planned.id}:${symbol}`); if (unit && unit.state !== 'omitted') unit.state = 'processed';
            }
            batch.progress.message = `${symbol} · ${state === 'running' ? 'consultando y generando' : 'contenido procesado'}`;
            refreshProgress(); update();
          },
          progress: message => { batch.progress.message = message; update(); },
        });
        await writer.finish();
        job.generationPending = false;
        refreshProgress(); await persist();
      } catch (error) {
        if (output) await output.close().catch(() => {});
        const kind = failureKind(error);
        const state: ReportState = kind === 'cancelled' ? 'cancelled' : 'error';
        if (activeJob.state !== 'saved') {
          activeJob.state = state; activeJob.error = messageOf(error); activeJob.failureKind = kind === 'cancelled' ? 'cancelled' : kind;
          for (const asset of activeJob.assets) if (asset.state !== 'saved' && asset.state !== 'omitted') asset.state = state;
        } else job.error = messageOf(error);
        const saved = savedSymbols();
        for (const unit of work.values()) {
          if (unit.jobId !== planned.id || unit.state === 'omitted') continue;
          if (saved.has(unit.symbol)) unit.state = 'processed';
          else if (unit.state !== 'cancelled' && unit.state !== 'failed') unit.state = kind === 'cancelled' ? 'cancelled' : 'failed';
        }
        batch.progress.message = kind === 'cancelled'
          ? 'Generación cancelada; se conservan los archivos guardados'
          : `${job.title}: ${messageOf(error)}`;
        refreshProgress(); await persist();
        if (kind === 'cancelled' || kind === 'disk' || controller.signal.aborted) throw error;
      } finally { marketClient.releaseHistoryData(); }
    }
    batch.state = batch.jobs.some(job => job.state === 'error' || !!job.error) ? 'completed_with_errors' : 'completed';
    batch.progress.message = batch.state === 'completed' ? 'Reporte generado correctamente' : 'Lote terminado con errores; los archivos guardados están disponibles';
  } catch (error) {
    const kind = failureKind(error);
    const message = messageOf(error);
    batch.state = kind === 'cancelled' ? 'cancelled' : 'error';
    batch.failureKind = kind;
    batch.error = message;
    batch.progress.message = kind === 'cancelled'
      ? 'Generación cancelada; se conservan los archivos guardados'
      : kind === 'disk'
        ? `Fallo de disco; se conservan los archivos guardados: ${message}`
        : `Fallo del proveedor: ${message}`;
    for (const job of batch.jobs) {
      if (job.state === 'pending' || job.state === 'running') {
        job.state = kind === 'cancelled' ? 'cancelled' : 'error'; job.error = batch.error;
        job.failureKind = kind;
        for (const asset of job.assets) if (asset.state !== 'saved' && asset.state !== 'omitted') asset.state = job.state;
      }
    }
    for (const unit of work.values()) {
      if (unit.state === 'processed' || unit.state === 'omitted' || unit.state === 'failed' || unit.state === 'cancelled') continue;
      unit.state = kind === 'cancelled' ? 'cancelled' : 'failed';
    }
  } finally {
    clearInterval(cancellation); if (timer) clearTimeout(timer);
    refreshProgress();
    try { await persist(); } catch { /* Si el disco sigue fallando, se conserva el estado en memoria. */ }
  }
  return batch;
}
