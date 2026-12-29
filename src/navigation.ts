import type { ScannerModule } from './types';

export type Destination =
  | { kind: 'scanner'; module: ScannerModule }
  | { kind: 'markets' | 'reports' | 'largeCandles' | 'bstocks' | 'watch' };

export type ScreenCapabilities = {
  destination: Destination;
  activeModule: ScannerModule;
  scannerActive: boolean;
  scanEnabled: boolean;
  dataEnabled: boolean;
  reportsPageActive: boolean;
  largeCandlesActive: boolean;
  reportsActive: boolean;
  marketsActive: boolean;
  watchActive: boolean;
  bstocksActive: boolean;
};

export const scannerModules: ScannerModule[] = ['dips', 'pumps', 'bottoms', 'opportunities', 'pace'];
export const initialScannerModule: ScannerModule = 'dips';
export const initialScreen: Destination = { kind: 'markets' };

// Tabla de compatibilidad única (K4): el escáner detallado solo corre en los cinco
// módulos; bStocks/seguimiento comparten cotizaciones sin análisis del escáner;
// Mercados abiertos y reportes/velas grandes no consumen el escáner.
export function getScreenCapabilities(destination: Destination, lastScannerModule: ScannerModule = initialScannerModule): ScreenCapabilities {
  const scanner = destination.kind === 'scanner';
  const activeModule = scanner ? destination.module : lastScannerModule;
  const marketsActive = destination.kind === 'markets';
  const reportsPageActive = destination.kind === 'reports';
  const largeCandlesActive = destination.kind === 'largeCandles';
  const reportsActive = reportsPageActive || largeCandlesActive;
  const watchActive = destination.kind === 'watch';
  const bstocksActive = destination.kind === 'bstocks';
  return {
    destination,
    activeModule,
    scannerActive: scanner,
    scanEnabled: scanner,
    dataEnabled: scanner || watchActive || bstocksActive,
    reportsPageActive,
    largeCandlesActive,
    reportsActive,
    marketsActive,
    watchActive,
    bstocksActive,
  };
}

export function scannerDestination(module: ScannerModule): Destination {
  return { kind: 'scanner', module };
}
