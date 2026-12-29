import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firefox, webkit } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const summaryDir = path.join(root, 'test-results', 'ui-runs', `${stamp}-cross-browser`);
mkdirSync(summaryDir, { recursive: true });
const summary = { node: process.version, platform: process.platform, arch: process.arch, startedAt: new Date().toISOString(), browsers: {} };
let failed = false;
for (const [name, browserType] of [['firefox', firefox], ['webkit', webkit]]) {
  let executable = '';
  try { executable = browserType.executablePath(); } catch { /* sin ruta */ }
  if (!executable || !existsSync(executable)) {
    summary.browsers[name] = { status: 'omitido', reason: 'navegador no instalado' };
    console.log(`[cross] ${name}: no instalado; se omite (Chrome sigue siendo la referencia obligatoria)`);
    continue;
  }
  const outputDir = path.join(summaryDir, name);
  mkdirSync(outputDir, { recursive: true });
  console.log(`[cross] ${name}: ejecutando perfil opcional en ${outputDir}`);
  const result = spawnSync(process.execPath, [cli, 'test', '-c', 'playwright.cross-browser.config.ts', '--project', name, '--reporter=line', '--output', outputDir], { cwd: root, stdio: 'inherit', shell: false });
  const status = result.error ? 1 : result.status ?? 1;
  summary.browsers[name] = { status: status === 0 ? 'ok' : 'falló', exitCode: status, outputDir };
  if (status !== 0) failed = true;
}
writeFileSync(path.join(summaryDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
if (failed) process.exitCode = 1;
