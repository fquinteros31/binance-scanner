// Exact base assets: never exclude by substring or by the USDT quote asset.
// Curated stablecoins and fiat currencies; update when new issuers are listed.
const exchangeAssets = new Set([
  // Additional exclusions explicitly requested by the user (BTTC is not a stablecoin).
  'BTTC', 'XUSD', 'BFUSD', 'KGST',
  'U', 'USDT', 'USDC', 'USD1', 'RLUSD', 'FDUSD', 'BUSD', 'TUSD', 'USDP',
  'DAI', 'USDE', 'USDD', 'PYUSD', 'USDS', 'GUSD', 'FRAX', 'LUSD',
  'EURI', 'AEUR', 'EURC', 'EURT', 'USD', 'EUR', 'GBP', 'BRL', 'TRY',
  'AUD', 'ARS', 'RUB', 'UAH', 'NGN', 'PLN', 'RON', 'JPY', 'CHF',
  'CAD', 'ZAR', 'IDR', 'BIDR', 'BKRW', 'VAI', 'UST', 'USTC',
]);

export function isExchangeAsset(baseAsset: string): boolean {
  return exchangeAssets.has(baseAsset.toUpperCase());
}
