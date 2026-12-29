import { chileDate, chileTime, compactChileHour, utcLabel } from '../historical/time';

const cell = (value: string) => value.trim().replace(/\r\n?/g, '\n')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/\\/g, '\\\\').replace(/\|/g, '\\|')
  .replace(/\n+/g, '<br>');

export type ExportColumn<T> = { label: string; exportText: (row: T, index: number) => string };
export type ExportRowsInput<T> = { title: string; columns: Array<ExportColumn<T>>; rows: readonly T[]; context?: string[]; at: number };

export function tableMarkdown(title: string, headers: string[], rows: string[][], at: number, context: string[] = []): string {
  const cleanHeaders = headers.map(cell);
  return [
    `# ${title}`, '',
    `- Exportado: ${chileDate(at)} ${chileTime(at)} (America/Santiago) / ${utcLabel(at)}.`,
    `- Filas visibles: ${rows.length}.`,
    '- Datos de la tabla en el momento de la descarga; los precios pueden cambiar después.',
    ...context.map(line => `- ${line}`), '',
    `| ${cleanHeaders.join(' | ')} |`,
    `| ${cleanHeaders.map(() => '---').join(' | ')} |`,
    ...rows.map(row => `| ${headers.map((_, index) => cell(row[index] ?? '')).join(' | ')} |`), '',
  ].join('\n');
}

// Construye el Markdown con la instantánea ya congelada de columnas y filas visibles.
export function exportRows<T>({ title, columns, rows, context = [], at }: ExportRowsInput<T>): string {
  const headers = columns.map(column => column.label);
  const cells = rows.map((row, index) => columns.map(column => {
    const value = column.exportText(row, index);
    return value === undefined || value === null ? '-' : String(value);
  }));
  return tableMarkdown(title, headers, cells, at, context);
}

export function downloadMarkdown(markdown: string, prefix: string, at: number): void {
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${prefix}_${chileDate(at).replaceAll('-', '')}_${compactChileHour(at)}.md`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadRows<T>(input: ExportRowsInput<T> & { prefix: string }): void {
  const { prefix, ...rowsInput } = input;
  downloadMarkdown(exportRows(rowsInput), prefix, input.at);
}

export function downloadVisibleTable(table: HTMLTableElement | null, title: string, prefix: string, context: string[] = []): void {
  if (!table) return;
  const headers = Array.from(table.tHead?.rows[0]?.cells ?? []).map(element => (element as HTMLElement).innerText);
  if (!headers.length) return;
  const rows = Array.from(table.tBodies).flatMap(body => Array.from(body.rows))
    .map(row => Array.from(row.cells).flatMap(element => [(element as HTMLElement).innerText, ...Array(Math.max(0, element.colSpan - 1)).fill('')]))
    .filter(row => row.length === headers.length);
  const at = Date.now();
  downloadMarkdown(tableMarkdown(title, headers, rows, at, context), prefix, at);
}
