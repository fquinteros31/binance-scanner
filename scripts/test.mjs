import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testsDirectory = path.join(root, 'tests');
let files;
try {
  files = readdirSync(testsDirectory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.test.ts'))
    .map(entry => entry.name)
    .sort()
    .map(name => path.join(testsDirectory, name));
} catch (error) {
  console.error(`No se pudo leer ${testsDirectory}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
if (!files.length) {
  console.error('No se encontraron archivos *.test.ts en tests/');
  process.exit(1);
}
const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], { cwd: root, stdio: 'inherit', shell: false });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exitCode = result.status ?? 1;
