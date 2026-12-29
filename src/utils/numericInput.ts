export type DecimalParseResult = { value?: number; error?: string; empty?: boolean };

// Acepta un único separador decimal (punto o coma) y un signo % final.
// No interpreta separadores de miles ni divide por 100: "2 %" y "2" valen 2;
// "0,02 %" y "0.02" valen 0,02.
export function parseDecimalDraft(text: string, options: { min?: number; max?: number } = {}): DecimalParseResult {
  let body = text.trim();
  if (!body) return { value: undefined, empty: true };
  if (body.endsWith('%')) body = body.slice(0, -1).trim();
  if (!body || body.includes('%') || /\s/.test(body)) return { error: 'Usa un número sin espacios internos.' };
  if (body.includes(',') && body.includes('.')) return { error: 'Usa un solo separador decimal: punto o coma, no ambos.' };
  if ((body.match(/[.,]/g) ?? []).length > 1) return { error: 'Usa un solo separador decimal, sin separadores de miles.' };
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(body)) return { error: 'Escribe un número válido, por ejemplo 12,5.' };
  const value = Number(body.replace(',', '.'));
  if (!Number.isFinite(value)) return { error: 'Escribe un número válido, por ejemplo 12,5.' };
  if (options.min !== undefined && value < options.min) return { error: `El valor mínimo es ${options.min}.` };
  if (options.max !== undefined && value > options.max) return { error: `El valor máximo es ${options.max}.` };
  return { value };
}
