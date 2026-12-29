import { chromium, expect, type Browser, type BrowserContext, type Page, type Response as PlaywrightResponse } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import { fixture, fixtureDiagnostics } from '../tests/browser/fixtures/scanner';

type Options = { mode: 'dev' | 'prod'; rows: number[]; repeats: number; seconds: number; cutSeconds: number; out: string };
type Cdp = Awaited<ReturnType<BrowserContext['newCDPSession']>>;

const parseArgs = (): Options => {
  const args = Object.fromEntries(process.argv.slice(2).map(arg => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=') || 'true'];
  })) as Record<string, string>;
  return {
    mode: args.mode === 'prod' ? 'prod' : 'dev',
    rows: (args.rows ?? '10,100,300').split(',').map(Number).filter(value => Number.isInteger(value) && value > 0),
    repeats: Math.max(1, Number(args.repeats ?? 5)),
    seconds: Math.max(1, Number(args.seconds ?? 10)),
    cutSeconds: Math.max(0, Number(args.cutSeconds ?? 35)),
    out: args.out ?? 'docs/performance-f03.json',
  };
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const percentile = (values: number[], p: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
};
const median = (values: number[]) => percentile(values, 0.5);
const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const parseMetric = (value: string | undefined) => {
  const parsed = Number(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

async function startServer(mode: Options['mode'], port: number): Promise<ChildProcess> {
  if (mode === 'prod' && !existsSync(path.resolve('dist/index.html'))) throw new Error('Falta dist/; ejecuta npm run build antes de --mode=prod');
  const args = mode === 'dev'
    ? ['node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', String(port), '--strictPort']
    : ['node_modules/vite/bin/vite.js', 'preview', '--host', 'localhost', '--port', String(port), '--strictPort'];
  const child = spawn(process.execPath, args, { cwd: process.cwd(), env: { ...process.env, SCANNER_UI_TEST: '1', DISABLE_HMR: 'true' }, stdio: 'ignore' });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try { const response = await fetch(`http://localhost:${port}/`); if (response.ok) return child; } catch { /* esperando */ }
    await sleep(150);
  }
  child.kill();
  throw new Error(`No arrancó el servidor ${mode} en ${port}`);
}

function symbolsFor(rows: number) {
  const list = ['AAAUSDT', 'BBBUSDT', 'CCCUSDT'].slice(0, Math.min(rows, 3));
  for (let index = 4; list.length < rows; index++) list.push(`PAIR${index}USDT`);
  return list;
}

async function waitForRows(page: Page, count: number) {
  await expect(page.locator('[aria-label="Tabla principal"] tbody tr').nth(count - 1)).toBeVisible({ timeout: 120000 });
}
async function nextPaint(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}
async function measureSearchPaint(page: Page, expectedRows: number) {
  return page.evaluate(({ expectedRows }) => new Promise<number>((resolve, reject) => {
    const mark = performance.now();
    const input = document.querySelector('#input-search-coin') as HTMLInputElement | null;
    if (!input) { reject(new Error('No se encontró el campo de búsqueda')); return; }
    const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('La búsqueda no pintó las filas esperadas')); }, 120000);
    const observer = new MutationObserver(() => {
      const count = document.querySelectorAll('[aria-label="Tabla principal"] tbody tr').length;
      if (count === expectedRows) {
        observer.disconnect();
        clearTimeout(timeout);
        requestAnimationFrame(() => resolve(performance.now() - mark));
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) { observer.disconnect(); clearTimeout(timeout); reject(new Error('No se pudo escribir en la búsqueda')); return; }
    setter.call(input, 'AAA');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }), { expectedRows });
}

async function clickModuleTab(page: Page, name: string) {
  await page.evaluate(({ name }) => {
    const tabs = Array.from(document.querySelectorAll('[role="tablist"][aria-label="Módulos del escáner"] [role="tab"]'));
    const tab = tabs.find(candidate => candidate.textContent?.trim().startsWith(name)) as HTMLElement | undefined;
    if (!tab) throw new Error(`No se encontró el módulo ${name}`);
    tab.click();
  }, { name });
}
async function measureSortPaint(page: Page) {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const headers = Array.from(document.querySelectorAll('th'));
    const header = headers.find(candidate => candidate.textContent?.includes('Precio USDT'));
    const button = header?.querySelector('button');
    if (!header || !button) { reject(new Error('No se encontró la cabecera Precio USDT')); return; }
    if (header.getAttribute('aria-sort') !== 'none') { reject(new Error(`Estado inicial de orden inesperado: ${header.getAttribute('aria-sort')}`)); return; }
    const mark = performance.now();
    const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('Ordenar no actualizó aria-sort')); }, 120000);
    const observer = new MutationObserver(() => {
      if (header.getAttribute('aria-sort') === 'descending') {
        observer.disconnect();
        clearTimeout(timeout);
        requestAnimationFrame(() => resolve(performance.now() - mark));
      }
    });
    observer.observe(header, { attributes: true, attributeFilter: ['aria-sort'] });
    button.click();
  }));
}

async function measureSwitchModulePaint(page: Page, name: string) {
  return page.evaluate(({ name }) => new Promise<number>((resolve, reject) => {
    const list = document.querySelector('[role="tablist"][aria-label="Módulos del escáner"]');
    const tabs = Array.from(list?.querySelectorAll('[role="tab"]') ?? []);
    const tab = tabs.find(candidate => candidate.textContent?.trim().startsWith(name)) as HTMLElement | undefined;
    if (!tab) { reject(new Error(`No se encontró el módulo ${name}`)); return; }
    const mark = performance.now();
    const timeout = setTimeout(() => { observer.disconnect(); reject(new Error(`El módulo ${name} no pintó la tabla`)); }, 120000);
    const observer = new MutationObserver(() => {
      const active = Array.from(document.querySelectorAll('[role="tablist"][aria-label="Módulos del escáner"] [role="tab"]'))
        .find(candidate => candidate.getAttribute('aria-selected') === 'true');
      if (active?.textContent?.trim().startsWith(name) && document.querySelector('[aria-label="Tabla principal"]')) {
        observer.disconnect();
        clearTimeout(timeout);
        requestAnimationFrame(() => resolve(performance.now() - mark));
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
    tab.click();
  }), { name });
}

async function measureDetailPaint(page: Page) {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const region = document.querySelector('[aria-label="Tabla principal"]');
    const rows = Array.from(region?.querySelectorAll('tbody tr') ?? []);
    let button: HTMLButtonElement | undefined;
    for (const row of rows) {
      for (const candidate of Array.from(row.querySelectorAll('button'))) {
        if (candidate.textContent?.trim() === 'AAA') { button = candidate as HTMLButtonElement; break; }
      }
      if (button) break;
    }
    if (!button) { reject(new Error('No se encontró el botón de detalle AAA')); return; }
    const mark = performance.now();
    const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('El detalle no se abrió')); }, 120000);
    const observer = new MutationObserver(() => {
      const modal = document.querySelector('div.fixed.inset-0.z-50');
      const link = modal ? Array.from(modal.querySelectorAll('a')).find(anchor => anchor.textContent?.includes('Abrir en Binance Spot')) : undefined;
      if (modal && link) {
        observer.disconnect();
        clearTimeout(timeout);
        requestAnimationFrame(() => resolve(performance.now() - mark));
      }
    });
    observer.observe(document.body, { subtree: true, childList: true });
    button.click();
  }));
}

async function closeDetail(page: Page) {
  await page.evaluate(() => {
    const modal = document.querySelector('div.fixed.inset-0.z-50');
    const button = modal?.querySelector('button') as HTMLButtonElement | null;
    button?.click();
  });
  await expect(page.getByRole('link', { name: 'Abrir en Binance Spot' })).toHaveCount(0);
}

async function measureUpdatePaint(page: Page, symbol: string, price: string) {
  const expected = Number(price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  await page.evaluate(({ symbol, expected }) => {
    type ScenarioWindow = Window & { __scenarioUpdateMark?: number; __scenarioUpdateWait?: Promise<number> };
    const target = window as ScenarioWindow;
    target.__scenarioUpdateMark = performance.now();
    target.__scenarioUpdateWait = new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => { observer.disconnect(); reject(new Error(`Sin actualización visible para ${symbol}`)); }, 120000);
      const observer = new MutationObserver(() => {
        const rows = Array.from(document.querySelectorAll('[aria-label="Tabla principal"] tbody tr'));
        let row: Element | undefined;
        for (const candidate of rows) { if (candidate.textContent?.includes(symbol)) { row = candidate; break; } }
        if (row?.querySelector('[data-testid="price"]')?.textContent?.includes(expected)) {
          observer.disconnect();
          clearTimeout(timeout);
          requestAnimationFrame(() => resolve(performance.now() - (target.__scenarioUpdateMark ?? performance.now())));
        }
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    });
  }, { symbol, expected });
}

async function awaitUpdatePaint(page: Page) {
  return page.evaluate(() => {
    const target = window as Window & { __scenarioUpdateWait?: Promise<number> };
    if (!target.__scenarioUpdateWait) throw new Error('No se registró la espera de actualización');
    return target.__scenarioUpdateWait;
  });
}

async function panelMetrics(page: Page) {
  const openButton = page.getByRole('button', { name: 'Rendimiento', exact: true });
  if (await openButton.getAttribute('aria-expanded') !== 'true') {
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const button = buttons.find(candidate => candidate.textContent?.trim() === 'Rendimiento') as HTMLButtonElement | undefined;
      button?.click();
    });
    await expect(openButton).toHaveAttribute('aria-expanded', 'true');
  }
  await sleep(80);
  const metrics = await page.evaluate(() => {
    const element = document.querySelector('[aria-label="Rendimiento de la aplicación"]');
    if (!element) return {} as Record<string, string>;
    const dts = [...element.querySelectorAll('dt')], dds = [...element.querySelectorAll('dd')];
    const result = Object.fromEntries(dts.map((dt, index) => [dt.textContent?.trim() ?? '', dds[index]?.textContent?.trim() ?? ''])) as Record<string, string>;
    const close = Array.from(element.querySelectorAll('button')).find(candidate => candidate.textContent?.trim() === 'Cerrar') as HTMLButtonElement | undefined;
    close?.click();
    return result;
  });
  await expect(openButton).toHaveAttribute('aria-expanded', 'false');
  return metrics;
}

async function readHeap(cdp: Cdp) {
  try {
    const result = await cdp.send('Performance.getMetrics');
    return result.metrics.find(entry => entry.name === 'JSHeapUsedSize')?.value ?? null;
  } catch { return null; }
}

async function readObservations(page: Page) {
  return page.evaluate(() => {
    const target = window as Window & {
      __scenarioObserver?: { longTasks: number[] };
      __scannerCommits?: Array<{ id: string; phase: string; ms: number }>;
    };
    return {
      longTasks: target.__scenarioObserver?.longTasks ? [...target.__scenarioObserver.longTasks] : [],
      commits: target.__scannerCommits ? target.__scannerCommits.map(entry => entry.ms) : null,
      instrumentation: (window as Window & { __scenarioInstrumentation?: { snapshot: () => Record<string, number> } }).__scenarioInstrumentation?.snapshot() ?? null,
    };
  });
}

async function readInstrumentation(page: Page) {
  return page.evaluate(() => (window as Window & { __scenarioInstrumentation?: { snapshot: () => Record<string, number> } }).__scenarioInstrumentation?.snapshot() ?? null);
}

const instrumentationSource = `(() => {
  const activeTimeouts = new Map();
  const activeIntervals = new Map();
  const originalSetTimeout = window.setTimeout;
  const originalClearTimeout = window.clearTimeout;
  const originalSetInterval = window.setInterval;
  const originalClearInterval = window.clearInterval;
  const removeTimer = (id) => { activeTimeouts.delete(id); activeIntervals.delete(id); };
  window.setTimeout = function(handler, delay, ...args) {
    let id;
    const wrapped = typeof handler === 'function' ? function(...values) { activeTimeouts.delete(id); return handler.apply(this, values); } : handler;
    id = originalSetTimeout.call(window, wrapped, delay, ...args);
    activeTimeouts.set(id, true);
    return id;
  };
  window.setInterval = function(handler, delay, ...args) {
    const id = originalSetInterval.call(window, handler, delay, ...args);
    activeIntervals.set(id, true);
    return id;
  };
  window.clearTimeout = function(id) { removeTimer(id); return originalClearTimeout.call(window, id); };
  window.clearInterval = function(id) { removeTimer(id); return originalClearInterval.call(window, id); };

  const listenerBook = new WeakMap();
  let listenerCount = 0;
  const originalAdd = EventTarget.prototype.addEventListener;
  const originalRemove = EventTarget.prototype.removeEventListener;
  const isGlobalTarget = (target) => target === window || target === document || target === document.documentElement || target === document.body;
  const captureOf = (options) => typeof options === 'boolean' ? options : !!(options && options.capture);
  const bookKey = (type, capture) => String(type) + ':' + capture;
  const forget = (target, key, listener) => {
    const map = listenerBook.get(target), entries = map && map.get(key), entry = entries && entries.get(listener);
    if (!entry) return null;
    entries.delete(listener); listenerCount--;
    if (!entries.size) { map.delete(key); if (!map.size) listenerBook.delete(target); }
    return entry;
  };
  EventTarget.prototype.addEventListener = function(type, listener, options) {
    if (!listener || !isGlobalTarget(this)) return originalAdd.call(this, type, listener, options);
    const key = bookKey(type, captureOf(options));
    let map = listenerBook.get(this);
    if (!map) { map = new Map(); listenerBook.set(this, map); }
    let entries = map.get(key);
    if (!entries) { entries = new Map(); map.set(key, entries); }
    if (entries.has(listener)) return originalAdd.call(this, type, listener, options);
    const once = !!(options && typeof options === 'object' && options.once);
    const target = this;
    let registered = listener;
    const entry = { registered: listener };
    entry.cleanup = () => { ignore(target, key, listener); };
    const ignore = (owner, mapKey, original) => {
      const current = listenerBook.get(owner) && listenerBook.get(owner).get(mapKey) && listenerBook.get(owner).get(mapKey).get(original);
      if (current === entry) forget(owner, mapKey, original);
    };
    if (once) {
      registered = function(event) {
        entry.cleanup();
        return typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
      };
      entry.registered = registered;
    }
    entries.set(listener, entry); listenerCount++;
    if (options && typeof options === 'object' && options.signal) {
      const signal = options.signal;
      if (signal.aborted) { forget(target, key, listener); return originalAdd.call(this, type, listener, options); }
      originalAdd.call(signal, 'abort', entry.cleanup, { once: true });
    }
    return originalAdd.call(this, type, registered, options);
  };
  EventTarget.prototype.removeEventListener = function(type, listener, options) {
    if (!isGlobalTarget(this)) return originalRemove.call(this, type, listener, options);
    const key = bookKey(type, captureOf(options));
    const entry = forget(this, key, listener);
    return originalRemove.call(this, type, entry ? entry.registered : listener, options);
  };

  const observerState = { longTasks: [] };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) observerState.longTasks.push(entry.duration);
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  window.__scenarioObserver = observerState;
  window.__scenarioInstrumentation = {
    snapshot: () => ({
      timeouts: activeTimeouts.size,
      intervals: activeIntervals.size,
      timers: activeTimeouts.size + activeIntervals.size,
      listeners: listenerCount,
    }),
  };
})();`;

async function runVariant(browser: Browser, base: string, rows: number, options: Options) {
  const context: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const symbols = symbolsFor(rows);
  const pins = symbols.slice(0, Math.min(20, Math.max(0, rows - 3)));
  const diagnosticsStart = fixtureDiagnostics.length;
  const baseTime = Date.parse('2026-12-11T20:10:10Z');
  const realStart = performance.now();
  let advancedMs = 0;
  const simulatedNow = () => Math.round(baseTime + (performance.now() - realStart) + advancedMs);
  const advanceClock = async (ms: number) => { await page.clock.fastForward(ms); advancedMs += ms; };
  await page.clock.install({ time: new Date(baseTime) });
  await page.addInitScript({ content: instrumentationSource });
  await page.addInitScript(({ pins }) => {
    try {
      localStorage.clear();
      localStorage.setItem('binance_scanner_pins', JSON.stringify(pins));
      localStorage.setItem('binance_scanner_filters', JSON.stringify({ sortBy: 'tableEnteredAt', sortOrder: 'asc', searchQuery: '', minVolumeUSDT: 500000 }));
    } catch { /* almacenamiento opcional */ }
  }, { pins });

  const network = await fixture(page, { live: true, pairCount: rows, now: simulatedNow });
  const externalRequests: string[] = [];
  const unroutedExternal: string[] = [];
  const localHosts = new Set(['localhost', '127.0.0.1']);
  page.on('request', request => {
    try {
      const url = new URL(request.url());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !localHosts.has(url.hostname)
        && !['data-api.binance.vision', 'www.binance.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
        unroutedExternal.push(request.url());
      }
    } catch { /* URL no http */ }
  });
  await page.route('https://fonts.googleapis.com/**', route => {
    externalRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
  });
  await page.route('https://fonts.gstatic.com/**', route => {
    externalRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'font/woff2', body: '' });
  });

  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');

  const initialScriptBodies: Array<Promise<Buffer>> = [];
  let collectingInitialJs = true;
  const collectScript = (response: PlaywrightResponse) => {
    if (!collectingInitialJs || !response.url().startsWith(base) || response.request().resourceType() !== 'script') return;
    initialScriptBodies.push(response.body().catch(() => Buffer.alloc(0)));
  };
  page.on('response', collectScript);

  const cycles: Array<Record<string, unknown>> = [];
  const allActionSamples: Record<string, number[]> = { sort: [], search: [], switchModule: [], detail: [], update: [] };
  const renderSamples: number[] = [];
  const allLongTasks: number[] = [];
  const allCommits: number[] = [];
  const longTasksPerCycle: number[] = [];
  const memoryByCycle: Array<number | null> = [];
  const errorsByCycle: string[][] = [];
  const restLastMinuteActivePerCycle: number[] = [];
  const totalRestActivePerCycle: number[] = [];
  const requestsByStepWarm: Array<Record<string, number>> = [];
  let initialJsGzipBytes: number | null = null;
  let coldMs: number | null = null;
  let maxSocketPeak = 0;

  for (let cycleIndex = 0; cycleIndex < options.repeats; cycleIndex++) {
    const cycle = cycleIndex + 1;
    console.log(`[${options.mode}] rows=${rows} cycle=${cycle}/${options.repeats}`);
    const phaseMs: Record<string, number> = {};
    let phaseAt = performance.now();
    const lap = (name: string) => { const now = performance.now(); phaseMs[name] = round(now - phaseAt); phaseAt = now; };
    const cycleStartCalls = network.calls.length;
    const cycleErrorsStart = network.errors.length;
    const cycleUnexpectedStart = network.unexpectedRequests.length;
    if (cycleIndex === 0) collectingInitialJs = true;
    const start = performance.now();
    if (cycleIndex === 0) await page.goto(base, { waitUntil: 'domcontentloaded' });
    else await page.reload({ waitUntil: 'domcontentloaded' });
    await clickModuleTab(page, 'Caídas');
    await waitForRows(page, rows);
    const navigationMs = performance.now() - start;
    if (cycleIndex === 0) {
      coldMs = navigationMs;
      collectingInitialJs = false;
      page.off('response', collectScript);
      const bodies = await Promise.all(initialScriptBodies);
      initialJsGzipBytes = bodies.reduce((sum, body) => sum + (body.length ? gzipSync(body).length : 0), 0);
    }
    lap('navigation');
    await nextPaint(page);
    lap('firstPaint');
    const checkpoints: Record<string, number> = { load: network.calls.length - cycleStartCalls };

    // Ordenar: el almacenamiento se reinicia en cada recarga para partir del mismo estado.
    const sortMs = await measureSortPaint(page);
    allActionSamples.sort.push(sortMs); renderSamples.push(sortMs);
    checkpoints.sort = network.calls.length - cycleStartCalls;
    lap('sort');

    // Escritura en búsqueda: el pintado visible se mide en la página; el retardo de 350 ms
    // del estado que reinicia el escaneo es intencional y queda fuera de esta medida.
    const searchMs = await measureSearchPaint(page, pins.length);
    allActionSamples.search.push(searchMs); renderSamples.push(searchMs);
    await page.evaluate(() => {
      const input = document.querySelector('#input-search-coin') as HTMLInputElement | null;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (!input || !setter) throw new Error('No se pudo limpiar la búsqueda');
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitForRows(page, rows);
    await nextPaint(page);
    checkpoints.search = network.calls.length - cycleStartCalls;
    lap('search');

    // Abrir detalle.
    const detailMs = await measureDetailPaint(page);
    allActionSamples.detail.push(detailMs); renderSamples.push(detailMs);
    await closeDetail(page);
    await nextPaint(page);
    checkpoints.detail = network.calls.length - cycleStartCalls;
    lap('detail');

    // Actualizaciones sintéticas: 10 % de los pares por segundo, con precios únicos.
    const modified = Math.max(1, Math.round(rows * 0.1));
    const updateTimes: number[] = [];
    for (let second = 0; second < options.seconds; second++) {
      const items = Array.from({ length: modified }, (_, offset) => {
        const symbol = symbols[(second * modified + offset) % rows];
        const price = (1000 + cycle * 100 + second + offset * 0.01).toFixed(2);
        return { symbol, price, change: String(-8 + (second % 3)) };
      });
      await measureUpdatePaint(page, items[0].symbol, items[0].price);
      await network.updateMany(items);
      const elapsed = await awaitUpdatePaint(page);
      updateTimes.push(elapsed);
      allActionSamples.update.push(elapsed); renderSamples.push(elapsed);
      await advanceClock(1000);
      maxSocketPeak = Math.max(maxSocketPeak, network.sockets.peak);
    }
    checkpoints.updates = network.calls.length - cycleStartCalls;
    lap('updates');

    // Panel de rendimiento antes del corte para leer el último minuto de trabajo activo.
    const metricsActive = await panelMetrics(page);
    lap('panelActive');
    const restLastMinuteActive = parseMetric(metricsActive['Solicitudes / último minuto']);
    const restTotalActive = parseMetric(metricsActive['Solicitudes totales']);
    restLastMinuteActivePerCycle.push(restLastMinuteActive);
    totalRestActivePerCycle.push(restTotalActive);
    const familyActive = Object.fromEntries((metricsActive['Consultas físicas por familia'] ?? '').split('·').map(part => {
      const [name, value] = part.split(':');
      return [name?.trim() ?? '', parseMetric(value)];
    }).filter(([name]) => name));

    // Corte simulado de 35 s sin flujo y reconexión.
    if (options.cutSeconds > 0) {
      network.setOffline(true);
      await advanceClock(options.cutSeconds * 1000);
      network.setOffline(false);
      await advanceClock(31_000);
      await sleep(20);
    }
    maxSocketPeak = Math.max(maxSocketPeak, network.sockets.peak);

    lap('cutAndReconnect');

    // Cambiar destino al final del ciclo: evita reiniciar el escaneo antes de detalle/actualizaciones.
    const switchModuleMs = await measureSwitchModulePaint(page, 'Mínimos');
    allActionSamples.switchModule.push(switchModuleMs); renderSamples.push(switchModuleMs);
    checkpoints.switchModule = network.calls.length - cycleStartCalls;
    lap('switchModule');

    const observations = await readObservations(page);
    allLongTasks.push(...observations.longTasks);
    longTasksPerCycle.push(observations.longTasks.filter(value => value > 50).length);
    if (observations.commits) allCommits.push(...observations.commits);
    if (observations.instrumentation) maxSocketPeak = Math.max(maxSocketPeak, network.sockets.peak);

    const heapBytes = await readHeap(cdp);
    memoryByCycle.push(heapBytes);

    const cycleErrors = [
      ...network.errors.slice(cycleErrorsStart),
      ...network.unexpectedRequests.slice(cycleUnexpectedStart).map(url => `Petición API inesperada: ${url}`),
    ];
    errorsByCycle.push(cycleErrors);
    const warmCheckpoint = cycleIndex > 0 ? { ...checkpoints } : null;
    if (warmCheckpoint) requestsByStepWarm.push(warmCheckpoint);

    cycles.push({
      cycle,
      cold: cycleIndex === 0,
      navigationMs: round(navigationMs),
      actions: {
        sortMs: round(sortMs), searchMs: round(searchMs), switchModuleMs: round(switchModuleMs), detailMs: round(detailMs),
        updateP95Ms: round(percentile(updateTimes, 0.95)), updateMedianMs: round(median(updateTimes)),
      },
      updateSamples: updateTimes.map(value => round(value)),
      phaseMs,
      checkpoints,
      metricsActive,
      restLastMinuteActive,
      totalRestActive: restTotalActive,
      familyActive,
      errors: cycleErrors,
      longTasksOver50Ms: observations.longTasks.filter(value => value > 50).length,
      longTasksTotal: observations.longTasks.length,
      commitsCaptured: observations.commits?.length ?? 0,
      commitP95Ms: observations.commits?.length ? round(percentile(observations.commits, 0.95)) : null,
      memoryBytes: heapBytes,
      sockets: { active: network.sockets.active, peak: network.sockets.peak, opened: network.sockets.opened, closed: network.sockets.closed },
    });
  }

  // Dos recorridos de módulos sobre la última carga: el primero puede dejar un temporizador
  // transitorio de la pantalla anterior; el segundo debe quedar estable (sin crecimiento continuo).
  const moduleTourBefore = await readInstrumentation(page);
  const tourModules = ['Subidas', 'Mínimos', 'Oportunidades', 'Ritmos', 'bStocks', 'Mi seguimiento', 'Velas grandes', 'Reportería histórica', 'Mercados abiertos', 'Caídas'];
  const networkErrorsBeforeTour = network.errors.length, unexpectedBeforeTour = network.unexpectedRequests.length;
  const tourPasses: Array<Record<string, unknown>> = [];
  let previousTourSnapshot = moduleTourBefore;
  for (let pass = 1; pass <= 2; pass++) {
    for (const moduleName of tourModules) {
      await clickModuleTab(page, moduleName);
      await sleep(80);
    }
    await expect(page.getByRole('region', { name: 'Tabla principal' })).toBeVisible({ timeout: 120000 });
    await sleep(150);
    await nextPaint(page);
    const snapshot = await readInstrumentation(page);
    tourPasses.push({
      pass,
      before: previousTourSnapshot,
      after: snapshot,
      timersDelta: previousTourSnapshot && snapshot ? snapshot.timers - previousTourSnapshot.timers : null,
      listenersDelta: previousTourSnapshot && snapshot ? snapshot.listeners - previousTourSnapshot.listeners : null,
    });
    previousTourSnapshot = snapshot;
  }
  const moduleTourAfter = previousTourSnapshot;
  const moduleTourErrors = [
    ...network.errors.slice(networkErrorsBeforeTour),
    ...network.unexpectedRequests.slice(unexpectedBeforeTour).map(url => `Petición API inesperada: ${url}`),
  ];
  maxSocketPeak = Math.max(maxSocketPeak, network.sockets.peak);
  await nextPaint(page);

  const warmNavigations = cycles.slice(1).map(entry => Number(entry.navigationMs));
  const finalCycle = cycles[cycles.length - 1];
  const memoryAfterCyclesBytes = memoryByCycle[memoryByCycle.length - 1] ?? null;
  const sessionsWithErrors = errorsByCycle.filter(list => list.length > 0).length;
  const warmRequests = requestsByStepWarm;
  const warmStable = warmRequests.length > 1 && warmRequests.every(entry => JSON.stringify(entry) === JSON.stringify(warmRequests[0]));

  const summary = {
    rows,
    mode: options.mode,
    pins: pins.length,
    cycles: options.repeats,
    modeUpdatesPerSecond: Math.max(1, Math.round(rows * 0.1)),
    secondsPerCycle: options.seconds,
    cutSeconds: options.cutSeconds,
    initialJsGzipBytes,
    coldStartMs: round(coldMs ?? 0),
    warmReloadMedianMs: round(median(warmNavigations)),
    warmReloadP95Ms: round(percentile(warmNavigations, 0.95)),
    renderP95Ms: round(percentile(renderSamples, 0.95)),
    actionMediansMs: Object.fromEntries(Object.entries(allActionSamples).map(([name, values]) => [name, round(median(values))])),
    actionP95Ms: Object.fromEntries(Object.entries(allActionSamples).map(([name, values]) => [name, round(percentile(values, 0.95))])),
    updateP95Ms: round(percentile(allActionSamples.update, 0.95)),
    longTasksOver50MsPerCycle: longTasksPerCycle,
    longTasksOver50MsMedian: median(longTasksPerCycle),
    longTasksOver50MsTotal: allLongTasks.filter(value => value > 50).length,
    commitsCaptured: allCommits.length,
    commitP95Ms: allCommits.length ? round(percentile(allCommits, 0.95)) : null,
    memoryAfterCyclesBytes,
    memoryByCycle,
    sessionsWithErrors: sessionsWithErrors + (moduleTourErrors.length && !errorsByCycle[errorsByCycle.length - 1]?.length ? 1 : 0),
    errorCount: errorsByCycle.flat().length + moduleTourErrors.length,
    errors: [...new Set([...errorsByCycle.flat(), ...moduleTourErrors])],
    restLastMinuteActiveMedian: median(restLastMinuteActivePerCycle),
    restLastMinuteActiveMax: Math.max(0, ...restLastMinuteActivePerCycle),
    totalRestActiveMedian: median(totalRestActivePerCycle),
    warmRequestsStable: warmStable,
    warmRequests: warmRequests,
    maxSocketPeak,
    socketsFinal: { active: network.sockets.active, opened: network.sockets.opened, closed: network.sockets.closed },
    moduleTour: {
      before: moduleTourBefore,
      after: moduleTourAfter,
      passes: tourPasses,
      timersDelta: moduleTourBefore && moduleTourAfter ? moduleTourAfter.timers - moduleTourBefore.timers : null,
      listenersDelta: moduleTourBefore && moduleTourAfter ? moduleTourAfter.listeners - moduleTourBefore.listeners : null,
      secondPassTimersDelta: tourPasses[1]?.timersDelta ?? null,
      secondPassListenersDelta: tourPasses[1]?.listenersDelta ?? null,
      errors: moduleTourErrors,
    },
    externalRequests: [...new Set(externalRequests)],
    unroutedExternal: [...new Set(unroutedExternal)],
    fixtureDiagnostics: fixtureDiagnostics.slice(diagnosticsStart),
    finalCycle,
    cyclesDetail: cycles,
  };
  await context.close();
  return summary;
}

const options = parseArgs();
const port = options.mode === 'dev' ? 3100 : 3101;
const server = await startServer(options.mode, port);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const results = [];
  for (const rows of options.rows) {
    const result = await runVariant(browser, `http://localhost:${port}/`, rows, options);
    results.push(result);
    console.log(`[${options.mode}] rows=${rows} done renderP95=${result.renderP95Ms}`);
  }
  const output = { generatedAt: new Date().toISOString(), platform: process.platform, mode: options.mode, options, results };
  mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
  writeFileSync(options.out, JSON.stringify(output, null, 2));
  console.log(JSON.stringify(output.results.map(result => ({
    rows: result.rows,
    mode: result.mode,
    initialJsGzipBytes: result.initialJsGzipBytes,
    coldStartMs: result.coldStartMs,
    warmReloadMedianMs: result.warmReloadMedianMs,
    renderP95Ms: result.renderP95Ms,
    actionP95Ms: result.actionP95Ms,
    longTasksOver50MsMedian: result.longTasksOver50MsMedian,
    longTasksOver50MsTotal: result.longTasksOver50MsTotal,
    commitsCaptured: result.commitsCaptured,
    memoryAfterCyclesBytes: result.memoryAfterCyclesBytes,
    restLastMinuteActiveMedian: result.restLastMinuteActiveMedian,
    sessionsWithErrors: result.sessionsWithErrors,
    maxSocketPeak: result.maxSocketPeak,
    moduleTour: result.moduleTour,
    warmRequestsStable: result.warmRequestsStable,
    fixtureDiagnostics: result.fixtureDiagnostics.length,
  })), null, 2));
} finally {
  await browser.close();
  server.kill();
}
