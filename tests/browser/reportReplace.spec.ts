import { test, expect } from '@playwright/test';
import { downloadFixture } from './reportDownloadsFixture';
import type { StoredReportBatch } from '../../src/historical/storageTypes';
import type { HistoricalConfig } from '../../src/historical/types';

const uiConfig: HistoricalConfig = {
  dayFilters: { bstocks: 'weekdays' }, types: ['bstocks'], periodDays: 5, start: '2026-10-10', end: '2026-10-14', weekends: 1,
  openingStartTime: '10:30', openingEndTime: '10:35', bstocksIntervalSeconds: 15, bstocksTimeRanges: [{ start: '04:30', end: '18:00' }],
  allAssets: true, separateBySymbol: false, symbols: ['COINBUSDT'], includeBTC: true, includeETH: true,
};
function batchWith(id: string, createdAt: number, files: Array<{ id: string; title: string; bytes: number }>): StoredReportBatch {
  return {
    format: 'binance-historical-batch-v1', id, createdAt, updatedAt: createdAt, state: 'completed', config: { ...uiConfig, types: ['bstocks'] },
    progress: { done: files.length, total: files.length, message: 'Reporte generado correctamente' },
    jobs: files.map(file => ({
      id: file.id, title: file.title, start: '2026-10-14', end: '2026-10-14', state: 'saved' as const,
      file: { name: `${file.id}.md`, title: file.title, start: '2026-10-14', end: '2026-10-14', bytes: file.bytes },
      assets: [{ symbol: 'COINBUSDT', state: 'saved' as const }],
    })),
  };
}
async function preparePage(page: any) {
  await page.routeWebSocket(/binance\.vision/, (socket: any) => socket.close());
  await page.route('https://www.binance.com/bapi/**', (route: any) => route.fulfill({ json: { code: '000000', data: [] } }));
  await page.route('https://data-api.binance.vision/**', (route: any) => route.fulfill({ json: route.request().url().includes('exchangeInfo') ? { symbols: [] } : [] }));
}

test('C03: la confirmación de reemplazo muestra fecha, cantidad y tamaño; Escape, Volver y ZIP no inician el reemplazo', async ({ page }) => {
  test.setTimeout(90000);
  const downloads = await downloadFixture(page, async () => ({ name: 'reportes.zip', type: 'application/zip', body: Buffer.from('PKfixture') }));
  await preparePage(page);
  let current: StoredReportBatch | null = batchWith('lote-A', Date.parse('2026-12-12T15:00:00Z'), [
    { id: '1', title: 'COINBUSDT · OHLC 15s', bytes: 1024 }, { id: '2', title: 'MSTRUSDT · OHLC 15s', bytes: 3072 },
  ]);
  const starts: any[] = [];
  await page.route('**/api/historical-reports**', route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST' && url.pathname.endsWith('/start')) {
      const payload = route.request().postDataJSON();
      starts.push(payload);
      if (payload.expectedBatchId !== (current?.id ?? null)) return route.fulfill({ status: 409, json: { error: 'El lote cambió; actualiza la lista de reportes antes de reemplazarlo', code: 'stale_batch', batch: current } });
      current = batchWith('lote-B', Date.now(), []);
      return route.fulfill({ status: 202, json: { directory: 'reportes_historicos/actual', batch: current } });
    }
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: current } });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Reportería histórica/ }).click();
  const section = page.getByRole('region', { name: 'Reportería histórica' });
  await expect(section.locator('article[data-report-state="saved"]').first()).toBeVisible();
  const generate = section.getByRole('button', { name: 'Generar reporte', exact: true });

  await generate.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Se reemplazarán 2 archivos del lote del 12/12/2026 (4.0 KiB). Descárgalos antes si quieres conservarlos.');
  const back = dialog.getByRole('button', { name: 'Volver', exact: true });
  await expect(back).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(starts).toEqual([]);

  await generate.click();
  await expect(dialog).toBeVisible();
  await back.click();
  await expect(dialog).toHaveCount(0);
  expect(starts).toEqual([]);

  await generate.click();
  await expect(dialog).toBeVisible();
  const pendingDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Descargar ZIP', exact: true }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe('reportes.zip');
  await expect(dialog).toBeVisible();
  expect(starts).toEqual([]);

  await dialog.getByRole('button', { name: 'Reemplazar y generar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(starts).toHaveLength(1);
  expect(starts[0].expectedBatchId).toBe('lote-A');
  await expect(section.locator('article')).toHaveCount(0);
  await expect(section.getByRole('status')).toContainText('Reporte generado correctamente');
  // Descargar fixture desde un origen local no debe interferir con la API simulada.
  expect(downloads).toContain('http://127.0.0.1:');
});

test('C03: un 409 por lote desactualizado refresca el estado, conserva el borrador y no reinicia solo', async ({ page }) => {
  test.setTimeout(90000);
  await preparePage(page);
  let current: StoredReportBatch | null = batchWith('lote-A', Date.parse('2026-12-12T15:00:00Z'), [{ id: '1', title: 'Acta A', bytes: 2048 }]);
  const remote = batchWith('lote-remoto', Date.parse('2026-12-13T15:00:00Z'), [
    { id: 'r1', title: 'REMOTo 1', bytes: 4096 }, { id: 'r2', title: 'REMOTo 2', bytes: 4096 }, { id: 'r3', title: 'REMOTo 3', bytes: 4096 },
  ]);
  const starts: any[] = [];
  let getCount = 0;
  await page.route('**/api/historical-reports**', route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST' && url.pathname.endsWith('/start')) {
      const payload = route.request().postDataJSON(); starts.push(payload);
      if (payload.expectedBatchId !== (current?.id ?? null)) return route.fulfill({ status: 409, json: { error: 'El lote cambió; actualiza la lista de reportes antes de reemplazarlo', code: 'stale_batch', batch: current } });
      current = batchWith('lote-B', Date.now(), []); return route.fulfill({ status: 202, json: { directory: 'reportes_historicos/actual', batch: current } });
    }
    getCount++;
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: current } });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Reportería histórica/ }).click();
  const section = page.getByRole('region', { name: 'Reportería histórica' });
  await expect(section.locator('article[data-report-state="saved"]').first()).toBeVisible();
  const seconds = section.getByRole('spinbutton', { name: 'Intervalo OHLC bStocks en segundos' });
  await seconds.fill('45');
  await section.getByRole('button', { name: 'Generar reporte', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Otra pestaña reemplazó el lote mientras el diálogo seguía abierto.
  current = remote;
  await dialog.getByRole('button', { name: 'Reemplazar y generar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(section.getByRole('alert')).toContainText('El lote cambió');
  await expect(seconds).toHaveValue('45');
  await expect(section.getByText('REMOTo 1', { exact: true })).toBeVisible();
  const getsAfterRefresh = getCount;
  await page.waitForTimeout(400);
  expect(starts).toHaveLength(1);
  expect(starts[0].expectedBatchId).toBe('lote-A');
  expect(getCount).toBeGreaterThanOrEqual(getsAfterRefresh);
  expect(starts).toHaveLength(1);
});

test('C03: sin archivos previos no hay diálogo, espera el estado inicial y rechaza doble envío', async ({ page }) => {
  test.setTimeout(90000);
  await preparePage(page);
  let releaseState: (() => void) | undefined;
  const starts: any[] = [];
  await page.route('**/api/historical-reports**', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST' && url.pathname.endsWith('/start')) {
      const payload = route.request().postDataJSON(); starts.push(payload);
      await new Promise(resolve => setTimeout(resolve, 250));
      return route.fulfill({ status: 202, json: { directory: 'reportes_historicos/actual', batch: batchWith('lote-1', Date.now(), []) } });
    }
    await new Promise<void>(resolve => { releaseState = resolve; });
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: null } });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Reportería histórica/ }).click();
  const section = page.getByRole('region', { name: 'Reportería histórica' });
  const generate = section.getByRole('button', { name: 'Generar reporte', exact: true });
  await expect(generate).toBeDisabled();
  releaseState?.();
  await expect(generate).toBeEnabled();
  await generate.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(section.getByRole('status')).toContainText('Reporte generado correctamente');
  expect(starts).toHaveLength(1);
  expect(starts[0].expectedBatchId).toBeNull();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
