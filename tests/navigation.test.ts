import test from 'node:test';
import assert from 'node:assert/strict';
import { getScreenCapabilities, initialScreen, initialScannerModule, scannerDestination, scannerModules, type Destination } from '../src/navigation';

test('F01: getScreenCapabilities declara una sola pantalla activa y la tabla de compatibilidad', () => {
  assert.deepEqual(initialScreen, { kind: 'markets' });
  assert.equal(initialScannerModule, 'dips');
  const markets = getScreenCapabilities(initialScreen);
  assert.equal(markets.marketsActive, true);
  assert.equal(markets.scannerActive, false);
  assert.equal(markets.scanEnabled, false);
  assert.equal(markets.dataEnabled, false);
  assert.equal(markets.activeModule, 'dips');

  for (const module of scannerModules) {
    const caps = getScreenCapabilities(scannerDestination(module), 'pumps');
    assert.equal(caps.activeModule, module);
    assert.equal(caps.scannerActive, true);
    assert.equal(caps.scanEnabled, true);
    assert.equal(caps.dataEnabled, true);
    assert.equal(caps.marketsActive, false);
    assert.equal(caps.reportsActive, false);
    assert.equal([caps.bstocksActive, caps.watchActive, caps.reportsPageActive, caps.largeCandlesActive].every(value => value === false), true);
  }

  const bstocks = getScreenCapabilities({ kind: 'bstocks' }, 'bottoms');
  assert.equal(bstocks.bstocksActive, true);
  assert.equal(bstocks.scanEnabled, false);
  assert.equal(bstocks.dataEnabled, true);
  assert.equal(bstocks.activeModule, 'bottoms');

  const watch = getScreenCapabilities({ kind: 'watch' }, 'pace');
  assert.equal(watch.watchActive, true);
  assert.equal(watch.scanEnabled, false);
  assert.equal(watch.dataEnabled, true);

  const reports = getScreenCapabilities({ kind: 'reports' }, 'dips');
  assert.equal(reports.reportsPageActive, true);
  assert.equal(reports.reportsActive, true);
  assert.equal(reports.largeCandlesActive, false);
  assert.equal(reports.scanEnabled, false);
  assert.equal(reports.dataEnabled, false);

  const large = getScreenCapabilities({ kind: 'largeCandles' }, 'dips');
  assert.equal(large.largeCandlesActive, true);
  assert.equal(large.reportsActive, true);
  assert.equal(large.reportsPageActive, false);
  assert.equal(large.scanEnabled, false);
  assert.equal(large.dataEnabled, false);

  const otherDestinations: Destination[] = [{ kind: 'reports' }, { kind: 'largeCandles' }, { kind: 'bstocks' }, { kind: 'watch' }];
  for (const destination of [initialScreen, ...scannerModules.map(scannerDestination), ...otherDestinations]) {
    const caps = getScreenCapabilities(destination);
    const active = [caps.scannerActive, caps.marketsActive, caps.reportsPageActive, caps.largeCandlesActive, caps.bstocksActive, caps.watchActive].filter(Boolean).length;
    assert.equal(active, 1, `un solo destino activo para ${destination.kind}`);
  }
});
