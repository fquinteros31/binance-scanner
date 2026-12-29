import { expect, test } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('E08: copia fija con dos tablas, IDs únicos, un solo control accesible, redimensionado, scroll lateral, orden y Tab', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const fixture = document.createElement('section');
    fixture.id = 'sticky-header-fixture';
    fixture.innerHTML = `<button id="before-table">Antes de tablas</button><div style="height:900px"></div><div id="fixture-scroller" style="width:min(420px,80vw);overflow-x:auto"><table style="width:900px"><thead><tr><th scope="col" id="fixture-th" style="width:300px;background:#0f172a"><button id="fixture-sort">Ordenar símbolo</button></th><th scope="col" style="width:300px;background:#0f172a">Cambio</th><th scope="col" style="width:300px;background:#0f172a">Volumen</th></tr></thead><tbody>${Array.from({ length: 80 }, (_, index) => `<tr style="height:32px"><td>MONEDA${index}</td><td>${index}%</td><td>1000</td></tr>`).join('')}</tbody></table></div><div style="height:400px"></div><table id="fixture-plain"><thead><tr><th scope="col" style="background:#0f172a">Encabezado sin scroll propio</th><th scope="col" style="background:#0f172a"><button id="fixture-sort-2">Ordenar activo</button></th></tr></thead><tbody>${Array.from({ length: 80 }, (_, index) => `<tr style="height:32px"><td>ACTIVO${index}</td><td>Dato</td></tr>`).join('')}</tbody></table><div style="height:1200px"></div>`;
    main.appendChild(fixture);
    const sort = fixture.querySelector('#fixture-sort') as HTMLButtonElement;
    sort.addEventListener('click', () => {
      document.body.dataset.testSorted = String(Number(document.body.dataset.testSorted ?? '0') + 1);
      sort.closest('th')?.setAttribute('aria-sort', 'descending');
      sort.textContent = 'Ordenar símbolo ↓';
    });
    const sort2 = fixture.querySelector('#fixture-sort-2') as HTMLButtonElement;
    sort2.addEventListener('click', () => { document.body.dataset.testSorted2 = String(Number(document.body.dataset.testSorted2 ?? '0') + 1); });
  });
  await page.evaluate(() => { const table = document.querySelector('#fixture-scroller table')!; window.scrollTo(0, table.getBoundingClientRect().top + window.scrollY + 120); });
  const floating = page.locator('[data-sticky-table-header]');
  await expect(floating).toBeVisible();
  await expect(floating).toHaveAttribute('aria-hidden', 'true');
  expect(await page.locator('#fixture-sort').count()).toBe(1);
  expect(await floating.locator('#fixture-sort').count()).toBe(0);
  expect(await floating.locator('[id]').count()).toBe(0);
  await expect(page.getByRole('button', { name: 'Ordenar símbolo' })).toHaveCount(1);
  expect(await floating.locator('button').first().getAttribute('tabindex')).toBe('-1');

  // Clic en la copia: redirige exactamente una vez al botón real y no toma foco.
  await floating.locator('th button').first().click();
  await expect.poll(() => page.evaluate(() => document.body.dataset.testSorted)).toBe('1');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-sticky-table-header]'))).toBe(false);
  await expect(page.locator('#fixture-th')).toHaveAttribute('aria-sort', 'descending');
  await expect(floating).toContainText('Ordenar símbolo ↓');

  await page.evaluate(() => { document.querySelector('#fixture-scroller')!.scrollLeft = 140; });
  await expect.poll(() => floating.locator('table').evaluate(table => table.style.transform)).toBe('translateX(-140px)');

  // Redimensionar actualiza la anchura de la copia tras recolocar la vista.
  await page.setViewportSize({ width: 500, height: 720 });
  await page.evaluate(() => { const table = document.querySelector('#fixture-scroller table')!; window.scrollTo(0, table.getBoundingClientRect().top + window.scrollY + 120); });
  await expect(floating).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const scroller = document.querySelector('#fixture-scroller')!.getBoundingClientRect();
    const overlay = document.querySelector('[data-sticky-table-header]')!.getBoundingClientRect();
    return Math.abs(scroller.width - overlay.width) <= 1;
  })).toBe(true);
  const margin = await page.locator('#fixture-sort').evaluate(element => parseFloat(getComputedStyle(element).scrollMarginTop));
  expect(margin).toBeGreaterThan(0);

  // Tab recorre los encabezados reales (nunca la copia) en ambas tablas.
  await page.locator('#before-table').focus();
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('fixture-sort');
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('fixture-sort-2');

  // La copia se oculta al terminar la tabla y aparece con la segunda.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => { const table = document.querySelector('#fixture-scroller table')!; window.scrollTo(0, table.getBoundingClientRect().bottom + window.scrollY + 100); });
  await expect(floating).toBeHidden();
  await page.evaluate(() => { const table = document.querySelector('#fixture-plain')!; window.scrollTo(0, table.getBoundingClientRect().top + window.scrollY + 120); });
  await expect(floating).toBeVisible();
  await expect(floating).toContainText('Encabezado sin scroll propio');
  await expect(page.getByRole('button', { name: 'Ordenar activo' })).toHaveCount(1);
  await floating.locator('th button').click();
  await expect.poll(() => page.evaluate(() => document.body.dataset.testSorted2)).toBe('1');
});

test('E08: la copia se oculta al abrir el detalle y el encabezado real conserva scope, nombre único y aria-sort', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await network.updateOther('BBBUSDT', '110', '-8');
  await expect(main.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  const headerAudit = await main.locator('table thead').evaluate(head => {
    const cells = [...head.querySelectorAll('th')];
    return {
      scopes: cells.every(cell => cell.getAttribute('scope') === 'col'),
      names: [...head.querySelectorAll('button')].map(button => button.getAttribute('aria-label') || button.textContent?.trim() || ''),
      sorts: cells.filter(cell => cell.hasAttribute('aria-sort')).length,
    };
  });
  expect(headerAudit.scopes).toBe(true);
  expect(new Set(headerAudit.names).size).toBe(headerAudit.names.length);
  expect(headerAudit.names).toContain('Ordenar por estrellas');
  expect(headerAudit.sorts).toBe(1);

  await page.evaluate(() => {
    const filler = document.createElement('div');
    filler.style.height = '1200px';
    document.querySelector('main')!.appendChild(filler);
    const table = document.querySelector('section[aria-label="Tabla principal"] table')!;
    window.scrollTo(0, table.getBoundingClientRect().top + window.scrollY + 120);
  });
  const floating = page.locator('[data-sticky-table-header]');
  await expect(floating).toBeVisible();
  await page.getByRole('button', { name: 'BBB', exact: true }).click();
  await expect(floating).toBeHidden();
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(floating).toBeVisible();
  expect(network.errors).toEqual([]);
});
