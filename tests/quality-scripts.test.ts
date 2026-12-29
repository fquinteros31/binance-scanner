import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
const lock = JSON.parse(readFileSync(`${root}/package-lock.json`, 'utf8'));

test('H06 check encadena typecheck, pruebas Node y build; quick/full/cross quedan separados de la suite obligatoria', () => {
  assert.equal(pkg.scripts.check, 'node scripts/check.mjs');
  assert.equal(pkg.scripts.typecheck, 'node node_modules/typescript/bin/tsc --noEmit');
  assert.equal(pkg.scripts['typecheck:strict'], 'node node_modules/typescript/bin/tsc -p tsconfig.strict.json');
  assert.equal(pkg.scripts['test:ui:quick'], 'node scripts/ui-tests.mjs quick');
  assert.equal(pkg.scripts['test:ui:full'], 'node scripts/ui-tests.mjs full');
  assert.equal(pkg.scripts['test:ui:cross'], 'node scripts/cross-browser.mjs');
  assert.equal(pkg.scripts['test:ui'], 'node node_modules/@playwright/test/cli.js test');
  const check = readFileSync(`${root}/scripts/check.mjs`, 'utf8');
  assert.match(check, /'typecheck'/);
  assert.match(check, /'typecheck:strict'/);
  assert.match(check, /'test'/);
  assert.match(check, /'build'/);
  assert.match(check, /shell: false/);
  assert.ok(existsSync(`${root}/playwright.cross-browser.config.ts`));
  assert.match(readFileSync(`${root}/scripts/ui-tests.mjs`, 'utf8'), /test-results.*ui-runs/);
});

test('H06 Vite y plugins de build quedan solo en devDependencies y el lockfile raíz coincide', () => {
  for (const name of ['vite', '@vitejs/plugin-react', '@tailwindcss/vite']) {
    assert.equal(pkg.dependencies[name], undefined, `${name} no debe estar en dependencies`);
    assert.ok(pkg.devDependencies[name], `${name} debe estar en devDependencies`);
    assert.equal(lock.packages[''].dependencies[name], undefined);
    assert.equal(lock.packages[''].devDependencies[name], pkg.devDependencies[name]);
    assert.equal(lock.packages[`node_modules/${name}`].dev, true, `${name} debe quedar marcado como dependencia de desarrollo`);
  }
  for (const name of ['react', 'react-dom', 'lucide-react', 'motion']) {
    assert.ok(pkg.dependencies[name]);
    assert.equal(pkg.devDependencies[name], undefined);
  }
});
