import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDecimalDraft } from '../src/utils/numericInput';

test('E10: borradores numéricos aceptan coma o punto, rechazan ambigüedad y no convierten vacío en cero', () => {
  assert.deepEqual(parseDecimalDraft(''), { value: undefined, empty: true });
  assert.deepEqual(parseDecimalDraft('   '), { value: undefined, empty: true });
  assert.deepEqual(parseDecimalDraft('2'), { value: 2 });
  assert.deepEqual(parseDecimalDraft('2 %'), { value: 2 });
  assert.deepEqual(parseDecimalDraft('2%'), { value: 2 });
  assert.deepEqual(parseDecimalDraft('0,02'), { value: 0.02 });
  assert.deepEqual(parseDecimalDraft('0.02%'), { value: 0.02 });
  assert.deepEqual(parseDecimalDraft('1,5'), { value: 1.5 });
  assert.deepEqual(parseDecimalDraft('-3.25'), { value: -3.25 });
  assert.ok(parseDecimalDraft('1,234.5').error);
  assert.ok(parseDecimalDraft('1.234,5').error);
  assert.ok(parseDecimalDraft('1,2,3').error);
  assert.ok(parseDecimalDraft('12 34').error);
  assert.ok(parseDecimalDraft('abc').error);
  assert.ok(parseDecimalDraft('--2').error);
  assert.ok(parseDecimalDraft('2%%').error);
  assert.ok(parseDecimalDraft('150', { min: 0, max: 100 }).error);
  assert.deepEqual(parseDecimalDraft('100', { min: 0, max: 100 }), { value: 100 });
});
