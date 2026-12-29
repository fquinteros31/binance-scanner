import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const steps = [
  ['typecheck', [tsc, '--noEmit']],
  ['typecheck:strict', [tsc, '-p', path.join(root, 'tsconfig.strict.json')]],
  ['test', [path.join(root, 'scripts', 'test.mjs')]],
  ['build', [path.join(root, 'scripts', 'build.mjs')]],
];
for (const [name, args] of steps) {
  console.log(`\n[check] ${name}`);
  const started = Date.now();
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', shell: false });
  if (result.error) {
    console.error(`[check] ${name}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[check] ${name} falló con código ${result.status ?? 1}`);
    process.exit(result.status ?? 1);
  }
  console.log(`[check] ${name} OK (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}
