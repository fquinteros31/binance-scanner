import assert from 'node:assert/strict';
import test from 'node:test';
import { MarkdownSizeWriter, markdownBytes } from '../src/historical/markdownSize';

async function writeAll(limit: number, header: string, chunks: string[]) {
  const files: string[] = [];
  let current = '';
  const writer = new MarkdownSizeWriter({
    open: async (_index, text) => { current = text; },
    write: async text => { current += text; },
    close: async () => { files.push(current); },
  }, limit);
  await writer.start(header);
  for (const chunk of chunks) await writer.append(chunk);
  await writer.finish();
  return files;
}
const dataRows = (files: string[], pattern: RegExp) => files.flatMap(file => file.match(pattern) ?? []);

test('H03 respeta un límite exacto con fila multibyte cercana y no corta la fila', async () => {
  const header = '# Corto - Parte 1 de 1', outHeader = '# Corto - Parte 000001\n';
  const asset = '## [AAA](https://example.test)\n', table = '| Fila | Valor |\n|---|---|\n';
  const row = `| áéíóú 😀 ${'ñ'.repeat(30)} |\n`, row2 = '| b | c |\n';
  const limit = markdownBytes(outHeader + asset + table + row);
  const files = await writeAll(limit, header, [asset + table + row + row2]);
  assert.equal(files.length, 2);
  assert.equal(markdownBytes(files[0]), limit);
  assert.ok(files[0].includes(row));
  assert.ok(files[1].includes(row2));
  assert.match(files[1], /^# Corto - Parte 000002\n## \[AAA\]\(https:\/\/example\.test\)\n\| Fila \| Valor \|\n\|---\|---\|/);
  for (const file of files) assert.ok(markdownBytes(file) <= limit);
  assert.deepEqual(dataRows(files, /^\| (?:áéíóú|b) .*\n/gm), [row, row2]);
});

test('H03 una fila individual imposible explica tamaño, límite y acción recuperable', async () => {
  const header = '# Corto - Parte 1 de 1', row = `| 😀${'ñ'.repeat(200)} |\n`;
  const writer = new MarkdownSizeWriter({ open: async () => {}, write: async () => {}, close: async () => {} }, 120);
  await writer.start(header);
  await assert.rejects(writer.append(row), error => {
    const message = (error as Error).message;
    assert.match(message, /Una fila supera el tamaño máximo del archivo/);
    assert.match(message, /\d+ B > 120 B/);
    assert.match(message, /Reduce el intervalo o la longitud de la fila/);
    assert.match(message, /inicio: \| 😀/);
    return true;
  });
  const small = new MarkdownSizeWriter({ open: async () => {}, write: async () => {}, close: async () => {} }, 10);
  await assert.rejects(small.start(header), /encabezados superan el tamaño máximo del archivo \(\d+ B >= 10 B\)/);
});

test('H03 al saltar a un activo nuevo el encabezado no queda huérfano y la parte siguiente lo repite si hace falta', async () => {
  const header = '# Asset - Parte 1 de 1', outHeader = '# Asset - Parte 000001\n';
  const sectionA = '## [AAA](x)\n| Fila | Valor |\n|---|---|\n| 1 | a |\n| 2 | b |\n';
  const sectionB = '\n## [BBB](x)\n| Fila | Valor |\n|---|---|\n| 1 | c |\n';
  const limit = markdownBytes(outHeader + sectionA) + markdownBytes('## [BBB](x)\n') - 1;
  const files = await writeAll(limit, header, [sectionA, sectionB]);
  assert.equal(files.length, 2);
  assert.ok(files[0].includes('## [AAA](x)'));
  assert.ok(!files[0].includes('## [BBB](x)'));
  assert.match(files[1], /^# Asset - Parte 000002\n## \[BBB\]\(x\)\n\| Fila \| Valor \|\n\|---\|---\|\n\| 1 \| c \|\n/);
  assert.deepEqual(dataRows(files, /^\| \d \| [abc] \|\n/gm), ['| 1 | a |\n', '| 2 | b |\n', '| 1 | c |\n']);

  const table = '| Fila | Valor |\n|---|---|\n';
  const headerPlusTable = '## [BBB](x)\n' + table;
  const limitInside = markdownBytes(outHeader + sectionA + headerPlusTable + '| 1 | c |\n') - 1;
  const split = await writeAll(limitInside, header, [sectionA, sectionB]);
  assert.equal(split.length, 2);
  assert.ok(split[0].includes('## [BBB](x)'));
  assert.ok(!split[0].includes('| 1 | c |'));
  assert.ok(split[1].includes('## [BBB](x)\n| Fila | Valor |\n|---|---|\n| 1 | c |'));
  assert.deepEqual(dataRows(split, /^\| \d \| [abc] \|\n/gm), ['| 1 | a |\n', '| 2 | b |\n', '| 1 | c |\n']);
});

test('H03 al cortar una tabla compactada se repite el encabezado de tabla y la fila compactada permanece intacta', async () => {
  const header = '# Compacto - Parte 1 de 1', outHeader = '# Compacto - Parte 000001\n';
  const asset = '## [AAA](x)\n', table = '| Fecha | Estado | Intervalos |\n|---|---|---|\n';
  const rows = Array.from({ length: 3 }, (_, index) => `| 2026-09-29 10:0${index} | COMPLETO | 4 |\n`);
  const compact = '| 2026-09-29 11:00 | COMPLETO | 8 | SIN_MOVIMIENTO · 8 |\n';
  const limit = markdownBytes(outHeader + asset + table + rows.join('') + compact) - 1;
  const files = await writeAll(limit, header, [asset + table + rows.join('') + compact]);
  assert.equal(files.length, 2);
  assert.ok(!files[0].includes('SIN_MOVIMIENTO'));
  assert.match(files[1], /^# Compacto - Parte 000002\n## \[AAA\]\(x\)\n\| Fecha \| Estado \| Intervalos \|\n\|---\|---\|---\|\n\| 2026-09-29 11:00 \| COMPLETO \| 8 \| SIN_MOVIMIENTO · 8 \|\n$/);
  assert.deepEqual(dataRows(files, /^\| 2026-.*\n/gm), [...rows, compact]);
  for (const file of files) assert.ok(markdownBytes(file) <= limit);
});
