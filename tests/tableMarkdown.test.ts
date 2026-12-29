import assert from 'node:assert/strict';
import test from 'node:test';
import { exportRows, tableMarkdown } from '../src/utils/tableMarkdown';
import { chileToUtc } from '../src/historical/time';

test('table export preserves visible row order and escapes Markdown cells',()=>{
  const at=chileToUtc('2026-10-01','10:20');
  const content=tableMarkdown('Tabla Custom-date',['Símbolo','Estado | detalle'],[['AAAUSDT','Primero\n+2.1%'],['BBBUSDT','Baja | recupera'] ],at,['Horario: 10:30–hora actual.']);
  assert.match(content,/Horario: 10:30–hora actual/);
  assert.match(content,/\| Símbolo \| Estado \\\| detalle \|/);
  assert.ok(content.indexOf('AAAUSDT')<content.indexOf('BBBUSDT'));
  assert.match(content,/Primero<br>\+2\.1%/);
  assert.match(content,/Baja \\\| recupera/);
});

test('H05: exportRows conserva columnas, orden, cero, ausencia y escapa texto de usuario', () => {
  const at = chileToUtc('2026-10-01', '10:20');
  type Row = { symbol: string; value: number | undefined; note: string };
  const rows: Row[] = [
    { symbol: 'CCC', value: 0, note: 'A|B <b>x</b> & tilde á é emoji 🚀\nsegunda <br> línea' },
    { symbol: 'AAA', value: -2.5, note: 'normal' },
    { symbol: 'SIN', value: undefined, note: '' },
  ];
  const columns = [
    { label: 'Moneda', exportText: (row: Row) => row.symbol },
    { label: 'Valor (%)', exportText: (row: Row) => row.value === undefined ? '-' : String(row.value) },
    { label: 'Nota', exportText: (row: Row) => row.note || '-' },
  ];
  const markdown = exportRows({ title: 'Prueba | tabla', columns, rows, context: ['Contexto <seguro>'], at });
  const headerLine = markdown.split('\n').find(line => line.startsWith('| Moneda |'));
  assert.equal(headerLine, '| Moneda | Valor (%) | Nota |');
  assert.match(markdown, /# Prueba \| tabla/);
  assert.match(markdown, /- Contexto <seguro>/);
  assert.match(markdown, /- Filas visibles: 3\./);
  const dataLines = markdown.split('\n').filter(line => /^\| (CCC|AAA|SIN) \|/.test(line));
  assert.deepEqual(dataLines.map(line => line.split('|')[1]?.trim()), ['CCC', 'AAA', 'SIN']);
  assert.ok(dataLines[0].includes('| 0 |'));
  assert.ok(dataLines[0].includes('A\\|B &lt;b&gt;x&lt;/b&gt; &amp; tilde á é emoji 🚀<br>segunda &lt;br&gt; línea'));
  assert.ok(dataLines[0].includes('A\\|B'));
  assert.ok(dataLines[1].includes('| -2.5 |'));
  assert.ok(dataLines[2].includes('| - | - |'));
  assert.ok(markdown.includes('(America/Santiago)') && markdown.includes('UTC'));
  // La instantánea no cambia aunque la colección original se modifique después.
  rows.push({ symbol: 'TARDÍO', value: 9, note: 'no debe aparecer' });
  assert.ok(!markdown.includes('TARDÍO'));
  const empty = exportRows({ title: 'Vacía', columns, rows: [], at });
  assert.match(empty, /- Filas visibles: 0\./);
  assert.equal(empty.split('\n').filter(line => line.startsWith('|')).length, 2);
});
