import { chromium, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import { fixture, fixtureDiagnostics } from '../tests/browser/fixtures/scanner';
import { openModule } from '../tests/browser/fixtures/navigation';

type Options = { durationSec: number; port: number; cycleMs: number; updateMs: number };
const parseOptions = (): Options => {
  const args = Object.fromEntries(process.argv.slice(2).map(arg => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=') || 'true'];
  })) as Record<string, string>;
  return {
    durationSec: Math.max(5, Number(args.duration ?? 900)),
    port: Number(args.port ?? 3000),
    cycleMs: Number(args.cycle ?? 20_000),
    updateMs: Number(args.update ?? 5_000),
  };
};
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

async function startServer(port: number): Promise<ChildProcess> {
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', String(port), '--strictPort'], {
    cwd: process.cwd(), env: { ...process.env, SCANNER_UI_TEST: '1', DISABLE_HMR: 'true' }, stdio: 'ignore',
  });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try { const response = await fetch(`http://localhost:${port}/`); if (response.ok) return child; } catch { /* esperando */ }
    await sleep(200);
  }
  child.kill();
  throw new Error(`No arrancó Vite en ${port}`);
}

async function main() {
  const options = parseOptions();
  const durationMs = options.durationSec * 1000;
  const url = `http://localhost:${options.port}/`;
  const server = await startServer(options.port);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const downloads: Array<{ name: string; size: number; atSec: number }> = [];
  const startedAt = Date.now();
  page.on('download', async download => {
    try {
      const file = await download.path();
      downloads.push({ name: download.suggestedFilename(), size: file ? statSync(file).size : 0, atSec: round((Date.now() - startedAt) / 1000, 1) });
    } catch { /* descarga cancelada al cerrar */ }
  });
  const now = Date.now();
  const reportConfig = { types: ['bstocks'], periodDays: 1, start: '2026-10-16', end: '2026-10-16', weekends: 1, openingEndTime: '10:35', allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT', 'MSTRBUSDT'], includeBTC: false, includeETH: false };
  const reportBatch = {
    format: 'binance-historical-batch-v1', id: 'i04-lote', createdAt: now, updatedAt: now, state: 'running', config: reportConfig,
    progress: { done: 1, total: 2, message: 'Generando MSTRBUSDT' },
    jobs: [
      { id: '1', title: 'COINBUSDT · OHLC 15s', start: reportConfig.start, end: reportConfig.end, state: 'saved', file: { name: 'COINBUSDT.md', title: 'COINBUSDT', start: reportConfig.start, end: reportConfig.end, bytes: 12 }, assets: [{ symbol: 'COINBUSDT', state: 'saved' }] },
      { id: '2', title: 'MSTRBUSDT · OHLC 15s', start: reportConfig.start, end: reportConfig.end, state: 'running', assets: [{ symbol: 'MSTRBUSDT', state: 'running' }] },
    ],
  };
  let reportMutations = 0;
  await page.route('**/api/historical-reports**', route => {
    if (route.request().method() === 'POST') {
      reportMutations++;
      return route.fulfill({ status: 409, json: { error: 'Mutación inesperada durante el flujo', code: 'unexpected_mutation', batch: reportBatch } });
    }
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: reportBatch } });
  });
  const network = await fixture(page, { live: true, catalog: ['AAAUSDT', 'BBBUSDT', 'CCCUSDT', 'COINBUSDT'] });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('destination-summary').waitFor({ timeout: 30_000 });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const readHeap = async () => {
    try {
      const result = await cdp.send('Performance.getMetrics');
      const bytes = result.metrics.find(entry => entry.name === 'JSHeapUsedSize')?.value;
      return typeof bytes === 'number' ? round(bytes / 1048576, 2) : null;
    } catch { return null; }
  };
  const historyCount = () => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').length as number);
  const snapshot = async (label: string) => ({
    label, atSec: round((Date.now() - startedAt) / 1000, 1), heapMB: await readHeap(),
    sockets: { active: network.sockets.active, opened: network.sockets.opened, closed: network.sockets.closed, peak: network.sockets.peak },
    history: await historyCount(), downloads: downloads.length, reportMutations, pageErrors: pageErrors.length,
    pendingRequests: network.pendingRequests(),
  });
  const checkpoints = [await snapshot('inicio')];
  const destinations = ['Caídas', 'Reportería histórica', 'Subidas', 'Mercados abiertos', 'Mínimos', 'bStocks', 'Oportunidades', 'Mi seguimiento', 'Ritmos', 'Velas grandes'];
  const prices = [100, 99.7, 98.2, 100.4, 101.2, 102.6, 100.8, 99.4];
  let updateIndex = 0, lastUpdate = 0, steps = 0, pinToggles = 0, sortClicks = 0, reportViews = 0, exportClicks = 0;
  let offlineDone = false, midCheckpoint = false, forcedDropStage = 0, forcedDropDone = false, forcedDropAtSec: number | null = null;
  const recoveryEvents: Array<Record<string, number | boolean>> = [];
  let nextSwitch = 0;
  while (Date.now() - startedAt < durationMs) {
    const elapsed = Date.now() - startedAt;
    const destination = destinations[steps % destinations.length];
    await openModule(page, destination);
    steps++;
    if (destination === 'Caídas' || destination === 'Subidas') {
      const follow = page.getByRole('button', { name: /^(Seguir|Dejar de seguir) AAA$/ }).first();
      if (await follow.isVisible().catch(() => false)) {
        const beforePins = await page.evaluate(() => localStorage.getItem('binance_scanner_pins'));
        await follow.click();
        await page.waitForFunction(previous => localStorage.getItem('binance_scanner_pins') !== previous, beforePins, { timeout: 5000 });
        pinToggles++;
      }
      const header = page.getByRole('columnheader', { name: /^Precio USDT/ }).first();
      const sortButton = header.getByRole('button');
      if (await sortButton.isVisible().catch(() => false)) { await sortButton.click(); sortClicks++; }
    }
    if (destination === 'Reportería histórica') {
      const section = page.getByRole('region', { name: 'Reportería histórica' });
      await section.getByTestId('report-batch-meta').filter({ hasText: 'Lote i04-lote' }).waitFor({ timeout: 15_000 });
      await section.getByText('La tarea sigue en el servidor').waitFor({ timeout: 15_000 });
      await section.locator('article[data-report-state="saved"]').filter({ hasText: 'COINBUSDT' }).waitFor({ timeout: 15_000 });
      await section.locator('article[data-report-state="running"]').filter({ hasText: 'MSTRBUSDT' }).waitFor({ timeout: 15_000 });
      reportViews++;
    }
    nextSwitch = Date.now() + options.cycleMs;
    while (Date.now() - startedAt < durationMs) {
      const nowElapsed = Date.now() - startedAt;
      if (!offlineDone && nowElapsed >= durationMs * 0.35) {
        offlineDone = true;
        await network.setOffline(true);
        const offlineStart = Date.now();
        await sleep(15_000);
        const activeWhileOffline = network.sockets.active;
        await network.setOffline(false);
        const recoveryStart = Date.now();
        while (network.sockets.active < 1 && Date.now() - recoveryStart < 30_000) await sleep(250);
        await sleep(1_000);
        recoveryEvents.push({ atSec: round((Date.now() - startedAt) / 1000, 1), offlineSec: round((Date.now() - offlineStart) / 1000, 1), activeWhileOffline, recoveredActive: network.sockets.active, recoveryWaitMs: Date.now() - recoveryStart });
      }
      if (Date.now() - lastUpdate >= options.updateMs) {
        if (!forcedDropDone && destination === 'Caídas' && steps >= 11 && Date.now() - startedAt >= 15_000) {
          await network.update(forcedDropStage < 2 ? '100' : '98', '-8');
          forcedDropStage++;
          if (forcedDropStage >= 3) { forcedDropDone = true; forcedDropAtSec = round((Date.now() - startedAt) / 1000, 1); }
        } else {
          const price = prices[updateIndex++ % prices.length];
          await network.update(String(price), '-8');
        }
        lastUpdate = Date.now();
      }
      if (destination === 'Caídas' && exportClicks < 2) {
        const firstWindow = exportClicks === 0 && nowElapsed >= Math.min(45_000, durationMs * 0.05);
        const secondWindow = exportClicks === 1 && nowElapsed >= Math.max(durationMs - 120_000, durationMs * 0.8);
        if (firstWindow || secondWindow) {
          try {
            const pending = page.waitForEvent('download', { timeout: 8_000 });
            await page.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click({ timeout: 5_000 });
            await pending; exportClicks++;
          } catch { /* el siguiente ciclo lo reintenta si sigue en Caídas */ }
        }
      }
      if (Date.now() >= nextSwitch || Date.now() - startedAt >= durationMs) break;
      await sleep(Math.min(500, Math.max(0, Math.min(nextSwitch, startedAt + durationMs) - Date.now())));
    }
    if (!midCheckpoint && Date.now() - startedAt >= durationMs / 2) { midCheckpoint = true; checkpoints.push(await snapshot('mitad')); }
  }
  if (!offlineDone) {
    await network.setOffline(true); await sleep(15_000); const activeWhileOffline = network.sockets.active;
    await network.setOffline(false); const recoveryStart = Date.now();
    while (network.sockets.active < 1 && Date.now() - recoveryStart < 30_000) await sleep(250);
    recoveryEvents.push({ atSec: round((Date.now() - startedAt) / 1000, 1), offlineSec: 15, activeWhileOffline, recoveredActive: network.sockets.active, recoveryWaitMs: Date.now() - recoveryStart });
  }
  await openModule(page, 'Caídas');
  await sleep(1_000);
  const finalSnapshot = await snapshot('final');
  checkpoints.push(finalSnapshot);
  const result = {
    durationRequestedSec: options.durationSec,
    durationActualSec: round((Date.now() - startedAt) / 1000, 1),
    steps, destinationSwitches: destinations.length, destinations,
    pinToggles, sortClicks, exportClicks, downloads, reportViews, reportMutations,
    forcedDropDone, forcedDropAtSec,
    recoveryEvents, checkpoints, pageErrors,
    unexpectedRequests: network.unexpectedRequests,
    fixtureDiagnostics: fixtureDiagnostics.slice(-10),
    sockets: { opened: network.sockets.opened, closed: network.sockets.closed, active: network.sockets.active, peak: network.sockets.peak, urls: network.sockets.urls.slice(0, 2) },
    historyCount: finalSnapshot.history,
    offline: true,
  };
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  try { server.kill(); } catch { /* ya terminó */ }
}
main().catch(error => { console.error(error); process.exit(1); });
