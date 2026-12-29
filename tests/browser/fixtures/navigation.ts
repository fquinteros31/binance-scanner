import { expect, type Locator, type Page } from '@playwright/test';

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Navega por el nombre accesible del módulo, sin depender de posiciones ni clases.
export async function openMonitors(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: /^Monitores/ });
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

export async function openScannerPanel(page: Page, name: 'Filtros' | 'Columnas' | 'Alertas'): Promise<Locator> {
  const toolbar = page.getByTestId('scanner-toolbar');
  const toggle = toolbar.getByRole('button', { name: new RegExp(`^${name}( \\(\\d+\\))?$`) });
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  return page.locator(`#scanner-panel-${name.toLowerCase()}`);
}

export async function openModule(page: Page, name: string): Promise<Locator> {
  const modules = page.getByRole('tablist', { name: 'Módulos del escáner' });
  const tab = modules.getByRole('tab', { name: new RegExp(`^${escapeRegExp(name)}`) });
  if (!(await tab.isVisible().catch(() => false))) {
    const toggle = page.getByRole('button', { name: /^Todos los módulos/ });
    if (await toggle.isVisible().catch(() => false) && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  }
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return tab;
}
