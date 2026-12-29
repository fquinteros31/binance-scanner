import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] === 'full' ? 'full' : 'quick';
const quickSpecs = [
  'tests/browser/lazyScreens.spec.ts',
  'tests/browser/reportPolling.spec.ts',
  'tests/browser/persistentCache.spec.ts',
];
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const outputDir = path.join(root, 'test-results', 'ui-runs', `${stamp}-${mode}`);
mkdirSync(outputDir, { recursive: true });

let browserVersion = 'no disponible';
try {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  browserVersion = browser.version();
  await browser.close();
} catch { /* La suite reportará el fallo de Chrome si no está instalado. */ }

const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const args = [
  cli, 'test',
  ...(mode === 'quick' ? quickSpecs : []),
  '--reporter=line',
  '--output', outputDir,
];
const started = Date.now();
console.log(`[ui:${mode}] Node ${process.version} · ${process.platform}/${process.arch} · Chrome ${browserVersion}`);
console.log(`[ui:${mode}] salida aislada: ${outputDir}`);
const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', shell: false });
const durationMs = Date.now() - started;
const status = result.error ? 1 : result.status ?? 1;
const artifactBytes = directoryBytes(outputDir);
const metadata = {
  mode, node: process.version, platform: process.platform, arch: process.arch, chrome: browserVersion,
  playwright: packageVersion('@playwright/test'), startedAt: new Date(started).toISOString(), durationMs,
  exitCode: status, outputDir, artifactBytes, quickSpecs: mode === 'quick' ? quickSpecs : undefined,
};
writeFileSync(path.join(outputDir, 'run-metadata.json'), JSON.stringify(metadata, null, 2), 'utf8');
if (result.error) console.error(`[ui:${mode}] ${result.error.message}`);
console.log(`[ui:${mode}] ${status === 0 ? 'OK' : `FALLÓ (código ${status})`} · ${(durationMs / 1000).toFixed(1)} s · ${artifactBytes} bytes en trazas · ${outputDir}`);
process.exitCode = status;

function directoryBytes(directory) {
  if (!existsSync(directory)) return 0;
  let total = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) total += directoryBytes(full);
    else if (entry.isFile()) total += statSync(full).size;
  }
  return total;
}
function packageVersion(name) {
  try {
    const pathName = path.join(root, 'node_modules', name, 'package.json');
    return existsSync(pathName) ? JSON.parse(readFileSync(pathName, 'utf8')).version ?? 'desconocida' : 'no disponible';
  } catch { return 'no disponible'; }
}
