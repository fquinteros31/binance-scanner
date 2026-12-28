import { isExchangeAsset } from './assets';
export function sharedPins(saved: unknown): string[] {
  const values = Array.isArray(saved) ? saved : saved && typeof saved === 'object' ? Object.values(saved).flatMap(v => Array.isArray(v) ? v : []) : [];
  return [...new Set(values.filter((v): v is string => typeof v === 'string' && /^[A-Z0-9]+USDT$/.test(v) && !isExchangeAsset(v.slice(0, -4))))];
}
