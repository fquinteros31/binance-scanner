import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AsyncState } from '../src/components/ui/AsyncState';

const render = (props: Parameters<typeof AsyncState>[0]) => renderToStaticMarkup(createElement(AsyncState, props));

test('E10: AsyncState cubre las variantes de la tabla y anuncia sólo cambios relevantes', () => {
  const initial = render({ variant: 'initial', progress: { done: 4, total: 10 } });
  assert.match(initial, /role="status"/);
  assert.match(initial, /Verificando pares Spot\./);
  assert.match(initial, /4 de 10 procesados/);
  assert.match(initial, /aria-busy="true"/);

  const partial = render({ variant: 'partial', progress: { done: 83, total: 120 }, errors: 4, onAction: () => {} });
  assert.match(partial, /83 de 120 analizados · 4 con error/);
  assert.match(partial, /Ver errores y reintentar fallidos/);

  const empty = render({ variant: 'empty', onAction: () => {} });
  assert.match(empty, /Ningún par cumple estos filtros/);
  assert.match(empty, /Quitar filtros de vista/);

  const coverage = render({ variant: 'no-coverage', onAction: () => {} });
  assert.match(coverage, /Faltan 3 velas para calcular el mínimo/);
  assert.match(coverage, /Ver período y volver a consultar/);

  const stale = render({ variant: 'stale', onAction: () => {} });
  assert.match(stale, /Última lectura válida hace 2 min/);
  assert.match(stale, /Mostrar fecha y reintentar/);

  const limited = render({ variant: 'limited' });
  assert.match(limited, /Reintento disponible en 01:12/);
  assert.match(limited, /aria-live="off"/);
  assert.doesNotMatch(limited, /<button/);

  const storage = render({ variant: 'storage', onAction: () => {} });
  assert.match(storage, /role="alert"/);
  assert.match(storage, /El servidor local de reportes no está disponible/);
  assert.match(storage, /Ver instrucciones y comprobar de nuevo/);

  const custom = render({ variant: 'stale', title: 'Título propio', detail: 'Detalle', onAction: () => {}, actionLabel: 'Reintentar' });
  assert.match(custom, /Título propio/);
  assert.match(custom, /Detalle/);
  assert.match(custom, /Reintentar/);
  const noAction = render({ variant: 'empty' });
  assert.doesNotMatch(noAction, /<button/);
});
