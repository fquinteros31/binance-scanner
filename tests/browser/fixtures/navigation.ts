import { expect, type Locator, type Page } from '@playwright/test';

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Navega por el nombre accesible del módulo, sin depender de posiciones ni clases.
export async function openModule(page: Page, name: string): Promise<Locator> {
  const modules = page.getByRole('tablist', { name: 'Módulos del escáner' });
  const tab = modules.getByRole('tab', { name: new RegExp(`^${escapeRegExp(name)}`) });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return tab;
}
