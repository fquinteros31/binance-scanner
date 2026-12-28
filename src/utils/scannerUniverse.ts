import type { ScannerModule } from '../types';
import bundled from '../bstocks/catalog.json';
import { initialCatalog,parseCatalog,type Catalog } from '../bstocks/catalog';

export function knownBStockSymbols(catalog:Catalog=initialCatalog()){
  return new Set([...parseCatalog(bundled.data),...catalog.assets].map(asset=>asset.symbol));
}

export function cryptoOnlyModule(module:ScannerModule){
  return module==='dips'||module==='pumps'||module==='opportunities';
}
