# H04 · Deuda de TypeScript y componentes antiguos

## Diagnóstico

| Comprobación | Inicial | Final |
|---|---:|---:|
| `node node_modules/typescript/bin/tsc --noEmit --noUnusedLocals --noUnusedParameters` | 154 errores (`TS6133/TS6192/TS6196`) | 0 |
| `node node_modules/typescript/bin/tsc -p tsconfig.strict.json` | 25 errores en la primera ampliación | 0 |
| `npm run lint` / `npm run typecheck` (`tsc --noEmit`) | OK | OK |
| `tsc --noEmit --strict` global | ~5.000 diagnósticos, dominados por la ausencia de `@types/react` (TS7016/TS7026/TS7006 en TSX) | No se activa aún; ver abajo |

No existía configuración de ESLint ni dependencia instalada; no se incorporó en esta ficha para no mezclar una instalación con una corrección funcional. Tampoco se añadieron desactivaciones de dependencias de efectos.

## Clasificación de imports, props y locales sin uso

- **Restos de la extracción F02 en `App.tsx`** (62 diagnósticos): imports y variables locales que quedaron tras mover preferencias, filas, monitores y alertas a hooks/componentes. Se eliminaron sin cambiar el estado ni el comportamiento.
- **Componentes de interfaz antiguos o no conectados**:
  - `Header.tsx`: archivo conservado (la cabecera real es `AppHeader.tsx`); se retiraron iconos y props desestructuradas sin uso. La interfaz pública se mantiene para no romper consumidores externos.
  - `DipCards.tsx`, `DipTable.tsx`, `PumpTable.tsx`: adaptadores heredados a `ScannerTable`; no tienen imports dinámicos ni referencias en el árbol o pruebas actuales. Se conservan sin borrar piezas; no tenían diagnósticos de imports sin uso.
  - `MajorMoves.tsx`: conservado; sin diagnósticos de imports sin uso.
  - `StatsBanner.tsx`: conservado; se retiraron iconos y `formatPrice` sin uso.
  - `MomentumBadge.tsx`: usado por `ScannerTable`; conservado.
  - `PriceTarget.tsx` (`PriceTargetCell`/`PriceTargetModal`): piezas de la ampliación documentada J01, conservadas sin cambios.
- **Componentes activos**: `AlertSettingsModal`, `AlertHistoryDrawer`, `CoinDetailModal`, `EntryWatch`, `PaceBadge`, `UnusualBadge`, `ModuleSelector`, `ScannerToolbar`, `ScannerWorkspace`, `scanner/columns.tsx`: se retiraron iconos, variables y parámetros sin uso; se mantuvieron props de interfaz que documentan la API aunque no se lean internamente.
- **Hooks, servicios, módulos y utilidades**: imports/parámetros sin uso retirados en `useMarketScanner`, `useScannerAlerts`, `BStocksModule`, `LargeCandlesModule`, `LargeDropsModule`, `OpenMarketsDashboard`, `PremarketDashboard`, `BouncePresets`, `useOpenMarketData` y `utils/binance`. `customRange.ts` reexporta ahora sus tipos desde `utils/customRangeTypes.ts` para que el perfil estricto no arrastre el hook de React.
- **Scripts y pruebas**: locales, imports y parámetros sin uso retirados en `scripts/i04-flow.ts`, `scripts/performance-scenario.ts` y pruebas de `market-service`, `performance`, `report-c06`, `report-replace`, `monitorSummary` y `custom-date`.

## Fronteras de datos tipadas

- `src/services/marketQuote.ts`: `parseObjectArray(raw: unknown)` y `parseExchangeInfo(raw: unknown)` validan respuestas REST y devuelven registros tipados; `MarketService` dejó de usar `any` en caché, peticiones, símbolos y tickers.
- `MarketService.cached` devuelve `Promise<unknown>`; cada consumidor valida con `parseObjectArray`, `parseExchangeInfo` o `parseCandles`: `market.ts`, `marketFeed.ts`, `useMarketScanner`, `useBStocks`, `reportData`, `largeCandles/service`, `accumulatedDays`, `CustomDateDashboard` y pruebas seleccionadas.
- `src/services/marketFeed.ts`: `MarketQuote` usa índice `unknown`; `snapshot()` valida con `isMinimalQuote` antes de aceptar cotizaciones REST.
- `server/historicalApi.ts`: `body()` declara `Promise<unknown>`; el análisis de la petición sigue en `parseReportRequest`.
- `reboundProbability` y `pumpContinuationProb` permanecen solo como nombres heredados de campos internos; las etiquetas visibles usan «Fuerza técnica», «Puntuación», «Score» y los avisos indican expresamente que no son probabilidades.

## Perfil estricto

`tsconfig.strict.json` extiende `tsconfig.json` y activa `strict`, `noUnusedLocals` y `noUnusedParameters` sobre utilidades puras (`src/utils/**/*.ts`), fronteras de mercado y reportes (`src/services/market*.ts`, `src/historical/report*.ts`, `markdownSize.ts`) y servidor de reportes (`server/historicalApi.ts`, `historicalStore.ts`, `historicalRunner.ts`, `reportZip.ts`). Se ejecuta con `npm run typecheck:strict`.

El `strict` global de todo el árbol sigue pendiente: requiere incorporar `@types/react`/`@types/react-dom` en una tarea separada y resolver los diagnósticos de componentes TSX; activarlo ahora ocultaría el problema con declaraciones globales o casts, por lo que no se hizo en esta ficha.
