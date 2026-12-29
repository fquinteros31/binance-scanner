import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

test('B06: mínimo 80 con precio 100 da +25 % y al subir a 104 da +30 % sin otra consulta; rango inválido limpia la lectura en Caídas y Mi seguimiento', async ({ page }) => {
  test.setTimeout(120_000);
  const now = Date.parse('2026-10-22T15:35:20Z');
  await page.clock.install({ time: new Date(now) });
  await page.clock.pauseAt(new Date(now));
  const rangeCalls: URL[] = [];
  let failRange = false;
  const network = await fixture(page, {
    live: true,
    customKlines: (url, bars) => {
      if (url.searchParams.get('symbol') === 'AAAUSDT' && url.searchParams.get('interval') === '5m'
        && url.searchParams.has('startTime') && url.searchParams.has('endTime')
        && Number(url.searchParams.get('limit')) < 1000) {
        rangeCalls.push(url);
        if (failRange) return [];
        return bars.map(bar => { const copy = [...bar]; copy[3] = '80'; return copy; });
      }
      return bars;
    },
  });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await openScannerPanel(page, 'Columnas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const aaaRow = page.getByRole('row').filter({ hasText: 'AAA' });
  const date = page.getByLabel('Fecha del rango');
  const start = page.getByLabel('Inicio del rango');
  const end = page.getByLabel('Fin del rango');
  const calculate = page.getByRole('button', { name: 'Calcular rango', exact: true });
  await expect(page.getByText('Hora de Chile (America/Santiago)')).toBeVisible();
  await date.fill('2026-10-21');
  await start.fill('09:30');
  await end.fill('16:00');
  await calculate.click();
  await expect(page.getByText('Rango calculado: 1 correctos, 0 parciales, 0 fallidos')).toBeVisible();
  await expect(aaaRow).toContainText('+25.00%');
  await expect(aaaRow).toContainText(/mín\. 80(\.00)?/);
  expect(rangeCalls).toHaveLength(1);

  // Invertir el orden de las filas no reinicia la descarga.
  await main.getByRole('button', { name: /^Moneda/ }).click();
  await expect(aaaRow).toContainText('+25.00%');
  expect(rangeCalls).toHaveLength(1);

  // El precio cambia en vivo: la distancia se deriva del precio actual sin repetir la consulta.
  await network.update('104', '-6');
  await expect(aaaRow).toContainText('+30.00%');
  expect(rangeCalls).toHaveLength(1);

  // Un rango con minutos fuera de la grilla de 5 min no se redondea y borra la lectura anterior.
  await start.fill('09:32');
  await calculate.click();
  await expect(page.getByText('Solo se admiten horas alineadas con 5 min; no se redondea automáticamente.')).toBeVisible();
  await expect(aaaRow).not.toContainText('mín.');
  await expect(aaaRow).toContainText('Sin calcular');
  expect(rangeCalls).toHaveLength(1);

  // Un fallo se cuenta y se puede reintentar solo ese símbolo, sin repetir los resueltos.
  failRange = true;
  await date.fill('2026-10-19');
  await start.fill('09:30');
  await end.fill('16:00');
  await calculate.click();
  await expect(page.getByText('Rango calculado: 0 correctos, 0 parciales, 1 fallidos')).toBeVisible();
  await expect(aaaRow).toContainText('Sin calcular');
  expect(rangeCalls).toHaveLength(2);
  failRange = false;
  await page.getByRole('button', { name: 'Reintentar fallidos (1)', exact: true }).click();
  await expect(page.getByText('Rango calculado: 1 correctos, 0 parciales, 0 fallidos')).toBeVisible();
  await expect(aaaRow).toContainText('+30.00%');
  expect(rangeCalls).toHaveLength(3);

  // Repetir en Mi seguimiento (criptomonedas) con un rango distinto.
  await network.update('100', '-8');
  await openModule(page, 'Mi seguimiento');
  const watch = page.locator('section[aria-label="Mi seguimiento"]').filter({ hasText: 'criptomonedas' }).first();
  await expect(watch).toBeVisible();
  const rangeKlineCalls = (symbol: string) => network.calls.filter(url => url.searchParams.get('symbol') === symbol
    && url.searchParams.get('interval') === '5m' && url.searchParams.has('startTime') && url.searchParams.has('endTime')
    && Number(url.searchParams.get('limit')) < 1000).length;
  await watch.getByLabel('Fecha del rango').fill('2026-10-20');
  await watch.getByLabel('Inicio del rango').fill('09:30');
  await watch.getByLabel('Fin del rango').fill('16:00');
  await watch.getByRole('button', { name: 'Calcular rango', exact: true }).click();
  await expect(watch.getByText(/Rango calculado: 3 correctos, 0 parciales, 0 fallidos/)).toBeVisible();
  const btcCallsBeforeAdd = rangeKlineCalls('BTCUSDT');
  expect(btcCallsBeforeAdd).toBeGreaterThan(0);
  expect(rangeCalls).toHaveLength(3);

  // Agregar un símbolo conserva los ya resueltos y solo consulta el nuevo.
  await watch.getByLabel('Añadir moneda a seguimiento').fill('AAA');
  await watch.getByRole('button', { name: 'Añadir a seguimiento', exact: true }).click();
  const watchRow = watch.locator('#bstock-AAAUSDT');
  await expect(watchRow).toBeVisible();
  await expect(watch.getByText(/Rango calculado: 4 correctos, 0 parciales, 0 fallidos/)).toBeVisible();
  await expect(watchRow).toContainText('+25.00%');
  await expect(watchRow).toContainText(/mín\. 80(\.00)?/);
  expect(rangeKlineCalls('BTCUSDT')).toBe(btcCallsBeforeAdd);
  expect(rangeCalls).toHaveLength(4);
  await network.update('104', '-6');
  await expect(watchRow).toContainText('+30.00%');
  expect(rangeCalls).toHaveLength(4);
  await watch.getByLabel('Inicio del rango').fill('09:32');
  await watch.getByRole('button', { name: 'Calcular rango', exact: true }).click();
  await expect(watch.getByText('Solo se admiten horas alineadas con 5 min; no se redondea automáticamente.')).toBeVisible();
  await expect(watchRow).not.toContainText('mín.');
  await expect(watchRow).toContainText('Sin calcular');
  expect(rangeCalls).toHaveLength(4);
  expect(network.errors).toEqual([]);
});
