import assert from 'node:assert/strict';
import test from 'node:test';
import { tableMarkdown } from '../src/utils/tableMarkdown';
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
