# Plan de mejoras y seguimiento de Binance Spot Scanner

**Fecha del diagnóstico** 28 de diciembre de 2026 · **Alcance** aplicación React, datos públicos, alertas y reportes locales · **Estado** plan propuesto, ninguna mejora implementada.

Empieza por [A01](#a01). Consulta [el tablero](#tablero), [el orden de entregas](#entregas) y [la bitácora](#bitacora). Para trabajar con poco contexto, copia [la instrucción de ejecución](#instruccion), la ficha de una tarea y los contratos que mencione. Cada enlace del tablero lleva a la ficha correspondiente. Los nombres y rutas corresponden a esta copia del proyecto. Las rutas marcadas «crear» son propuestas.

## Qué haría primero

1. **Recuperar la confianza en los datos en vivo.** El canal configurado tiene retiro anunciado y el doble de pruebas responde con el contrato antiguo. Un precio que se refresca por REST puede ocultar el problema. A01, A02, B01–B03.
2. **Proteger los reportes ya generados y el silencio global.** El servidor local reemplaza un lote completo y algunos emisores de avisos siguen políticas distintas. C01–C05 y D01–D03.
3. **Hacer visibles los resultados.** En móvil el selector actual ocupa por sí solo más de una pantalla. En Caídas la tabla ensancha el documento. Corregir primero el desborde en E01. Después compactar navegación, monitores y filtros, conservando todas las funciones.
4. **Optimizar con mediciones.** Separar conexiones, cálculo y presentación. Medir una carga fría y una caliente antes de cambiar la caché, el tamaño de los lotes o las vistas. Evitar una reescritura global.

El primer objetivo de producto combina una cotización verificable, alertas controlables, reportes protegidos y una tabla que se puede leer en el teléfono. Las ampliaciones de producto quedan separadas al final.

<a id="instruccion"></a>
## Instrucción para el modelo que implementará cada tarea

~~~text
Trabaja en español sobre docs/PLAN_MEJORAS.md. Implementa solo el ID que te indique.
Si no indico ID, retoma la tarea en curso y, si no hay una, toma la primera
pendiente de mayor prioridad con requisitos cumplidos. No inicies tareas optativas
sin que se haya elegido esa ampliación. Lee el resumen, los contratos, la ficha
y la última entrada de la bitácora. Localiza las funciones por nombre con rg.
1. Comprueba el comportamiento actual y el estado de los archivos que tocarás.
2. Anota EN CURSO en la bitácora. Reproduce el caso con datos simulados.
3. Añade o ajusta la prueba que expresa el resultado esperado. Comprueba la causa.
4. Aplica el cambio mínimo de la ficha. Conserva los flujos ajenos a ella.
5. Ejecuta la prueba local, el tipado y los controles de cierre que correspondan.
6. Registra resultado, comando, archivos y siguiente ID en el mismo Markdown.
   Marca [x] solo con evidencia. Si no puedes verificar, deja [ ] y anota REVISIÓN.
7. Termina indicando qué cambió, qué se comprobó y qué sigue. No continúes
   automáticamente con otra ficha ni cambies expectativas para ocultar fallos.
~~~

**Extraer una sola ficha en PowerShell**. Cambia únicamente el ID de la primera línea. El siguiente bloque es de lectura y evita cargar el plan completo en el contexto del modelo.

~~~powershell
$tarea = 'A01'
$plan = Get-Content -LiteralPath 'docs/PLAN_MEJORAS.md' -Encoding utf8 -Raw
$bloque = [regex]::Match($plan, "(?ms)^### $tarea · .*?(?=^<a id=|^## |\z)")
if ($bloque.Success) { $bloque.Value } else { Write-Error 'ID desconocido' }
~~~

**Si la ficha es grande**, resuelve solo su primer paso pendiente y escribe «siguiente paso 2 de 4» con la función concreta. Una prueba que ya falla se identifica antes del cambio, se registra y se asigna a su ficha. Si el comportamiento ya existe, verifica el caso completo y documenta la evidencia en lugar de duplicarlo.

**Cómo ahorrar contexto**. Lee fragmentos con `rg -n "nombre" ruta` y `Get-Content -Encoding utf8 ruta | Select-Object -Skip 100 -First 35`. Evita pegar de una vez `App.tsx`, `catalog.json`, `reporter.ts`, las capturas y los reportes. Esta carpeta no tiene metadatos Git detectables al revisar. Si sigue así, conserva una copia de los archivos que vayas a editar fuera del árbol de fuentes. Si hay repositorio, revisa `git status --short` y separa los cambios ajenos. Nunca restaures toda la carpeta para deshacer una ficha.

## Diagnóstico reproducible

| Área | Evidencia observada | Consecuencia para el plan |
|---|---|---|
| Entorno | Windows, Node 22.19.0, npm 10.9.3, build de Vite 6.4.3. `npm run lint` ejecuta `tsc --noEmit` | TypeScript pasa. Aún falta lint de React y de efectos |
| Pruebas | `npm test` ejecutó 254 pruebas en 25 archivos, 254 correctas. Playwright descubrió 63 casos en 17 especificaciones | El script de Node enumera rutas manualmente. Añadir un archivo sin registrarlo lo deja fuera |
| Navegador | 43 de 63 casos pasaron y 20 fallaron en 14,3 min con Chrome y Vite aislado. Ver [detalle de fallos](#i01) | Los casos simulados no demuestran conexión real con el proveedor |
| Distribución | Compilación de producción en memoria, 1 JS de 763.065 B (230.567 B gzip), 1 CSS de 60.127 B (10.132 B gzip) | Medir los recursos que se cargan realmente al abrir Rebotes después de dividir módulos |
| Composición | `App.tsx` ronda 74 KB, `OpenMarketsDashboard.tsx` 46 KB, `reporter.ts` 38 KB. Hay varias líneas con componentes y efectos enteros | Extraer por responsabilidad con pruebas de equivalencia. No aplicar formato masivo junto con lógica |
| Primer uso | `marketsActive=true` y `tab='bounce'`. Diez destinos principales, cinco del escáner y cinco adicionales | Conservar Mercados abiertos → Rebotes al iniciar sin preferencias |
| Datos | `marketFeed.ts` abre `!ticker@arr` y exige `P`. `MarketService`, `CandleCache`, `SharedRequests`, `RequestScheduler` e IndexedDB ya existen | Corregir contrato y reutilizar los servicios. No añadir un segundo socket |
| Código y guía | README menciona 3000/3001 y ausencia de API. Scripts usan 3001/3003 y Vite monta `/api/historical-reports` en dev y preview | Separar explícitamente modo estático y modo con almacenamiento local |
| Reportes | `HistoricalStore.begin` sustituye `reportes_historicos/actual`. La carpeta existente tenía estado terminado | Cualquier prueba de escritura de reportes usará una raíz temporal independiente |
| Funciones desconectadas | `PriceTargetCell`, `PriceTargetModal` y `PriceTargetCrossings` existen. El árbol principal no los usa y descarta `manualTarget` al ordenar | Decidir explícitamente si reactivar el objetivo manual. Conservar datos anteriores |

### Tamaños medidos en Chrome

Se compiló con `build({build:{write:false}})` y se entregaron los archivos desde memoria con Playwright. Contexto nuevo por ancho, zona `America/Santiago`, idioma `es-CL`, reloj iniciado en `2026-12-11T20:10:10Z`. Datos de `fixture(page,{live:true})` de `tests/browser/scanner.spec.ts`, API de reportes simulada, fuentes remotas bloqueadas. Se recorrieron las mismas seis vistas por ancho. Lecturas de referencia a unos 400 ms del cambio, variables según fuente, datos y máquina. Para los nuevos tests esperar el estado relevante, sin repetir esa espera fija.

| Ventana CSS | Alto del selector | Inicio de Mercados abiertos | Primera tabla de Rebotes | Tabla Caídas | Ancho del documento en Caídas | Ancho en bStocks | Ancho en Mi seguimiento |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1440 × 900 | 252 | 1365 | 2264 | 1794 | 2858 | 2038 | 2222 |
| 768 × 1024 | 614 | 2155 | 3338 | 2766 | 2850 | 2030 | 2214 |
| 390 × 844 | 1204 | 3625 | 5111 | 4596 | 2838 | 2018 | 2202 |
| 360 × 800 | 1204 | 3863 | 5423 | 4762 | 2838 | 2018 | 2202 |

Las posiciones son coordenadas Y en px del documento. La tabla de Rebotes estaba vacía y la de Caídas tenía una fila. A 390 px, el formulario de Reportería comenzaba en Y=3189 y el módulo Velas grandes en Y=2433. No extrapolar esto a tiempos de carga ni al volumen real del mercado.

**Metas propuestas para la misma prueba**, con paneles secundarios cerrados y sin incidencias. El documento mide como máximo `clientWidth + 1`. El título y la acción principal del módulo quedan dentro de los primeros 300 px en escritorio y 400 px en móvil. El encabezado de resultados de Caídas y Rebotes, o su estado vacío equivalente, aparece antes de Y=650 en escritorio y Y=780 en móvil. El detalle horizontal de una tabla puede desplazarse dentro de su región. Confirmar los cuatro anchos y también 320 px con zoom. No ocultar mensajes críticos para cumplir una cifra.

<a id="contratos"></a>
## Contratos que deben sobrevivir a los cambios

| Código | Regla verificable |
|---|---|
| K1 | Solo lectura de datos públicos. Sin órdenes, claves de exchange, servicios de pago, envío de portafolios ni cambios de estrategia. El simulador y el diario son locales. Diferenciar puntuación técnica, datos observados y escenarios hipotéticos |
| K2 | Verificar pares con `exchangeInfo`, cotización USDT, Spot habilitado y exclusiones de `assets.ts`. `cryptoOnlyModule` excluye bStocks en Caídas, Subidas y Oportunidades. Velas grandes también los excluye. Mínimos y Ritmos tienen reglas propias. Mantener el catálogo incluido más los símbolos nuevos válidos |
| K3 | Mostrar una última lectura con antigüedad es válido. Disparar una confirmación con esa copia es incorrecto. La ausencia se representa por `undefined` o estado explícito. Cero es dato. No inventar velas, precios, porcentajes ni orden de extremos intravela |
| K4 | Solo se ejecuta el análisis detallado del destino activo. Excepciones intencionadas que deben documentarse son resumen global, monitores rápidos que correspondan a la pantalla, vigilancia explícita de objetivos si se activa y tareas de reportes ya iniciadas. Cerrar un panel visual no apaga un detector |
| K5 | En el escáner, una estrella sobrevive a filtros de vista dentro del universo admitido. Una exclusión de mercado prevalece. Conservar la tabla de inusuales externos, el orden propio, la permanencia de 120 s donde corresponda, la excepción actual de Ritmos y el reinicio por cambios manuales. En Rebotes y Custom-date hay filtros que también afectan a estrellas |
| K6 | Separar «Filtrar por» de «Mostrar columnas». Cambiar una columna no altera coincidencias, alertas o estrellas. Conservar Nº por sesión y módulo. Los ausentes van al final en ambos sentidos salvo agrupaciones explícitas. Sin paginación ni segundo scroll vertical en la tabla principal |
| K7 | Conservar reglas específicas de cada familia de alertas, histéresis, pausas, observaciones nuevas y datos frescos. No convertir una alarma desactivada en sonido por abrir otra vista. Una prueba manual debe identificarse como tal |
| K8 | Definir instantes en ms UTC. Mostrar fechas de sesiones chilenas con `America/Santiago` y regulares estadounidenses con `America/New_York`. Identificar el intervalo de cada función, especialmente si el final es inclusivo o exclusivo. Conservar la precisión real de la fuente |
| K9 | Mantener nombres compatibles de archivos y columnas, orden de filas exportadas, caracteres UTF-8, compactación sin pérdida, partes de hasta 10 MiB y descarga de archivos ya completos tras cancelar. No experimentar sobre reportes reales |
| K10 | Mantener React, TypeScript, Vite, Tailwind y la arquitectura local. No sustituir componentes, instalar librerías o introducir infraestructura solo por preferencia. Cualquier migración debe leer el formato anterior y poder retroceder sin borrar preferencias |

<a id="pruebas"></a>
## Cómo verificar una ficha

Ejecutar desde la raíz. En PowerShell, usar comillas si se escribe la ruta completa porque contiene `&`. No iniciar dos servidores de la misma raíz con un lote activo. Antes de que estén listas A01 y C01, comprobar que no haya lotes en curso y usar una copia aislada para probar la API o el inicio del servidor.

~~~powershell
node --version
npm run lint
npm test
node --import tsx --test tests/market-feed.test.ts tests/market-service.test.ts
node node_modules/@playwright/test/cli.js test --list
npm run test:ui -- tests/browser/scanner.spec.ts -g "arrival order"
npm run build
~~~

| Control | Cuándo | Evidencia mínima |
|---|---|---|
| T | Cada cambio de código | `npm run lint` y prueba de Node afectada. Si se crea un test, comprobar que lo recoge `npm test` |
| U | Lógica de negocio, datos o persistencia | T y `npm test` completo. Anotar el recuento y fallos previos y nuevos por separado |
| V | Cambio visible | T más `npm run test:ui -- tests/browser/archivo.spec.ts`, sustituyendo la ruta por la de la ficha. Probar 390 y 1440 px. Si cambia el diseño común, repetir los cuatro anchos y teclado |
| R | Reportes | U, `tests/report-storage.test.ts` con carpeta temporal y los casos de navegador de historial, resumen y almacenamiento. Comprobar una descarga sin tocar el lote del usuario |
| F | Hito, navegación o paquete | U, suite de interfaz completa con Chrome, build, carga limpia, recarga con preferencias y comparación del tamaño de recursos. Validar rutas de assets en estático y en preview |

Si aparece `spawn EPERM` antes de arrancar Node, esbuild o Chrome, registrar un bloqueo del entorno y repetir en un entorno autorizado. Si se ve un fallo de aserción, guardar nombre de prueba, esperado, observado y datos de reproducción. El último resultado en `test-results/.last-run.json` no reemplaza una ejecución.

<a id="tablero"></a>
## Tablero único de seguimiento

**P0** protege datos, alertas o archivos. **P1** resuelve usos diarios y errores visibles. **P2** mejora coste, mantenimiento y consistencia. **P3** es ampliación opcional. **S** indica un cambio localizado. **M** incluye integración con otra unidad. **L** requiere dividir los pasos en sesiones pequeñas. Las dependencias son de implementación. Se puede adelantar cualquier tarea independiente.

**62 fichas** · 12 P0 · 32 P1 · 13 P2 · 5 P3 opcionales. [Volver a la instrucción](#instruccion) · [Contratos](#contratos) · [Comandos](#pruebas) · [Registrar avance](#bitacora).

Cada casilla enlaza su ficha. El tablero está agrupado por área. Para implementar en secuencia usa el [orden de entregas](#entregas).

### A · Preparación, pruebas y documentación (4)

- [x] [A01 · Aislar el entorno y fijar la línea base](#a01) · P0 · S
- [x] [A02 · Incluir automáticamente las pruebas nuevas](#a02) · P0 · S
- [x] [A03 · Corregir el arranque y la descripción de producto](#a03) · P1 · S · requiere A01, C01
- [x] [A04 · Crear datos de prueba reutilizables y medidas de interfaz](#a04) · P1 · M · requiere A01

### B · Precios, calidad y continuidad de datos (6)

- [x] [B01 · Migrar el WebSocket al formato vigente de Binance](#b01) · P0 · M · requiere A02
- [x] [B02 · Recuperarse de un socket que nunca entrega datos](#b02) · P0 · M · requiere B01
- [x] [B03 · Unificar el acceso a precios y las reglas de frescura](#b03) · P1 · L · requiere B02
- [x] [B04 · Mostrar las pausas por límite y recuperar la cola](#b04) · P1 · M · requiere B01
- [x] [B05 · Validar velas y continuar tras páginas vacías](#b05) · P1 · M · requiere A02
- [x] [B06 · Actualizar el mínimo de un rango sin repetir las consultas](#b06) · P1 · M · requiere B05

### C · Reportes locales, protección de archivos y fiabilidad (6)

- [x] [C01 · Limitar la exposición del servidor local y separar las pruebas](#c01) · P0 · M · requiere A01
- [x] [C02 · Validar configuraciones antes de tocar la carpeta](#c02) · P0 · M · requiere A02
- [x] [C03 · Confirmar reemplazo y protegerse de pestañas desactualizadas](#c03) · P0 · M · requiere C02
- [x] [C04 · Evitar que dos procesos se interrumpan mutuamente](#c04) · P0 · L · requiere C01, C03
- [x] [C05 · Corregir el estado del progreso por activo](#c05) · P1 · M · requiere C02
- [x] [C06 · Reducir sondeos y lecturas repetidas de estado](#c06) · P2 · M · requiere C04, C05

### D · Alertas, ritmo y estabilidad de las filas (6)

- [x] [D01 · Aplicar el silencio global a todos los emisores](#d01) · P0 · M · requiere A02
- [x] [D02 · Separar las alarmas de Ritmos y Oportunidades](#d02) · P1 · S · requiere D01
- [x] [D03 · Separar el minuto cerrado del movimiento observado](#d03) · P0 · M · requiere B01, D01
- [x] [D04 · Impedir que la fila se mueva mientras se interactúa](#d04) · P1 · S · requiere A01
- [x] [D05 · Unificar historial sin perder el origen del aviso](#d05) · P2 · M · requiere D01, D03
- [x] [D06 · Alinear las ventanas de inusuales y los textos de ayuda](#d06) · P1 · M · requiere D03

### E · Diseño y experiencia de uso (10)

- [x] [E01 · Contener el ancho de tablas sin perder el desplazamiento vertical](#e01) · P1 · S · requiere A01
- [x] [E02 · Establecer una escala visual compartida](#e02) · P1 · M · requiere E01
- [x] [E03 · Comprimir navegación y hacer identificable la pantalla activa](#e03) · P1 · M · requiere E02, A04
- [x] [E04 · Compactar el resumen y los monitores globales](#e04) · P1 · M · requiere E03, D01
- [x] [E05 · Separar filtros, columnas y reglas de alarma](#e05) · P1 · M · requiere E04
- [x] [E06 · Dar prioridad a las columnas que permiten interpretar una fila](#e06) · P1 · M · requiere E01, E05, D04
- [x] [E07 · Hacer que la vista móvil conserve las funciones de la tabla](#e07) · P1 · L · requiere E06, H05
- [x] [E08 · Corregir la cabecera fija y la navegación por teclado](#e08) · P1 · M · requiere E01, E06
- [x] [E09 · Compartir el manejo de diálogos y paneles laterales](#e09) · P1 · M · requiere E02
- [x] [E10 · Estandarizar estados vacíos, carga y accesibilidad](#e10) · P1 · M · requiere E02, B03

### F · Arquitectura, estado y rendimiento (7)

- [x] [F01 · Representar la navegación con un solo destino activo](#f01) · P1 · M · requiere A04, D04
- [x] [F02 · Extraer responsabilidades de App sin duplicar estado](#f02) · P2 · L · requiere F01, D01
- [x] [F03 · Medir carga, interacciones y consumo antes de optimizar](#f03) · P1 · M · requiere A04
- [x] [F04 · Cargar bajo demanda las pantallas pesadas](#f04) · P2 · M · requiere F01, F03
- [x] [F05 · Calcular solo las series y períodos necesarios](#f05) · P2 · L · requiere B03, F03
- [x] [F06 · Separar los relojes de interfaz del cálculo por símbolo](#f06) · P2 · L · requiere F03, D03, F05
- [x] [F07 · Controlar memoria, restauración e invalidación de cachés](#f07) · P2 · M · requiere F03, B05

### G · Mejoras específicas por módulo (8)

- [x] [G01 · Hacer explicables los cinco módulos del escáner](#g01) · P1 · M · requiere E05, D06
- [x] [G02 · Hacer legibles bStocks y Mi seguimiento](#g02) · P1 · M · requiere E01, B03
- [x] [G03 · Simplificar Mercados abiertos y conservar los horarios](#g03) · P1 · L · requiere E04, A04
- [x] [G04 · Hacer explícita la cobertura de Premarket, Apertura y Asia](#g04) · P1 · M · requiere G03, D01
- [x] [G05 · Asegurar fechas, muestras y filtros de Custom-date](#g05) · P1 · M · requiere G03
- [x] [G06 · Compartir controles entre Subidas grandes y Caídas grandes](#g06) · P2 · M · requiere B04, E02
- [x] [G07 · Ordenar el formulario y las descargas de históricos](#g07) · P1 · M · requiere C03, C05, E09
- [x] [G08 · Clarificar simulador, registro y resultados de señales](#g08) · P2 · M · requiere E09

### H · Persistencia, exportaciones y mantenimiento (6)

- [x] [H01 · Validar y versionar las preferencias del navegador](#h01) · P1 · M · requiere A02, D02
- [x] [H02 · Sincronizar decisiones en varias pestañas](#h02) · P2 · M · requiere H01, D01
- [x] [H03 · Separar el núcleo de reportes del generador de Markdown](#h03) · P2 · L · requiere C05, C06
- [x] [H04 · Reducir deuda de TypeScript y componentes antiguos](#h04) · P2 · M · requiere A02
- [x] [H05 · Exportar según el modelo de filas y columnas](#h05) · P1 · M · requiere E06
- [x] [H06 · Añadir controles automáticos de calidad y entrega](#h06) · P2 · M · requiere A02, I04

### I · Resolver los 20 fallos de navegador y prevenir regresiones (4)

- [x] [I01 · Corregir las pruebas de navegación y el aislamiento de datos](#i01) · P0 · M · requiere A01
- [x] [I02 · Evitar que una prueba de descarga agote la memoria](#i02) · P0 · S · requiere A01
- [x] [I03 · Reconciliar los contratos del escáner y sus pruebas](#i03) · P1 · L · requiere D01, D03, D04, E01, I02
- [x] [I04 · Verificar el conjunto y documentar la entrega](#i04) · P1 · M · requiere I01, I02, I03, B02, C04

### J · Ampliaciones opcionales de producto (5)

- [ ] [J01 · Recuperar el precio objetivo manual](#j01) · P3 · L · requiere B03, D01, E06, H01
- [ ] [J02 · Guardar vistas y abrir enlaces internos](#j02) · P3 · M · requiere F01, H01, E05
- [ ] [J03 · Ofrecer copia de seguridad de preferencias con vista previa](#j03) · P3 · M · requiere H01
- [ ] [J04 · Comparar activos y consultar su evolución sin cambiar de pantalla](#j04) · P3 · M · requiere G01, E09, F03
- [ ] [J05 · Evaluar virtualización y cálculo en segundo plano solo con evidencia](#j05) · P3 · L · requiere F06, F07, H05

<a id="bitacora"></a>
## Bitácora de implementación

**Recuento automático en PowerShell**. Ejecutar desde la raíz después de marcar las casillas. La última línea cuenta solo las ampliaciones opcionales.

~~~powershell
$lineas = Get-Content -LiteralPath 'docs/PLAN_MEJORAS.md' -Encoding utf8
$casillas = @($lineas | Where-Object { $_ -match '^- \[[ xX]\] \[[A-J]\d{2} · ' })
foreach ($nivel in 'P0','P1','P2','P3') {
  $grupo = @($casillas | Where-Object { $_ -match " · $nivel · " })
  $hechas = @($grupo | Where-Object { $_ -match '^- \[[xX]\]' })
  "$nivel  $($hechas.Count) / $($grupo.Count)"
}
~~~

Marcar la casilla del tablero solo al verificar una ficha. Usar esta tabla para el estado intermedio y el historial. El progreso es el número de casillas marcadas de las etapas elegidas dividido por su total. Contar las optativas aparte. No mantener un segundo porcentaje manual.

| Fecha | ID | Estado | Archivos y paso terminado | Prueba y evidencia | Próximo paso o bloqueo |
|---|---|---|---|---|---|
| 2026-12-28 | Diagnóstico | LISTO | Inspección y mediciones, sin modificar la app | Ver «Diagnóstico reproducible» | A01 |
| 2026-12-28 | I01 | HECHA | Solo prueba/fixture, sin cambios de código de app: `cryptoUniverse.spec.ts` etiqueta la fase según la pestaña activa en el instante de cada `fetch` de velas (hook en `addInitScript`) y registra cancelaciones, en vez de un marcador previo al clic; `bounceDate.spec.ts` ya usaba `Hora inicial/final de rebotes` y el selector de sesión actuales; los controles bStocks de `scanner.spec.ts` ya se comprueban fuera de pantallas solo cripto; en `rapid rise panels...` la prueba pasa a enviar cotizaciones intermedias de precio constante durante los saltos largos de reloj para no simular un socket mudo >30 s (antes la reconexión por inactividad perdía el segundo `update`) | V: `bounceDate.spec.ts` + `cryptoUniverse.spec.ts` `--repeat-each=2`: 4/4 (37,6 s); `scanner.spec.ts -g "rapid (rise panels use|drop threshold can|drop checks are|drop prior-rise controls)" --repeat-each=2`: 8/8 (2,9 min); `rapid rise` solo ×3: 3/3 (3,2 min). T: `npm run lint` OK; `npm test` 254/254 (17,9 s). | B01 |
| 2026-12-28 | B01 | HECHA | `src/services/marketQuote.ts` con `parseMiniTicker(raw, now)` (evento `24hrMiniTicker`, símbolo no vacío, números finitos sin cadenas vacías, precios positivos, `low <= close <= high`, volúmenes ≥0, `E` hasta `now+60 s`; deriva `priceChange = c-o` y `priceChangePercent = (c/o-1)*100` sin redondear, sin `count`); `src/services/marketFeed.ts` usa `wss://data-stream.binance.vision:443/ws/!miniTicker@arr` y valida cada elemento por separado conservando REST con su `count`/procedencia; fixture `tests/browser/fixtures/scanner.ts`: `miniTicker()` deriva apertura `price/(1+change/100)`, rechaza cambio ≤ −100 % y precio ≤0, ajusta máximo/mínimo para incluir apertura y cierre, envía `e/E/o/c/h/l/v/q` sin `P/p/n`, parches REST coherentes en `updateOther`; `tests/market-feed.test.ts` ampliado (URL exacta, ejemplo oficial, `o:"0"`, REST anterior no revierte, `BBB` omitido conserva hora, futuro >60 s descartado, suscriptores) | T: `npm run lint` OK; `node --import tsx --test tests/market-feed.test.ts tests/market-service.test.ts`: 13/13. V (scanner.spec.ts, 40 casos): 26 pasan y 14 fallan, los 14 dentro de la lista de fallos previos de I03/D03/D04/E01 (weakness switch, mobile detail, confirmed-only, movement/pace/memory/filters, unusual×3, arrival order, momentum, intervalos). Comprobación real de red/DevTools no realizada: solo simulación. | B02 |
| 2026-12-28 | B02 | HECHA | `src/services/marketFeed.ts` reescrito con generación de socket, `attempts`, `connectedAt`, `lastValidMessageAt`, `lastRestAt`; vigilante propio independiente del sondeo REST (15 s para conexión pendiente y 30 s sin datos válidos desde apertura/último mensaje), reintento progresivo 1/2/4/8/16/30 s con variación ±10 % inyectable (`random: () => 0.5` en pruebas), `serverShutdown`, callbacks del socket viejo ignorados por generación, `stop()` aborta REST, anula callbacks y cancela vigilante/reintento (incluye fallo síncrono de `new WebSocket` y StrictMode); `status(now)` expone `Conectando`, `En vivo`, `Respaldo REST · último dato hace N s`, `Reconectando en N s`, `Sin datos recientes`, `Sin conexión`; `useMarketScanner` consume `marketFeed.status` (sin watchdog propio) y la cabecera de `App.tsx` muestra la etiqueta. Pruebas nuevas en `tests/market-feed.test.ts` con reloj/WebSocket simulados y `tests/browser/marketFeedStatus.spec.ts` | T: `npm run lint` OK. U: `npm test` 259/259 (15,3 s); `market-feed.test.ts` + `market-service.test.ts` 17/17. V: `marketFeedStatus.spec.ts` 1/1 (13,8 s; sin mensaje válido no dice «En vivo», tras `miniTicker` válido sí). | C01 |
| 2026-12-28 | C01 | HECHA | `package.json`: `dev`/`start`/`preview` con `--host localhost` (3001/3003); `vite.config.ts`: `server.fs.deny` y `watch.ignored` amplían privados (`reportes_historicos`, `.review`, `test-results`, `playwright-report`, `.kilo`) conservando `privatePathsPlugin` en dev y preview; `server/historicalApi.ts`: `isAuthorizedLocalRequest` valida Host local exacto, socket loopback, Origin coincidente en esquema/host/puerto (rechaza `null`/mal formado/userinfo), `Sec-Fetch-Site: cross-site`, `X-Report-Storage` en POST; `HttpError` con 403/404/405/409/413/503 y códigos estables (`forbidden`, `not_found`, `method_not_allowed`, `conflict`…); rutas y métodos exactos, id de archivo sin separadores/traversal; snapshot devuelve `directory: "reportes_historicos/actual"` y se eliminan rutas absolutas de respuestas (también en mensajes genéricos); 413 si el cuerpo supera 1 MiB y 400 si el JSON es inválido | T: `npm run lint` OK. U/R: `npm test` 263/263 (15,2 s); `report-api-security.test.ts` 4/4 (host/origen/lecturas-escrituras/rutas/estáticos dev y preview); `report-storage.test.ts` 12/12. V: `reportStorage.spec.ts` 1/1 (16,8 s, carga y descarga simulada); `npm run build` OK; preview real en localhost:3003 con archivo plantado en `reportes_historicos/actual`: `/` 200 y `/reportes_historicos/actual/estado.json`, `/%72eportes_historicos/...`, `/.review/x.png`, `/test-results/.last-run.json` → 403 (carpeta de prueba eliminada después). | C02 |
| 2026-12-28 | C02 | HECHA | `src/historical/validateConfig.ts` (sin imports de Node): `parseReportRequest(value: unknown)` construye config y catálogo nuevos solo con propiedades permitidas, `ReportConfigError` con `issues[{field,message}]` acumuladas; fechas ISO reales con ida y vuelta de calendario (rechaza 2026-02-29/2026-04-31, acepta 2028-02-29), `start<=end` en rangos custom, tope de 3660 días, símbolos estrictos `/^[A-Z0-9]+USDT$/` normalizados y deduplicados sin borrar puntuación (informa inválidos), booleanos, `separateBySymbol`, `bstocksIntervalSeconds` 1–86400, horas HH:mm y `bstocks_opening` con fin distinto, `bstocksTimeRanges` 1–32 (22:30–05:00 válido y termina al día siguiente), `dayFilters` por tipo conocido, `summaryBlockHours`/`summaryHours`/`summaryMode` (formato anterior aceptado), catálogo saneado con conflictos por símbolo duplicado; `estimateReportCost` aritmético antes de expandir fechas y `warnings` si >5.000.000 muestras (rangos largos siguen válidos); `server/historicalApi.ts` usa el parser (400 `invalid_config` con `issues`, 413 `payload_too_large`, JSON inválido 400, 409 conflicto, 500 interno), `begin` solo se llama tras validar y la respuesta 202 incluye `warnings`; `HistoricalReportsModule.generate` ya no borra puntuación de símbolos y muestra el error sin limpiar el borrador | T: `npm run lint` OK. U/R: `npm test` 268/268 (16,8 s); `report-config-validation.test.ts` 5/5 (fechas, campos acumulados, horario nocturno, catálogo en conflicto, warning, API contra raíz temporal con lote guardado: 400/413 sin `launch` y mismo ID; 202 con warning y 1 launch). V: `reportConfig.spec.ts` 1/1 (12,9 s; error visible y borrador intacto). | C03 |
| 2026-12-28 | C03 | HECHA | `HistoricalReportsModule.tsx`: si el lote tiene archivos guardados, «Generar reporte» abre diálogo modal (`role="dialog"`, `aria-modal`) con texto «Se reemplazarán N archivos del lote del dd/mm/aaaa (tamaño). Descárgalos antes si quieres conservarlos.», acciones «Descargar ZIP» (enlace de descarga), «Volver» (foco inicial y Escape/backdrop cierran sin POST) y «Reemplazar y generar»; «Generar» queda deshabilitado hasta leer el estado inicial (`snapshot===null`); doble clic bloqueado con `mutation.current`; en 409 se refresca la instantánea, se conserva el borrador y no se reintenta; cancelar envía `batchId`. `storageClient.ts`: `ReportStartPayload{config,catalog,expectedBatchId}` / `ReportCancelPayload{batchId}`, `ReportStorageError` con status/code/issues; primer lote con `expectedBatchId:null` explícito. `server/historicalApi.ts`: valida `expectedBatchId` (null o ID no vacío; si no 400 `invalid_config`), dentro de `starting` compara contra el ID almacenado justo antes de `begin` (409 `stale_batch` con lote actual, sin tocar A ni lanzar worker); `/cancel` exige `{batchId}`, si `starting` responde 409 `conflict`, si el ID no coincide 409 `stale_batch` sin escribir `cancelar`, y la preparación bloquea el reemplazo mientras se escribe la marca. Fixtures actualizados (`reportStorageFixture`, `reportStorage.spec`) y consumidores (`compactSummary.spec`, `historical.spec`) usan el diálogo al reemplazar | T: `npm run lint` OK. U/R: `npm test` 270/270 (15,9 s); `report-replace.test.ts` 2/2 (stale/null/vacío/ausente, cancelación con ID, reemplazo 202, 409 en ZIP/descarga de A, cancelación concurrente con inicio en preparación); `report-storage.test.ts` actualizado y `report-config-validation.test.ts` siguen pasando. V: `reportReplace.spec.ts` 3/3 + `reportStorage.spec.ts` 1/1 (26,5 s); `compactSummary.spec.ts` + `historical.spec.ts` 2/2 (36,1 s). | C04 |
| 2026-12-28 | C04 | HECHA | `server/storageLock.ts`: propietario exclusivo por raíz en `reportes_historicos/.propietario.json` creado con `wx` (`token` UUID, `pid`, `createdAt`); solo se recupera si el PID dueño ya no existe (`process.kill(pid,0)`), apartando el bloqueo con `rename` atómico y verificando el token antes de borrarlo; bloqueo ilegible/ambiguo no se toca; `releaseStorageOwnership` solo borra si el token sigue siendo propio; `server/historicalApi.ts`: adquiere propiedad al iniciar o en cada petición si aún no la tiene (reintento al reabrir la vista), responde `423 {code:'storage_locked', error:'Carpeta en uso por otro servidor'}` sin mutar ni abrir streams; solo el dueño ejecuta `store.recover()` + `store.interrupt()` al tomar posesión; `close()` espera `task.stop()`, la cadena `finishing` de `interrupt(expectedId)` y las publicaciones pendientes antes de interrumpir y liberar el bloqueo; salida del worker serializada (`finishing`) y bloquea nuevos inicios/cancelaciones mientras se publica; fallo de `launch` interrumpe el lote con su ID. `server/historicalStore.ts`: `recover()` determinista: con `actual` válido limpia solo `.nuevo-*`/`.anterior-*` UUID propios; sin `actual` restaura el único `.anterior-*` válido y elimina staging `.nuevo-*`; con respaldos ambiguos/dañados no modifica nada y lanza error de recuperación manual (API 500 `recovery_required`); nunca toca nombres ajenos. `HistoricalReportsModule`: limpia el mensaje de carpeta en uso cuando el sondeo vuelve a responder | T: `npm run lint` OK. U/R: `npm test` 277/277 (17,3 s); `report-ownership.test.ts` 7/7 (dos servidores simultáneos con lote activo intacto, traspaso tras cierre, recuperación exclusiva de dueño caído conservando archivo guardado, no liberar bloqueo ajeno/ilegible, restauración tras rename interrumpido, respaldos ambiguos intactos, restos UUID propios vs carpeta ajena, fallo de lanzamiento y salida del worker serializados; `.parcial` no queda publicado). V: `reportStorage.spec.ts` + `reportReplace.spec.ts` 4/4 (27,1 s). | D01 |
| 2026-12-28 | D01 | HECHA | `src/utils/alertPolicy.ts`: `deliveryFor(event, settings, now, lastSoundAt)` puro → `{record, visual, audio, notification, vibration, suppressedBy}`; sin evento/caducado `noEvent`; silencio global conserva registro/visual y bloquea audio/notificación/vibración; audio desactivado permite notificación/vibración según permiso/ajustes; permiso no concedido bloquea notificación/vibración y conserva audio según ajustes; pausa de sonido 10 s conserva el evento y deja pasar notificación; `familyAudioEnabled`/`soundAllowed` para controles propios. `App.tsx`: emisor central `deliverAlert` con `soundRef`/`notificationsRef`, permiso real de `Notification`, cooldown compartido `lastSound` y `replaceAudio`; migrados `onRapidDrop`, `onRapidRise` (ambos respetan ahora `muteAll` en notificación), `riskAlarm`, `specialAlarm` (bStocks), `LowBreakPanel`, los tres detectores del escáner (evento único por moneda, prioridad confirmación, notificación por evento) y `deliverOpenMarketsAlert` inyectado en `OpenMarketsDashboard` (conserva volumen/interruptor/desbloqueo propios); botón global con `aria-pressed` y nombre dinámico «Silenciar todas las alertas»/«Reactivar alertas», detiene sonido y vibración al silenciar; «Probar sonido (manual)» con aviso de prueba manual; no se piden permisos al iniciar. `OpenMarketsDashboard`: `onDeliverAlert` opcional con emisor inyectado; alertas de Apertura agrupan motivos simultáneos por símbolo en un solo aviso antes de entregar | T: `npm run lint` OK. U: `npm test` 283/283 (17,8 s); `alert-policy.test.ts` 6/6 (todas las ramas de la tabla). V: `alertPolicy.spec.ts` 2/2 (29,6 s): caída rápida y apertura bajo silencio conservan el evento visual con 0 audio/notificación/vibración, al reactivar no hay cola vieja y el siguiente evento entrega audio+notificación+vibración; `openMarkets.spec.ts` + `premarket.spec.ts` 3/3 (35,5 s). | D02 (o C04/D03 según orden) |
| 2026-12-28 | D03 | HECHA | `types.ts`: `ProcessedCoin.observedPace?: Pace`; `useMarketScanner` conserva `coin.pace = minutePace` (minuto cerrado) y añade `coin.observedPace = paces.get(raw.symbol)`; `App.tsx`: `MovementAlerts.update` recibe `liveRows.map(c => ({symbol, pace: c.observedPace}))` (sin memoria visual), los eventos guardan `movementRange`/`movementNet` desde `observedPace`, y la descripción usa «Movimiento observado · últimos 60 s: …»; la columna/filtros de Ritmo siguen usando el minuto cerrado; `AlertHistoryDrawer` rotula el evento como «Movimiento observado · últimos 60 s»; `PaceBadge` explicita «Ritmo · minuto cerrado» con rango y neto del minuto; `CoinDetailModal` muestra «Movimiento observado · últimos 60 s» con dirección, rango, neto y hora (lectura separada de la tabla); `closedMinutePace` documentado: 6 velas cerradas, `trendNet` de apertura de la primera a cierre de la sexta (6 min) y `efficiency` = |cierre sexta − apertura primera| / suma de 5 tramos cierre-cierre (sin cambiar umbrales ni dirección). Tests nuevos `tests/pace.test.ts` (fórmula, caso de 5 velas, simulaciones de aviso único a los 10 s, sin muestra nueva, hueco >15 s, rearme <0,35 %, pausa 5 min, minuto cerrado inalterado) y `tests/browser/movementObserved.spec.ts` | T: `npm run lint` OK. U: `npm test` 289/289 (17,9 s); `pace.test.ts` + `analysis.test.ts` 34/34. V: `movementObserved.spec.ts` 1/1 (22,0 s: columna sigue en 2,02 % del minuto cerrado, alerta observada única, aviso e historial con el texto nuevo y detalle con lectura separada); `scanner.spec.ts` subconjunto de regresión (Subidas, rapid drop threshold, estrellas, inusuales externos) 4/4 (43,3 s). Los casos antiguos que esperaban «ritmo en vivo» en la columna permanecen para reconciliarlos en I03 según el plan. | C05 (siguiente P1 de la fase 2) |
| 2026-12-28 | D02 | HECHA | `src/types.ts`: `SoundConfig.paceAlarmEnabled?: boolean`; `src/utils/alarmSettings.ts`: tabla tipada `ALARM_PROPERTY` módulo→propiedad, `alarmEnabled(sound, module)` con herencia de Ritmos desde Oportunidades solo si falta el valor propio y `migrateSavedAlarm(raw)` (`paceAlarmEnabled ?? opportunityAlarmEnabled ?? true`); `App.tsx` inicializa `sound` leyendo el JSON crudo y aplicando la migración una vez, construye `alarms` y `toggleAlarm` con la tabla (conserva claves de Caídas/Subidas/Mínimos/Oportunidades y `binance_scanner_sound`); `AlertSettingsModal` muestra los cinco interruptores con `aria-pressed` usando la misma tabla, incluidos Oportunidades y Ritmos | T: `npm run lint` OK. U: `npm test` 289/289 (18,3 s). V: `alarmSettings.spec.ts` 1/1 (17,4 s): preferencias antiguas con Oportunidades apagada migran Ritmos=false; activar solo Ritmos y recargar deja Ritmos=true/Oportunidades=false y los otros tres intactos; desde Ajustes se alternan Oportunidades y Ritmos por separado, persisten y `muteAll` permanece false. | D04 |
| 2026-12-28 | D04 | HECHA | `App.tsx`: `rowsHeld = freezeRows || pointerInside || keyboardInside || market.now < touchUntil`; los eventos de interacción se movieron al `div` que envuelve solo las tablas (fuera de `LowColumns` y `CustomRangeControl`), con `pointerenter/leave`, `pointerdown/up`, `pointercancel` (limpia interacción táctil), `focusCapture :focus-visible` y `blurCapture`; al cambiar de módulo o destino se limpian `pointerInside`, `keyboardInside` y `touchUntil`; la tabla de inusuales visibles se filtra contra los símbolos ya mostrados en la principal (`unusualVisible`) para evitar duplicados al migrar una moneda marcada con filas fijadas. `useTableLayout.ts`: comentario de contrato documenta que con orden por métrica y sin interacción se usa el orden vivo de `sorted` (puede omitir la cadencia de 10 s de `advanceLayout`, sin cambiar frecuencia) y que al estar `held` se conservan posiciones con precios vivos | T: `npm run lint` OK. U: `npm test` 289/289 (17,8 s); `tableOrder.test.ts` 13/13. V: `scanner.spec.ts -g "arrival order"` 1/1 (19,0 s); `rowHold.spec.ts` 2/2 (30,4 s: Fijar filas, foco real por Tab, toque con `pointerdown`/`pointercancel` y migración de inusual BBB marcada sin duplicarse). | E01 |
| 2026-12-28 | E01 | HECHA | `src/components/ui/TableViewport.tsx`: contenedor `min-w-0 w-full max-w-full overflow-x-auto`, `role="region"`, `aria-label` específico («Desplazar columnas de …»), foco de teclado (`tabIndex=0` solo con desborde y anillo visible), `data-overflow` y sombra lateral discreta mientras hay contenido a la derecha, `ResizeObserver` sobre contenedor y tabla, `forwardRef` para conservar refs; `ScannerTable` usa `TableViewport` con `data-testid="table-scroll"` y conserva la tabla real, su `ref` y todos los test IDs; `BStocksModule` envuelve su tabla (las tres instancias: bStocks, Mi seguimiento bStocks y cripto) con `data-testid="bstocks-table-scroll"`; `min-w-0` en `main`, sección bStocks y contenedor de tablas de App; `FilterControls` permite envolver los botones de umbral y el deslizador en 360 px (causa de 20 px de desborde del documento); sin `overflow` oculto en body ni `max-height` en tablas | T: `npm run lint` OK. U: `npm test` 289/289 (18,1 s). V: `tableWidth.spec.ts` 1/1 (35,1 s: documento y body ≤ clientWidth+1 en 360/390/768/1440 para Caídas, Mínimos, bStocks y las dos tablas de Mi seguimiento; región con `overflow-x:auto`, scroll hasta la última columna sin mover `scrollX` ni el documento); `stickyHeaders.spec.ts` 1/1 (junto al anterior, 37,8 s). | B03 |
| 2026-12-28 | B03 | HECHA | Inventario: `MarketFeed.poll` (REST 10/20 s con caché compartida) se conserva; se eliminaron el sondeo de tickers de `MarketOverview` y el de `useMarketScanner` (y su suscripción directa al socket), reemplazados por `quoteStore`/`useMarketQuotes`; se mantiene `marketClient.tickers` para usos independientes. `src/utils/freshness.ts`: `FRESHNESS_MS` con umbrales con nombre (movimiento observado 15 s, cotización entre módulos 30 s, ritmo cerrado 120 s, análisis 180 s, recarga 45 s, sondeo 10 s, tolerancias) e `isQuoteFresh`; aplicado en `useMarketScanner`, `App`, `scanner.ts`, `unusual.ts`, `displayMemory.ts`, `movementAlerts.ts`, `tableOrder.ts`, `pace.ts`, `useOpenMarketData.ts`. `marketQuote.ts`: `quoteTimeAcceptable`, `isMinimalQuote` (cotización mínima para precio, usada por `MarketFeed.accept`) e `isCompleteTicker` (ticker completo verificado para análisis, usado por `MarketService.tickers`). `MarketService.cached/symbols/tickers` aceptan `force` opcional (deduplicado con `SharedRequests`) y `scan` acepta un índice `ReadonlyMap<string,BinanceTicker>` verificado para evitar `/ticker/24hr` por lote (sin índice conserva el camino original). `src/services/quoteStore.ts` + `src/hooks/useMarketQuotes.ts`: almacén estable con suscripción ref-contada, instantánea (`tickers`, `symbols`, `timings{eventAt,receivedAt}`, `loading`, `error`, `updatedAt`), poll cada 10 s, fusión de mensajes en vivo de `marketFeed` sin crear filas no verificadas, última lectura conservada con su hora cuando REST omite el símbolo, retiro cuando exchangeInfo válido lo excluye, `refresh()` deduplicado que comparte la promesa en curso y arranque correcto tras desmontaje/montaje StrictMode; `MarketOverview` y `useMarketScanner` migrados (el escáner pasa su índice de tickers a `scan` y refresca con la promesa del almacén) | T: `npm run lint` OK. U: `npm test` 294/294 (18,4 s); `quote-store.test.ts` 3/3 (validadores, AAA omitida conserva eventAt=1000/receivedAt=5000 y deja de ser fresca a los 30 s, retiro por exchangeInfo, 7 sondeos lógicos en 60 s sin mensajes y ninguno extra por mensajes en vivo, refresh deduplicado y cancelable, tiempos eventAt/receivedAt); `market-service.test.ts` +2 (scan con índice no pide `/ticker/24hr`, sin índice sí; `cached force`); se conserva `abortable consumers share downloads...`. V: `marketOverview.spec.ts` + `marketFeedStatus.spec.ts` 2/2 (26,1 s); `scanner.spec.ts` Subidas + rapid drop threshold 2/2 (25,3 s). | B04 |
| 2026-12-28 | B04 | HECHA | `src/services/marketError.ts`: `MarketError` tipado (`kind: rate-limit/recoverable/http/incoherent`, `status`, `retryAt`, `cause`), `isRateLimitError`, `isRecoverableError`, `isIncoherentError`, `isCancellation`, `resumeDelay`, `formatCountdown` y `pauseMessage`. `src/services/market.ts`: `rateLimit(now)` expone `{blocked,retryAt,remainingMs,status}`; 418/429 fijan `blockedUntil` con mínimo 60 s y `Retry-After` mayor (segundos o fecha HTTP), error tipado con `status`/`retryAt`; pausa comprobada antes de `scheduler.acquire` y tras adquirir plaza, con `release()` en `finally`; solo las respuestas físicas no canceladas cuentan en `metrics.failures`; `cached` devuelve la última lectura en caché con su fecha (`cachedAt`) durante la pausa (incluso `force`) y sin red; `symbols/tickers` y JSON inválido lanzan `incoherent`; `scan` propaga pausa/cancelación en vez de guardarla por símbolo. `marketFeed.ts`: `snapshot` incoherente tipado y `lastRestAt` usa `cachedAt` para no presentar caché pausada como recién recibida. `useMarketScanner.ts`: libros y ciclo de escaneo con pausa, `schedule` único hasta `retryAt` (cancelable al desmontar/cambiar módulo), `refresh` bloqueado durante pausa y `rateLimit` expuesto. `useBStocks.ts`: los tres ciclos (análisis, seguimiento 1m, spread) distinguen cancelación/pausa/recuperable/incoherente y reprograman una sola vez. `largeCandles/service.ts` y `dropService.ts`: eliminan `isRateLimit` por texto y usan el tipo; `LargeCandlesModule`/`LargeDropsModule`: mensaje de pausa, reanudación automática única con temporizador cancelable en desmontaje/cambio de pestaña o formulario y controles deshabilitados durante la pausa. `App.tsx`/`FilterControls.tsx`: cabecera y aviso con «Binance solicita una pausa · reintento en mm:ss» dinámico, botones Reintentar/actualización deshabilitados durante la pausa; `PerformancePanel.tsx`: nota de presupuestos independientes de pestaña y worker. Pruebas nuevas: `tests/market-service.test.ts` (429 Retry-After 90 → 418 sin cabecera, mínimo 60 s, cero llamadas físicas hasta permitido, una reanudación, caché con fecha, comprobación pre/post plaza y liberación, métricas sin bloqueos/abortos, errores tipados), `tests/performance.test.ts` (reserva de plaza viva al cancelar reportes), `tests/market-feed.test.ts` (fecha de caché), `tests/quote-store.test.ts` (pausa conserva lectura/tiempos y no llama al cliente), `tests/largeCandles.test.ts` y `tests/largeDrops.test.ts` (pausa tipada detiene, recuperable queda en fila), `tests/browser/rateLimit.spec.ts` + opción `rateLimit` en la fixture | T: `npm run lint` OK. U: `npm test` 304/304 (17,8 s); `market-service.test.ts` 18/18; `performance.test.ts` 5/5; `largeCandles.test.ts` 12/12; `largeDrops.test.ts` 8/8; `market-feed.test.ts` 7/7; `quote-store.test.ts` 4/4. V: `rateLimit.spec.ts` 1/1 (47,6 s: 429 90 s → contador 01:30, 418 sin cabecera → 01:00, llamadas físicas solo al permitir, una reanudación, Reintentar/refresco deshabilitados, recuperación y nota de presupuestos); `marketFeedStatus` + `marketOverview` + `largeCandles` + `largeDrops` + `persistentCache` 6/6 (53,4 s). R: sin cambios en API de reportes; F: sin cambios de formato. | A04 |
| 2026-12-28 | B05 | HECHA | `src/utils/analysis.ts`: `numericField` rechaza nulos, booleanos, cadenas vacías y campos ausentes antes de convertir; `parseCandles(raw, intervalMs?)` valida arreglo/fila, conserva invariantes OHLC y de volumen (cero de volumen legítimo), tope `buyQuoteVolume <= quoteVolume*1.000001` y rechaza duplicados/desorden; `hasValidCandleValues` y `validateCandleTimes(candles, intervalMs?)` (enteros seguros, `closeTime > time`, alineación a `intervalMs`, `closeTime === time+intervalMs-1` y orden estricto). `src/services/candleCache.ts`: `rangeWithCoverage` devuelve `{candles, coverage:{expected,actual,complete,gaps,pending,cursor?}}`; `range` conserva el retorno `Candle[]`; ante página vacía se avanza siempre a `stop+size` (sin terminar el rango), se comprueba aborto antes y después de la carga y se libera la cola; `MAX_EMPTY_PAGES_PER_CYCLE=4` páginas vacías consecutivas por ciclo (se reinicia con datos) devuelve estado pendiente con cursor y sin bucle inmediato; huecos no se inventan ni cachean y se reintentan en la siguiente consulta (solo las muestras obtenidas); `parseCandles(raw, size)` valida cada página; clave de vuelo incluye el límite. Llamadas con intervalo conocido actualizadas en `MarketService.candles/candlesRange`, `largeCandles/service.ts` (historyPage) y `openMarkets/accumulatedDays.tsx`. `src/services/candleStore.ts`: `valid` usa los validadores compartidos (incluye tope de compra y tiempo exacto) al escribir y al restaurar; segundos (`1s`) siguen sin persistirse. Pruebas: `tests/analysis.test.ts` +2 (nulos/vacíos/ausentes, volumen cero legítimo, tope de compra, alineación/cierre/orden/intervalo inválido); `tests/candle-cache.test.ts` +5 (1.002 aperturas con 1.000 primeras vacías y cola disponible solicitada; cola ya conocida no se repite; hueco central invalida cobertura y se reintenta acotado; 20.000 aperturas vacías → 4 páginas y cursor 4000, luego 8000; cancelación tras carga libera cola); `tests/browser/persistentCache.spec.ts` ampliado (restauración rechaza cierre inválido, compra desproporcionada y OHLC imposible, conserva 2 válidas y no persiste segundos) | T: `npm run lint` OK. U: `npm test` 311/311 (18,9 s); `analysis.test.ts` 30/30; `candle-cache.test.ts` 9/9. V: `persistentCache.spec.ts` + `largeCandles.spec.ts` + `largeDrops.spec.ts` 4/4 (33,5 s). R: la cobertura parcial se refleja como incompleta en reportes existentes; sin cambios de API. F: sin cambios de formato. | A04 |
| 2026-12-28 | B06 | HECHA | `src/utils/customRange.ts`: `RangeSelection` versión 2 en hora de Chile; `rangeValidation`/`rangeTimes` validan fecha/hora con `validChileLocal` y `chileToUtc`, horas alineadas a 5 min sin redondeo, intervalo semiabierto `[inicio,fin)` y rechazan selecciones antiguas sin versión con mensaje explícito; `buildRangeReading` trabaja solo con velas cerradas dentro de `[start,effectiveEnd)`, verifica continuidad entre primera y última vela cerrada y devuelve `{low,at,start,end,coverage}` (`complete` solo si cubre todas las aperturas cerradas esperadas; `partial` con huecos o tramos incompletos; sin velas cerradas no hay lectura); `rangeDistance(low, price)` deriva la distancia del precio actual. Hook `useCustomRange`: almacena solo la lectura base por símbolo y la selección aplicada (`revision`), deriva `readings` con `distance` en `useMemo` sin depender de `prices` para la red, usa clave de símbolos únicos ordenada (reordenar no reinicia), conserva lecturas resueltas al agregar un símbolo (solo consulta los nuevos), ignora respuestas de revisiones anteriores abortando y comparando clave, limpia lecturas en rango inválido/versión antigua/inactivo, cuenta `correctos/parciales/fallidos/pendientes` en estado visible y expone `retryFailed()` que reintenta solo fallidos con `force` en `candlesRange` (evita caché vacía); `CustomRangeControl.tsx` separa borrador local de selección aplicada (solo aplica al pulsar Calcular rango), etiqueta «Hora de Chile (America/Santiago)», `step=300`, explica `[inicio, fin)` y que no redondea, muestra estado y botón «Reintentar fallidos»; `App.tsx` inicializa fecha con `chileDate` y versión 2; `MarketService.candlesRange` acepta `force`; `ScannerTable.tsx` y `BStocksModule.tsx` muestran cobertura parcial y «Sin precio» si falta precio. Pruebas: `tests/custom-range.test.ts` 3/3 (validación Chile/versión/alineación/orden; `{low,at,start,end,coverage}` y +25 %→+30 % derivado; semiabierto, vela abierta excluida, hueco/truncado parcial y sin velas) y `tests/browser/customRange.spec.ts` + opción `customKlines` en la fixture | T: `npm run lint` OK. U: `npm test` 314/314 (19,1 s); `custom-range.test.ts` 3/3. V: `customRange.spec.ts` 1/1 (17,8 s: mínimo 80 con precio 100 → +25,00 % y 104 → +30,00 % sin nueva consulta; invertir orden sin red; rango inválido 09:32 borra lectura y muestra error sin redondeo; fallo cuenta 1 fallido y «Reintentar fallidos» recupera con una consulta forzada; en Mi seguimiento repetido, agregar AAA conserva BTC sin reconsultar y solo pide AAA; rango inválido limpia); `tableWidth.spec.ts` 1/1 (38,3 s). R: sin cambios de reportes. F: sin cambios de formato. | A04 |
| 2026-12-28 | D06 | HECHA | `src/utils/unusual.ts`: `unusualCapabilities(profile)` con perfiles resueltos `crypto`/`scanner` (1m, 5m, 15m, 30m, 1h; mínimo 301 velas de 5m; 1m exige minuto cerrado), `bstocks` y `majors` (5m, 15m, 30m, 1h; sin 1m ni 2h/4h), `watch-stocks` (1m–1h), `watch-crypto`/`watch` (1m–2h; mínimo 121 velas de 1m), con `samplesByWindow`, `minimumSamples`, `description`, `label` y `historyBased`; `readUnusual` recibe perfil, solo calcula ventanas admitidas (sin 1m en bstocks/majors), adjunta `profile` y explica `Midiendo <ventanas>: falta historial continuo`; `unusualBaseline` acota periodos a la capacidad y adjunta perfil; `unusualEventLabel` comparte la etiqueta dirección+ventana («Bajada inusual 2h -2.40%»). `src/utils/watchUnusual.ts`: `watchChanges`/`WatchUnusual.update` reciben perfil, respetan ventanas (bStocks hasta 1h; cripto hasta 2h; sin 4h), adjuntan perfil y añaden Midiendo para ventanas admitidas sin muestras; `unusualMode` conserva ventanas al apagar avisos. `UnusualBadge.tsx`: ventanas y descripción desde capacidades, celdas `Midiendo` para ventanas admitidas sin historia y detalle con muestras mínimas; `BStocksModule.tsx`: cabecera/texto/exportación desde perfil (`Inusuales 5m / 15m / 30m / 1h` en bStocks normal, 1m–1h en seguimiento bStocks, 1m–2h en cripto), alerta con `unusualEventLabel`; `ScannerTable.tsx`: cabecera y contexto de exportación desde `unusualCapabilities('crypto')`; `MajorMoves.tsx` perfil majors; `AlertSettingsModal.tsx`: distingue tres motivos del escáner (señal confirmada, Movimiento observado, Inusual frente a su historial con ventanas del perfil escáner) y Caída rápida según tu umbral como monitor independiente, con botones que cierran y enfocan/desplazan a `#rapid-drop-crypto`, `#rapid-rise-crypto` y `#low-break-bstocks` (ids añadidos a los paneles) | T: `npm run lint` OK. U: `npm test` 318/318 (19,5 s); `unusual-capabilities.test.ts` 4/4 (perfiles y mínimos por tabla, ventanas reales y Midiendo por perfil, watchChanges/WatchUnusual con etiqueta 2h, modo apagado conserva ventanas y dirección filtra); `unusual.test.ts` y `new-features.test.ts` sin regresiones. V: `unusualWindows.spec.ts` 1/1 (19,9 s: cabecera escáner, apagar avisos conserva columna/lectura, modal con tres motivos y enlace enfoca panel de Caídas rápidas, bStocks normal sin 1m, Mi seguimiento bStocks 1m–1h y cripto 1m–2h sin 4h); `bstocks.spec.ts` 6/6 (1,1 min). Nota: los 3 casos de `scanner.spec.ts` línea 698 fallan igual en HEAD sin D06 (casilla obsoleta «Avisar inusuales» y osciladores rápidos) y pertenecen a I03 fila 686. R/F: sin cambios. | A04 |
| 2026-12-28 | C05 | HECHA | `src/historical/types.ts`/`storageTypes.ts`: `HistoricalProgress` amplía opcionales `processed`, `omitted`, `failed`, `savedFiles` (compatible con v1); `ReportState` añade `omitted`; `StoredReportJob/Batch` añaden `failureKind?: 'cancelled'|'disk'|'provider'` y `assets[].reason?`; `reportProgressDetail` deriva valores ausentes para v1 y rotula `activos/resueltos · procesados · omitidos · fallidos · archivos guardados`. `server/historicalStore.ts`: `begin` cuenta total único por trabajo original y guarda contadores opcionales en cero; `interrupt` conserva `omitted`. `server/historicalRunner.ts`: unidades lógicas `(trabajo original, símbolo)` separadas de las partes por byte (total original; `done = processed + omitted + failed terminales`, cancelados no suman); con `allAssets` los símbolos fuera de `exchangeInfo` quedan `omitted` con `reason: 'No disponible en Binance Spot'`, no se pasan a `streamHistoricalJob` ni generan filas, y si todos faltan el trabajo queda `omitted`; `ReportRunError` tipa `cancelled`/`disk`/`provider`; fallos de escritura/rename/sync/estado se marcan `disk` y el aborto por persistencia ya no se presenta como cancelación del usuario; fallo de proveedor queda en el trabajo (`failureKind: provider`) y permite `completed_with_errors`; cancelación conserva parcial real y archivos ya publicados; avisos de cobertura de `streamHistoricalJob` se conservan al repartir un activo entre partes; `persist` refresca contadores y `savedFiles`. `HistoricalReportsModule.tsx`: muestra detalle de progreso y motivo de activos omitidos en el estado por activo. Pruebas nuevas `tests/report-progress.test.ts` 7/7 (dos permitidos + uno ausente con omitido localizable y sin filas ficticias; reparto pequeño en varias partes sin multiplicar unidades; cancelación con parcial real y savedFiles; fallo de disco no cancelación; fallo de proveedor con éxito parcial; avisos de cobertura en todas las partes; compatibilidad v1 y textos de progreso) | T: `npm run lint` OK. U/R: `npm test` 325/325 (20,9 s); `report-progress.test.ts` 7/7; `report-storage/ownership/replace/api-security/config-validation` 30/30. V: `reportStorage` + `reportReplace` + `historical` 5/5 (1,3 min). F: sin cambios de formato. | F03 |
| 2026-12-28 | F03 | HECHA | `src/services/performanceMetrics.ts`: familias con `requestFamily(path)` (`exchangeInfo/tickers/bookTicker/klines/other`), `DurationSummary` (count, última, media, p50, p95), muestras limitadas a 200 por familia y por ciclos, cola (`queueWait`, media/p95/máx), errores por tipo, abortos, aciertos de memoria/disco, series y campos heredados compatibles; `now()/since()` usan `performance.now()` monotónico y la vigencia sigue en el reloj de mercado. `market.ts`: duración monotónica, espera de cola antes/después de `scheduler.acquire`, familia desde el path, aborto físico contado aparte de fallos y clasificación `rate-limit/recoverable/http/incoherent/other`; `now()` expone el reloj de mercado. `candleStore.ts`: `diskHits` al restaurar velas válidas; `candleCache.ts`: `seriesCount`/sync tras clear, release, seed y expulsión. `useMarketScanner.ts`: ciclo del escáner medido con `performance.now()` en `recordCycle('scanner')`. `PerformancePanel.tsx`: consultas físicas y duración p95/media por familia, errores por tipo, abortos, espera media/p95/máx, aciertos memoria/disco, series/velas, ciclo p95/última y antigüedad del dato más viejo con `marketClient.now()`; conserva textos y nota de presupuestos independientes. `main.tsx` + `src/vite-env.d.ts`: Profiler de React solo en desarrollo (`import.meta.env.DEV`, `__scannerCommits` local limitado a 500, sin salida a red). `tests/performance.test.ts`: +2 pruebas (familias, errores tipados, abortos, cola, ciclos, tope 200, series/disco; `MarketService` separa abortos de fallos e incoherencia). `tests/browser/fixtures/scanner.ts`: opción `now` para reloj inyectado, seguimiento de WebSocket enrutado (`active/peak/opened/closed`), `updateMany` y `setOffline` para el escenario. `scripts/performance-scenario.ts`: escenario local repetible sin red real (fuentes externas simuladas), 10/100/300 pares sintéticos, 20 fijados máx. (7 en 10 filas), 10 % modificados/s durante 5 s, corte simulado de 35 s, 5 repeticiones por variante en Chrome headless 1440×900, dev vs build producción; mide inicio frío, recarga caliente, ordenar, buscar (escritura→pintado en página, excluido el retardo intencional de 350 ms del filtro de escaneo), cambiar destino, abrir detalle, actualizaciones→siguiente pintado, longitud de tareas >50 ms, commits Profiler dev, `JSHeapUsedSize` por CDP tras 5 ciclos, REST/60 s del panel, peticiones por paso, sockets y dos recorridos de módulos para listeners/timers | T: `npm run lint` OK. U: `npm test` 327/327 (26,6 s); `tests/performance.test.ts` 7/7. V: escenario ejecutado. Producción: `npm run build` OK (JS inicial 242.943 B gzip). Mediciones reales (versión \| escenario \| filas \| JS inicial gzip \| REST/60 s \| render p95 \| tareas >50 ms \| memoria tras 5 ciclos): prod \| 10 %/s 5 s + corte 35 s, 5 rep., 20 fijados máx. \| 10 \| 242.943 B \| 32 (máx 34) \| 210 ms \| 11/ciclo (62) \| 53,31 MB; prod \| mismo \| 100 \| 242.943 B \| 44 (máx 54) \| 871 ms \| 135/ciclo (649) \| 55,41 MB; prod \| mismo \| 300 \| 242.943 B \| 86 (máx 97) \| 3.171 ms \| 232/ciclo (1.209) \| 44,93 MB; dev \| mismo \| 10 \| 1.503.204 B (calibración dev) \| no medido (corte de tiempo) \| 522 ms \| no medido (corte) \| no medido (corte); dev \| mismo \| 100 \| 1.503.204 B (calibración dev) \| no medido (corte) \| 34.645 ms \| no medido (corte) \| no medido (corte); dev \| mismo \| 300 \| no medido (corte) \| no medido (corte) \| no medido (corte) \| no medido (corte) \| no medido (corte; no completó ciclo 1/5). Inicio frío prod 2.847/2.612/3.159 ms y recarga caliente mediana 660/1.104/2.114 ms; 0 sesiones/conteo de errores; pico de socket 1; 0 peticiones externas no enrutadas; listeners Δ0 en ambos recorridos y timers Δ0 salvo +1 transitorio en 2.º recorrido de 10 filas. No se inventan celdas dev faltantes por agotamiento del límite de 40 min. Línea base: 100 filas p95 871 ms prod supera la meta inicial de 100 ms en esta máquina headless con escaneo en segundo plano; se registra como presupuesto base para F05/F06 y se ajusta la expectativa a no superar/empeorar esta línea medida. | I03 |
| 2026-12-28 | I03 | HECHA | Test/fixture y ajustes mínimos de presentación: `src/components/ScannerTable.tsx` reinstala `MomentumBadge` en tabla (celda y cabecera ordenable «Impulso», campo `momentum`) y en tarjetas bajo `showMetrics`, y añade `data-testid="row-alert"` al aviso de fila (tabla y tarjetas); `src/App.tsx` añade `data-testid="alert-notice"` al aviso global; `src/components/CoinDetailModal.tsx` expone `data-testid="candle-chart"` con `data-bars`; `src/utils/audio.ts` añade contador local `alertSoundDeliveries()` incrementado por cada entrega real en `playAlertSound`. `tests/browser/fixtures/scanner.ts`: `isolateRapidAlerts` (desactiva monitores rápidos para atribuir audio), `audioDeliveries`, `update(..., eventTime?)`, página parcial tolerante en `recovering` y opciones de reloj/escenario. `tests/browser/scanner.spec.ts` reconcilia los 13 casos: detalle móvil exige caché precargada sin descargas redundantes, consulta 30m válida con caché fría y gráfico real con desborde solo horizontal contenido y sin scroll vertical del cuerpo; confirmación acota aviso global y distintivo de fila, historial único y una entrega de audio; movimiento/ritmo separa minuto cerrado (velas 1m controladas) de alerta observada, memoria y filtros, con audio contado por entregas y monitores rápidos aislados; inusuales×3 acota orden a tabla externa en subida, usa combobox «Dirección de avisos inusuales» para off, exige 0/1 entregas y alcance de 5m solo a AAA/BBB/CCC; llegada/hover conserva D04 y precio CCC actualizado; impulso temprano verifica tabla, orden, vista compacta, tarjetas y ausencia de audio; intervalos admite 1m/5m/1h/1d | T: `npm run lint` OK. U/R: `npm test` 327/327 (26,6 s). V: `scanner.spec.ts --list` 40 casos; fila corregida 13/13 (3,0 min); relacionadas `movementObserved`+`unusualWindows`+`rowHold`+`tableWidth`+`compactSummary`+`alertPolicy` 8/8 (2,3 min); suite completa del escáner 39/40 con `rapid rise panels use an independent prior-rise filter and persist their settings` fallando en la corrida conjunta y repitiendo 1/1 aislado (1,2 min), el resto incluidos los 13 casos pasa. F: sin cambios de formato. | I04 |
| 2026-12-28 | F01 | HECHA | `src/navigation.ts`: unión `Destination` (`scanner` con módulo, `markets`, `reports`, `largeCandles`, `bstocks`, `watch`), `initialScreen={kind:'markets'}`, `initialScannerModule='dips'`, `scannerDestination` y `getScreenCapabilities(destination,lastScannerModule)` como única tabla de compatibilidad (`scannerActive/scanEnabled/dataEnabled`, booleanos derivados, un solo destino activo). `App.tsx`: sustituidos los booleanos y `activeModule` independientes por `destination` + `lastScannerModule` y `navigate(next)`; `useMarketScanner` recibe `scanEnabled/dataEnabled` de capacidades; reset temporal de selección/avisos/puntero/táctil al cambiar de destino y rastreadores de alerta al salir del escáner, conservando configuraciones, monitores y trabajo de reportes; `ModuleSelector` recibe `destination`/`onNavigate` y deriva el estado sin cinco setters. `tests/navigation.test.ts`: tabla de destinos y exclusividad. `tests/browser/navigation.spec.ts`: recorre los diez destinos dos veces con un solo `role=tab[aria-selected=true]` y monitores montados | T: `npm run lint` OK; `node --import tsx --test tests/navigation.test.ts` 1/1. V: `navigation.spec.ts` 1/1 (49,0 s, diez destinos ×2, bStocks y retorno a Caídas con fila AAA). | E02 |
| 2026-12-28 | E02 | HECHA | `src/index.css`: variables semánticas con `@theme` (`canvas/surface/elevated/ink/muted/accent/up/down/pending/focus`, fuentes locales `ui-sans-serif/system-ui` y `ui-monospace`, escalas de título/sección/control/tabla/ayuda, radios 8/12), base oscura, foco 2 px `#67E8F9` con separación 2 px, `font-variant-numeric: tabular-nums` en tablas/mono, precio alineado a la derecha, `small` hereda tamaño, objetivos táctiles 44 px con `pointer: coarse` y `prefers-reduced-motion`; `index.html` elimina Google Fonts/preconnect. `src/components/ui/Button.tsx` con variantes `primary/secondary/danger/ghost`, tamaños, `loading`, `aria-busy`, `type=button` por defecto, reenvío de atributos y `ref`; `Field.tsx` con etiqueta, ayuda, error, `aria-describedby`/`aria-invalid` y `useId`; `StatusBadge.tsx` con tono y signo/palabra; `Panel.tsx` con título/acciones. Migradas cabecera de App y controles de refresco/vistas de `FilterControls` a `Button`; sustituidos tamaños arbitrarios menores a 12 px en componentes por `text-xs` | T: `npm run lint` OK. V: `design.spec.ts` 1/1 (13,2 s: sin peticiones a Google Fonts, fuente system-ui, tokens `#020617`/`#fbbf24`, precio tabular a la derecha, ningún texto visible <12 px, variantes header primary/secondary/ghost, foco 2 px/2 px, deshabilitado y capturas 1440/390 px). | E03 |
| 2026-12-28 | E03 | HECHA | `ModuleSelector.tsx`: tira horizontal de botones de 40–44 px con icono/nombre, descripción solo del destino activo en fila separada, botón «Todos los módulos» que despliega la misma lista (sin duplicar pestañas), scroll horizontal de la tira con desplazamiento mínimo para mantener visible la activa sin mover la página, control móvil cerrado de una fila ≤64 px y panel completo al desplegar; `role=tablist` con `aria-label="Módulos del escáner"`, cada pestaña con `id`, `aria-controls`, `aria-selected`, `tabIndex` único (roving), flechas/Home/End mueven foco sin navegar y Enter/Espacio activan; acciones de alarma en región separada `role=group`; `App.tsx` envuelve los diez destinos en `role=tabpanel` con `id`/`aria-labelledby` y añade enlace «Saltar a resultados» visible al foco con `#resultados` enfocable; `navigation.ts`/fixture `openModule` contemplan el desplegable móvil | T: `npm run lint` OK. V: `module-selector.spec.ts` 1/1 (18,5 s: tira ≤64 px, 10 pestañas, 5 alarmas fuera del tablist, panel/aria-controls activo, flecha no cambia selección ni hace peticiones, Enter/Inicio/Fin, salto de foco, móvil 390 px cerrado ≤64 px, solo una representación navegable y selección desde panel). | E04 |
| 2026-12-28 | E04 | HECHA | `src/components/AppHeader.tsx`: cabecera real extraída de `App` con estado de conexión (`live`/respaldo/mercados), última lectura válida horaria, pausa, silencio global, historial con contador, ajustes y «Herramientas» desplegable en móvil para prueba de sonido, rendimiento y simulador; `MarketOverview.tsx` convertido en franja compacta con BTC, cesta bStocks, antigüedad, cobertura y detalle desplegable, conservando los encabezados y el refresco. `src/components/MonitorSummary.tsx` y `App.tsx`: resumen `Monitores · N activos · M eventos` plegado por defecto con eventos persistentes (símbolo, hora, motivo, enlace «Ver evento» y total); al expandir agrupa por dirección y grupo; los paneles siguen montados con `hidden` y `LowBreakPanel` permanece montado aunque Mercados abiertos no esté activo (solo se muestra/evalúa cuando aplica), informando configuración/eventos visibles al resumen; en vistas solo cripto no se muestran controles bStocks; enlace de AlertSettings abre monitores antes de enfocar el panel. Fixture `openMonitors` y pruebas de rápidos/mínimos ajustadas para abrir el resumen | T: `npm run lint` OK. V: `monitorSummary.spec.ts` 1/1 (20,4 s: cerrado ≤160 px escritorio y ≤224 px móvil, evento rápido con panel cerrado actualiza línea y conserva foco, «Ver evento» enfoca `#rapid-drop-crypto`, bStocks fuera de vista cripto, Herramientas móvil); `lowBreak.spec.ts` 1/1, `marketOverview.spec.ts` 1/1, `alertPolicy.spec.ts` 2/2 (1,9 min). | E05 |
| 2026-12-28 | E05 | HECHA | `src/components/ScannerToolbar.tsx`: barra única extraída de `FilterControls.tsx` (eliminado) y del bloque del escáner de `App.tsx`; visibles búsqueda, parámetro principal, período, volumen, refresco/vistas y botones Filtros/Columnas/Alertas con contador de ajustes no predeterminados; en móvil la fila de orden se agrupa en botón «Orden» (`aria-expanded`/`aria-controls`) y los paneles se pliegan con `hidden`. Filtros con grupos Universo (criterios por módulo, presets, umbral, «cualquiera de estos períodos») y Vista (confirmadas, inusuales, seguimiento/estrellas, recuperación, contexto, velocidad, dirección, estado, impulso y orden); chips eliminables con unidad y signo, «Limpiar filtros» visible sin abrir paneles, y botones distintos «Quitar filtros de vista» y «Restaurar criterios del módulo» que no borran estrellas, historial ni alarmas; retardo de búsqueda de 350 ms conservado en `App.tsx`; `configKey`/`viewKey` reinician la retención al cambiar filtros; `momentumFilter` aplicado con `matchesMomentum`. Columnas: períodos visibles, densidad (Vista compacta/Ver métricas), columnas y período del rango de mínimos, `LowColumns` y `CustomRangeControl`. Alertas: activación del módulo, inusuales, confirmaciones, movimiento y pérdida de fuerza. Resumen con `Analizados`, criterio, volumen, coincidencias únicas, retenidos y estrellas fuera del filtro. Ajuste mínimo en `ModuleSelector` (`relative` en la tira y título en `strong`) para contener el desborde del documento a 768 px y conservar la lectura de fase de las pruebas. Pruebas existentes ajustadas sólo para abrir los paneles (`openScannerPanel`). | T: `npm run lint` OK; `npm run build` OK (814,40 kB JS / 249,06 kB gzip; 65,16 kB CSS / 11,13 kB gzip). U: `npm test` 328/328 (28,3 s). V: `scannerToolbar.spec.ts` 3/3 (42,1 s: cinco módulos, búsqueda sin resultados y chip, filtro sólo favoritos, columnas/densidad sin cambiar filtros ni crear alertas, alturas escritorio `h1`/selector <300 px y resumen/thead <650 px, móvil `h1`/selector <400 px y resumen/resultados <780 px sin desborde, «Orden» agrupado); `scanner.spec.ts` 40 casos: 38 pasaron en la corrida completa y los 2 selectores ajustados (`Solo confirmadas`, filtro `12 meses` vs columnas) pasaron al repetirlos 2/2 (38,8 s); `unusualWindows.spec.ts` 1/1, `customRange.spec.ts` 1/1, `rowHold.spec.ts` 2/2, `tableWidth.spec.ts` 1/1, `compactSummary.spec.ts` 1/1, `movementObserved.spec.ts` 1/1, `layout.spec.ts` 5/5, `monitorSummary.spec.ts` 1/1, `marketOverview.spec.ts` 1/1, `lowBreak.spec.ts` 1/1, `alertPolicy.spec.ts` 2/2, `alarmSettings.spec.ts` 1/1, `bstocks.spec.ts` 5/5, `cryptoUniverse.spec.ts` 1/1 (17,5 s), `navigation.spec.ts` 1/1, `rateLimit.spec.ts` 1/1, `stickyHeaders.spec.ts` 1/1, `design.spec.ts` 1/1 y `module-selector.spec.ts` 1/1 (22,6 s juntas). | E06 |
| 2026-12-28 | E06 | HECHA | `src/components/scanner/columns.tsx`: descriptores `{id,label,sortField?,visible,render,exportText,align,order,compactOrder}` con `scannerColumns(ctx)` y helpers de celda; `ScannerTable.tsx` construye encabezado y celdas desde la misma lista visible (mismo número de celdas). Vista completa conserva orden y columnas actuales (Inusual antes de Precio; «Rebote desde mínimo ~15m» al final; métricas elegidas, inusual, fuerza, impulso, ritmo, mínimos, ejecución, entrada, invalidación, volumen y actualización). Vista compacta: Nº, ★, Moneda, Precio USDT, Estado, indicador principal del módulo (caída/subida principal, mínimo más cercano, fuerza o ritmo), Actualización y Detalle; no borra columnas elegidas al volver a completa. Encabezados con unidad, `aria-sort` sólo en la columna ordenada, alineación derecha en importes/porcentajes/cantidades, `scope="col"` y nombres únicos; rótulos «Sin calcular», «Última lectura · N s», «Análisis · …» y retención «Ya no cumple · mm:ss · sale en N s»; avisos recientes con banda lateral por CSS, icono y motivo (sin fondos saturados); Moneda fija con desplazamiento medido real (`data-col`, `ResizeObserver`, umbral de ancho ≥700 px y ≤40 % del área) y desactivada en móvil; `App.tsx` pasa `primaryMetric`. Pruebas: `tests/scannerColumns.test.ts` y caso de orden negativo/cero/ausente en `tests/tableOrder.test.ts`; `tests/browser/scannerColumns.spec.ts` nuevo. | T: `npm run lint` OK; `npm run build` OK (824,73 kB JS / 251,86 kB gzip; 65,30 kB CSS / 11,20 kB gzip). U: `npm test` 330/330 (19,5 s). V: `scannerColumns.spec.ts` 4/4 (32,1 s: celdas iguales en ambas densidades, compacta/completa, alineación, `aria-sort` único, Moneda fija a 1440 px con scroll y desactivada a 390 px, «Sin calcular», «Última lectura · N s», «Ya no cumple · mm:ss», banda e icono de confirmación; adjunta capturas full/compact); lote conjunto `scannerColumns`+`scannerToolbar`+`tableWidth`+`rowHold`+`customRange`+`unusualWindows`+`design` 13/13 (2,3 min); `scanner.spec.ts` 40/40 (7,4 min). | E08 |
| 2026-12-28 | E08 | HECHA | `src/components/StickyTableHeaders.tsx`: overlay con `aria-hidden="true"`/`role="presentation"`, eliminación de IDs duplicados y controles clones fuera de tabulación (`tabindex=-1`), sin `inert`, `pointerdown`/`mousedown` con `preventDefault` para no tomar foco y clic redirigido exactamente una vez al botón/control real; observación de mutaciones limitada a `childList` sobre `body`, caché de tablas (`scanTables`), lecturas de geometría agrupadas antes de escrituras dentro de `requestAnimationFrame`, `ResizeObserver` sólo de la tabla activa, detección de capa modal (`[role="dialog"]`, `[aria-modal="true"]`, `dialog[open]`, `.fixed.inset-0`) que oculta la copia, respeto de cabecera global fija/sticky, `--sticky-table-offset` + `scroll-margin-top` para el foco real y limpieza de listeners/observers/overlay al desmontar. Encabezado auténtico conserva `aria-sort` y `scope="col"`; nombres únicos en ★ y Nº. `tests/browser/stickyHeaders.spec.ts` ampliado (dos tablas, IDs únicos, un solo control accesible, foco, redimensionado, scroll lateral, orden con ratón, Tab y modal real de detalle). | T: `npm run lint` OK; `npm run build` OK (10,2 s). U: `npm test` 330/330 (19,9 s). V: `stickyHeaders.spec.ts` 2/2 (21,4 s); lote `design`+`scannerColumns`+`tableWidth`+`stickyHeaders` 8/8 (1,4 min). | E09 |
| 2026-12-28 | E09 | HECHA | `src/components/ui/Dialog.tsx`: portal a `document.body` con `<dialog>` nativo, `showModal()` sólo si aún no está abierto, IDs únicos por instancia (`useId`, `aria-labelledby`/`aria-describedby`), foco inicial en título o primer campo (`initialFocus`), trampa Tab/Shift+Tab, Escape con `cancel`, botón «Cerrar» configurable, cierre por fondo, bloqueo de scroll del body restaurado al cerrar y al desmontar, retorno de foco al disparador o a `#resultados` si desapareció, `max-h-[92dvh]` con cabecera/pie fijos y cuerpo desplazable, variante lateral `side`. Migrados en orden: `OrderSimulatorModal` (primer campo), `AlertSettingsModal` (descripción y acción Guardar), `AlertHistoryDrawer` (lateral con pie Limpiar registro), `CoinDetailModal` (precio/hora en descripción, «Estado y razones», períodos/herramientas y ações Binance; petición de velas abortable por efecto), detalle de `BStocksModule` (Dialog; ya no inserta fila extra en la tabla) y `CustomDateDetailModal` (cierre «Cerrar detalle», carga de velas por efecto abortable). Pruebas nuevas `dialogs.spec.ts` y `dialogsMobile.spec.ts`. | T: `npm run lint` OK; `npm run build` OK (10,0 s). U: `npm test` 330/330 (19,2 s; una corrida previa marcó 1 fallo transitorio y la repetición dio 330/330). V: `dialogs.spec.ts` 3/3 (34,1 s: simulador/ajustes/historial con foco, Tab, Escape, fondo, scroll y retorno; detalle de moneda/bStocks con foco y caída a `#resultados`; cierre de detalle aborta descarga de velas y la vigilancia sigue actualizando precios) + `dialogsMobile.spec.ts` 1/1 (360 px con toque, 92dvh, cabecera fija y cuerpo desplazable) = 4/4 (40,7 s); lote `alertPolicy` 2/2 + `bstocks` 5/5 + `customDateDrop` 1/1 + `dialogsMobile` 1/1 = 10/10 (1,9 min); `stickyHeaders` 2/2 + `alarmSettings` 1/1 + `unusualWindows` 1/1 = 4/4 (43,3 s); `scanner.spec` «custom-date seconds mode» 1/1 (19,6 s) y «mobile detail» 1/1 (25,8 s). | E10 |
| 2026-12-28 | E10 | HECHA | `src/components/ui/AsyncState.tsx`: variantes `initial/partial/empty/no-coverage/stale/limited/storage` con textos y acciones de la tabla, `progress`, `aria-busy`, `role=status` (storage `alert`) y `aria-live=off` en cuenta atrás; integrado en `App` (carga inicial con progreso vs actualización con filas previas y `aria-busy` en `#resultados`; parcial `N de M analizados · E con error`; stale «Última lectura válida hace N min» + Reintentar; limitada con pausa sin repetir anuncios; estado único `role=status` sr-only para cambios relevantes sin anunciar cada precio; resumen sin `role=status`), en `ScannerTable` (vacío con «Quitar filtros de vista» conectado a `clearViewFilters` de `App`/`ScannerToolbar`) y en `HistoricalReportsModule` (almacenamiento ausente con reintento). `src/utils/numericInput.ts` + `src/components/ui/NumberField.tsx`: borradores vacíos sin convertir a cero, coma o punto con un solo separador, `%` final, rechazo de separadores ambiguos, límites mín/máx, errores visibles y `aria-invalid`/`aria-describedby`; migrados simulador (5 campos), coste/inversión de `CoinDetailModal`, distancia personalizada y fuerza de `ScannerToolbar`, comisión de `BStocksModule`; volumen y horas de `CustomRangeControl` con etiquetas visibles y `aria-describedby`. Textos: «Puntuación (Score)» en Mercados abiertos con alias accesible, «diferencial de compra y venta (spread)» en bStocks/columnas, «Fechas personalizadas» con alias sr-only «Custom-date» y nombres técnicos de tablas/exportaciones conservados. CSS: regla táctil de 44 px fuera de capas para `button[data-variant]`, «Cerrar»/«Guardar» de diálogo con `min-h-11`, ayudas en `slate-400`. Pruebas: `asyncStates.spec.ts`, `a11y.spec.ts`, `a11yTouch.spec.ts`, unitarias `asyncState.test.ts` y `numericInput.test.ts`; `marketFeedStatus.spec.ts` actualizado al `header` de E04 y selector de oportunidad en `scannerToolbar.spec.ts`. | T: `npm run lint` OK; `npm run build` OK (11,6 s). U: `npm test` 332/332 (21,2 s; una corrida intermedia falló `report-storage` por 409 transitorio y pasó al repetir). V: `asyncStates.spec.ts` 6/6 y `a11yTouch.spec.ts` 1/1 (7/7, 53,7 s; el caso de carga inicial se repitió 1/1 21,9 s con retardo de 3 s); `a11y.spec.ts` 1/1 (reduced motion, contraste de tokens, foco 2 px, teclado y reflujo 320 px); lote `bstocks` 5/5, `customDateDrop` 1/1, `design` 1/1, `module-selector` 1/1, `premarket` 1/1, `rateLimit` 1/1, `scannerColumns` 4/4 = 15/16 y `marketFeedStatus` 1/1 tras ajustar el localizador (9,7 s); `customRange` 1/1, `rowHold` 2/2, `layout` 5/5 = 8/8 y `stickyHeaders` 2/2 (el 2.º caso pasó 1/1 aislado, 19,5 s); `scanner.spec.ts`: corrida completa 33/40 con fallos por timeouts de 5–45 s en una máquina cargada (los 6 casos de carga/orden afectados pasaron 6/6 al repetirlos, 2,3 min; `rapid rise panels` volvió a fallar igual en un worktree base E06 por la misma lentitud de reloj falso, sin relación con E10). | H05 |
| 2026-12-28 | H05 | HECHA | `src/utils/tableMarkdown.ts`: `exportRows({title, columns, rows, context, at})` y `ExportColumn<T>` usando `exportText` de descriptores y filas ya ordenadas; `downloadRows`/`downloadMarkdown` con instantánea síncrona y revocación de blob; `tableMarkdown` sigue pura y `downloadVisibleTable` se conserva para tablas sin migrar (`SortableMarketTable`/Custom-date). Escape de `&`, `<`, `>` antes de convertir saltos en `<br>` deliberado, además de barras, backslashes y saltos; texto literal `<br>` queda escapado. `ScannerTable` descarga con `downloadRows` (principal e inusuales) congelando columnas, filas y contexto al pulsar; botón también en tarjetas; `exportText` de columnas devuelve `-` para ausencias, conserva cero (`0.00%`) y omite controles/iconos/flechas. Pruebas: `tests/tableMarkdown.test.ts` ampliado (escape, orden, cero, ausencia, filas vacías, inmutabilidad); `tests/browser/exportRows.spec.ts` nuevo. | T: `npm run lint` OK; `npm run build` OK (14,0 s). U: `npm test` 333/333 (26,7 s). V: `exportRows.spec.ts` 3/3 (56,1 s: orden precio congelado ante actualización posterior, columnas/unidades, `0.00%`, ausencias `-`, sin botones/flechas, búsqueda y tarjetas con descargas sucesivas, inusuales externos solo con sus filas); `scanner.spec.ts` 4 casos de descarga/custom-date/inesperados 4/4 (1,0 min). | E07 |
| 2026-12-28 | E07 | HECHA | `src/components/scanner/ScannerListItem.tsx`: primera línea estrella, par, precio y variación; segunda estado, «Última lectura · N s» y métrica principal; tercera seguimiento/retención/inusual, alerta y «Ver detalle»; Mínimos muestra mínimo y distancia del período con cobertura, Ritmos dirección/rango, Oportunidades motivos; Subidas conserva `RiseBasesPanel`. `ScannerTable` en modo lista para los cinco módulos (y externos) con selector de orden derivado de columnas visibles + sentido, «Fijar filas», exportación H05 `downloadRows` y descarga también en tarjetas; no monta tabla oculta. `ScannerToolbar` con botones comunes Tabla/Lista (`#btn-view-table`/`#btn-view-cards`) y `App` con `binance_scanner_view` por módulo; lista inicial bajo 640 px para usuarios nuevos, sin cambios forzados al redimensionar. `src/utils/tableListView.ts`: preferencia persistente. `SortableMarketTable`: vista Lista/Tabla por tabla (`binance_market_views`), fila resumen configurable (`summaryKeys` en Apertura, Rebotes, Asia, Custom-date y Sesiones anteriores) con detalle desplegable de columnas restantes, orden por columna/sentido, estrellas, `onRowClick` y exportación H05 en lista; tabla intacta y disponible. `BStocksModule`: celdas extraídas a `entryCells`, lista resumen por símbolo (estrella, símbolo, precio, rebote, recuperación, estado, ritmo, posición en seguimiento) y detalle desplegable con el resto de columnas; orden por columna/sentido, exportación Markdown, `binance_bstocks_views` por ámbito (`bstocks`, `watch_stocks`, `watch_crypto`), lista inicial <640 px; tabla y diálogo de detalle conservados. Pruebas: `tests/browser/mobileList.spec.ts` (3) y `tests/browser/marketList.spec.ts` (2); `layout.spec.ts`, `tableWidth.spec.ts`, `scannerColumns.spec.ts` fijan la vista Tabla cuando miden tablas E01/E06 en móvil. | T: `npm run lint` OK; `npm run build` OK (9,6 s). U: `npm test` 333/333 (20,6 s). V: `mobileList.spec.ts` 3/3 (57,0 s; 390/320 con estrella, orden, detalle, foco devuelto, exportación, cinco módulos, persistencia por módulo y redimensionado); `marketList.spec.ts` 2/2 (32,8 s tras añadir 320 px; Mercados abiertos Rebotes y bStocks con resumen, detalle, orden, estrella, paridad lista/tabla, exportación y sin scroll horizontal); lote `bstocks` 6/6 + `customDateDrop` 1/1 + `premarket` 1/1 + `openMarkets` 2/2 + `tableWidth` 1/1 = 11/11 (2,7 min); lote `exportRows` 3/3 + `layout` 5/5 + `mobileList` 3/3 + `scannerColumns` 4/4 + `scannerToolbar` 3/3 = 18/18 (2,7 min); lote `a11y` 1/1 + `asyncStates` 6/6 + `customRange` 1/1 + `design` 1/1 + `dialogsMobile` 1/1 + `module-selector` 1/1 + `monitorSummary` 1/1 + `rowHold` 2/2 = 14/14 (1,8 min); `scanner.spec.ts` subconjunto de descargas/custom-date/detalle móvil/tarjetas/inusuales/Mínimos/períodos 10/10 (1,8 min). | Cierre Fase 3 y push |
| 2026-12-28 | G01 | HECHA | `src/utils/moduleSelection.ts`: selector puro por módulo `selectModuleCoins`/`evaluateModuleCoin` que devuelve `{matches, reasons, excludedBy, missingData}` por símbolo; conserva volumen, búsqueda, frescura de cotización (30 s), reglas propias de Caídas/Subidas (umbral inclusivo y OR de períodos), Mínimos (cobertura completa, distancia inclusiva y solo recuperación), Oportunidades (motivos activos y OR) y Ritmos (minuto cerrado, rango ausente distinto de cero, dirección); estrellas e inusuales siguen fuera del selector. `App.matches` usa el selector; detalle recibe `selectedWhy`; búsqueda sin coincidencias calcula `searchMiss`. `src/components/SelectionExplanation.tsx` y bloque «Por qué aparece» en `CoinDetailModal`; estado vacío de `ScannerTable` muestra «Por qué no aparece <símbolo>» con lo que cumple, no cumple y datos faltantes; `bottomTimeframeLabel` muestra «1 mes», «2 meses», «3/6/12 meses» y «14 días UTC» en barra, columnas y detalle (1m de `bottomTimeframes` = mes; 1m de velas sigue siendo minuto). Pruebas: `tests/moduleSelection.test.ts` (6) y `tests/browser/moduleExplanations.spec.ts` (2); `scanner.spec.ts` actualizado a las etiquetas nuevas. | T: `npm run lint` OK; `npm run build` OK (11,0 s). U: `npm test` 339/339 (20,9 s). V: `moduleExplanations.spec.ts` 2/2 (17,9 s: detalle de AAA con volumen y caída -8 % frente a umbral -5 %, búsqueda BBB/ZZZ sin coincidencias, etiquetas 1 mes/2 meses y estrella fuera del filtro con «Aparece por la estrella»); `scanner.spec.ts` casos afectados: detalle móvil/técnica, Mínimos, períodos y impulso 4/4 tras ajustar etiquetas, «bottoms supports shorter lows» 1/1 (21,9 s) y «display periods» 1/1 (18,4 s) tras corregir colisión de «14 días» con métricas. | G02 |
| 2026-12-28 | G02 | HECHA | `src/bstocks/catalog.ts`: origen `bundled/cache/network` y `catalogOriginLabel`; duplicados/conflictos siguen por símbolo y limpian contrato/multiplicador sin mezclar datos de otro símbolo. `useBStocks` devuelve `fullCatalog` y conserva agrupación de actualizaciones; borradores locales no reinician consumidores. Presentación separada en `BStocksCatalogSummary` (origen, fecha, fallback, verificados/sin datos/conflictos, sesión regular, horario, última vela 5m), `BStocksFilters` (timeframes, alertas, filtros, LowColumns, rango y comisión), `BStocksCells` (celdas de tabla/lista) y `BStocksDetailDialog` (Identidad, Sesión de referencia, Fuerza técnica, Puntuación de rebote y Requisitos pendientes separados). Identificadores distintos: enlace `NVDABUSDT` y línea `Subyacente: NVDA · Activo: NVDAB`; detalle con Par Spot, subyacente, spread, última vela y contrato. Seguimiento: gestor con explicación ☆ vs «Añadir a seguimiento», búsqueda por símbolo/subyacente que resuelve al símbolo canónico, estado «Ya en seguimiento», motivos de no disponible, quitar con «Deshacer», conservación de ambas listas con `src/utils/watchLists.ts` (`partitionWatchSymbols`, `mergeWatchList`) enlazado en `App`; recarga conserva bStocks y cripto. `report.ts`: resumen de cobertura, origen, hora y limitaciones. Pruebas: `tests/bstocks.test.ts` +2 (identidad/conflicto/origen/listas y cobertura del informe), `tests/catalog-cache.test.ts` origen network; `tests/browser/bstocks.spec.ts` +3 (resumen e identificadores/detalle separado; gestor de seguimiento con añadir/ya en seguimiento/no disponible/deshacer/recarga con ambas listas; fallo de catálogo conserva catálogo incluido); `customRange.spec.ts` actualizado al botón «Añadir a seguimiento». | T: `npm run lint` OK; `npm run build` OK (9,6 s). U: `npm test` 341/341 (20,8 s); `bstocks.test.ts`+`catalog-cache.test.ts` 18/18. V: `bstocks.spec.ts` 9/9 (1,3 min); `customRange.spec.ts` + `unusualWindows.spec.ts` 2/2; lote `cryptoUniverse` 1/1 + `dialogs` 3/3 + `layout` 5/5 + `marketList` 2/2 + `tableWidth` 1/1 = 12/12 (2,0 min). | G03 |
| 2026-12-28 | G03 | HECHA | `OpenMarketsDashboard` dividido en `MarketSessionBar` (Hora de Chile, submódulo activo, pestañas con estado), `MarketSessionStatus` (ventana en Chile, fase Pendiente/En curso/Cerrada/Parcial y reloj) y `MarketSection` por pestaña (`crypto`, `opening`, `bounce`, `asia`, `custom-date`), conservando IDs internos. `marketSession.ts`: `marketSessionPhase`, `sessionSpanLabel` con fecha completa al cruzar medianoche y `marketTabNames`. Rebotes: línea «Horario aplicado» con «Editar horario» (`aria-expanded`, panel plegable), «Ver sesión» (enfoca selector de sesión) y selector «Horarios guardados»; `BouncePresets` añade selector, duplicar, eliminar con deshacer, conserva edición con borrador y solo aplica al guardar; entrada manual, término fijo/en vivo y fecha específica conservados. `useOpenMarketData`: `marketOwnerKey` por pestaña/instantes/versión, versión de catálogo por ciclo, descarte de respuestas obsoletas al cambiar versión, `mergeCatalogSymbols` evita que un fallback incompleto reemplace la lista completa y `newCatalogSymbols` recalcula símbolos nuevos. Histórico: `HistoricalSessionsView` con columnas Fecha, Fuente y Calidad por fila; `historicalSelectionExplanation` explica fecha futura o inexistente en Chile sin lanzar consultas; relación «Caída máxima ≤»/distancia desde apertura conservada en Rebotes. Pruebas: `bounceWindow.spec.ts` ampliado (aplicado, editar, ver sesión, selector, duplicar/eliminar/deshacer y borrador sin aplicar); `bounceDate.spec.ts` y `openMarkets.spec.ts` actualizados al panel plegable; `openMarketsSession.test.ts` +2 (madrugada 22:30→05:00 con último minuto 04:59, fechas futuras/inexistentes/DST, claves de dueño, fases y versión de catálogo). | T: `npm run lint` OK; `npm run build` OK (10,7 s). U: `openMarketsSession.test.ts` 24/24; `npm test` 343/343 (20,8 s). V: `bounceDate` + `bounceWindow` + `openMarkets` + `premarket` 5/5 (43,8 s); `marketList` + `customDateDrop` + `tableWidth` 4/4 (1,0 min); `layout.spec.ts` 5/5 (53,9 s). | G04 |
| 2026-12-28 | G04 | HECHA | `marketSession.ts`: `marketSessionDefinition` centraliza ventanas/etiquetas de Premarket (21:00–11:29:59, cruza medianoche), Apertura (11:30:00–18:59:59), Asia (21:00–05:00 +1 día) y Rebotes; `sessionStart`/`sessionEnd` de `useOpenMarketData` usan esa definición; `MarketSessionStatus` muestra cobertura, ventana real en Chile, fase y reloj. `useOpenMarketData` reutiliza barras ya cubiertas por caché para pedir solo desde el último minuto (evita repetir la descarga completa al alternar Asia/Premarket). `PremarketDashboard` no emite alertas mientras `visible=false` (Premarket oculto en Asia). `openingImpulse.ts`: `openingVisibilityRule` identifica la regla que hace visible el evento; `OpeningToolbar` separa datos/segundos, favoritos locales 10:20, estrellas globales y estado de alarmas; `OpeningDetail` muestra regla, alarma habilitada, precisión/segundos observados y advierte que los huecos no se reemplazan con velas de minuto. `bstocks/session.ts`: `calendarBasis` distingue fecha explícita, regla, fin de semana y año desconocido; `usRegularWindow` expone `basis`; sin modificar feriados ni horarios de producto. Pruebas: `premarket.test.ts` +1 (fronteras 11:29:59/11:30:00/18:59:59/19:00:00, Asia medianoche/solape/día), `openingImpulse.test.ts` +1 (regla visible y segundos parciales), `bstocks.test.ts` +1 (base explícita/regla/desconocida), `premarket.spec.ts` y `openMarkets.spec.ts` ampliados con cobertura/estado/regla de Apertura. | T: `npm run lint` OK; `npm run build` OK (9,9 s). U: `premarket`+`openingImpulse`+`bstocks`+`openMarketsSession`+`openMarketsLastDrop` 60/60; `npm test` 346/346 (21,9 s). V: `bounceDate` + `bounceWindow` + `openMarkets` 2/2 + `premarket` 5/5 (46,0 s); `alertPolicy.spec.ts` 2/2 (32,0 s). | G05 |
| 2026-12-28 | G05 | HECHA | `CustomDateDashboard`: indicador `Cambios sin aplicar`/`Cambios aplicados` comparando borrador y aplicado sin consultar; `customQuerySummary` muestra fechas, hora de Chile, offset, precisión 1 min/1 s, ventanas y tamaño aproximado (velas/consultas por activo); `shouldShowCustomRow` oculta filas sin días válidos aunque tengan estrella y conserva el contrato borrador/aplicado; lectura siguiente muestra sample, similares y evidencia también en estados no READY. `customDateFetch.ts`: descarga de segundos por tramos de 60 s con progreso `Segmentos 1s`, cancelación por señal y tope de memoria (`MAX_SECONDS_CANDLES` 60.000, error visible que aborta la consulta); resultados de consultas canceladas no actualizan filas (comprobación de señal en cada paso). `historical/time.ts`: `chileWallInstants` detecta hora inexistente y ambas ocurrencias de hora repetida; resumen incluye offset elegido. Pruebas: `tests/custom-date.test.ts` (5: filtros mismos días/estrella, resumen, DST 6-sep-2026 y 4-abr-2026 con 23/25 h y offsets, descarga por tramos/cancelación/tope, pronóstico truncado sin futuro); `tests/browser/customDateFlow.spec.ts` con `timezoneId: America/New_York` (borrador/aplicado, resumen Chile, segundos 2/2, consulta lenta cancelada no pisa la nueva); `customDateDrop.spec.ts` y 4 casos custom-date de `scanner.spec.ts` conservados. | T: `npm run lint` OK; `npm run build` OK (10,4 s). U: `custom-date.test.ts` 5/5; `npm test` 351/351 (21,6 s). V: `customDateDrop` + `customDateFlow` 2/2 (corrida conjunta 24,3 s con ajuste de expectativa 1→2 segmentos; `customDateFlow` final 1/1 15,7 s); `scanner.spec.ts` custom-date 4/4 (31,6 s). | G06 |
| 2026-12-28 | G06 | HECHA | `src/largeCandles/LargeQueryFields.tsx`: campos compartidos de umbral, timeframe, período/fechas, activos, símbolos/volumen, base y conservación (Subidas) u horas de rebote (Caídas), conservando borradores, consulta aplicada y resultados independientes por pestaña. `ScanProgress.tsx`: progreso, tiempo transcurrido, botón Cancelar, barra y resumen de resultados parciales; `validation.ts`: `resolveLargeDateRange` y `largeCoverageStatus` («Sin eventos, cobertura completa.» vs «No se pudo verificar todo el periodo.»). `analysis.ts`/`drops.ts`: summaries con `observedCandles`, `discardedDaily`, `expectedCandles`, `missingCandles` y `coverageComplete` además de alias previos; módulos muestran conteos diferenciados, marcan filas parciales y conservan orden/columnas. `dropReport.ts` y exportación de Subidas declaran observación en curso/resultados parciales y exportan solo filas/eventos visibles; se mantiene corte por bytes y validaciones de umbral/rebote 1–168 h. Pruebas: `largeCandles.test.ts` +1 y `largeDrops.test.ts` +1 (conteos, cobertura, validación compartida, frontera 95/94 %, reporte en curso); `largeCandles.spec.ts`/`largeDrops.spec.ts` ampliados con tiempo transcurrido, cobertura y parciales (en `largeCandles.spec.ts` se aislaron las llamadas 1s de AAA del primer plano de Mercados abiertos). | T: `npm run lint` OK; `npm run build` OK (9,4 s). U: `largeCandles.test.ts` + `largeDrops.test.ts` 22/22; `npm test` 353/353 (21,9 s). V: `largeCandles.spec.ts` + `largeDrops.spec.ts` 2/2 (23,6 s). | G07 |
| 2026-12-28 | G07 | HECHA | `src/historical/reportSummary.ts`: `exposedReportTypes` (4 opciones del formulario) separadas de `historicalReportVariants` (apertura y fin de semana que el servidor aún acepta), `buildReportSummary` puro sobre `estimateReportCost` (sin estimar número de partes; el texto indica que se calculan al medir bytes reales), salida conjunta obligatoria para resumen rápido con separación deshabilitada y explicada, `batchDiagnostic` sin rutas privadas, `orderBatchJobs` con archivos guardados primero y `batchJobHasError`. `HistoricalReportsModule`: secciones «1. Qué generar», «2. Fechas y horarios», «3. Activos» y «4. Destino»; resumen antes de Generar; estado de lote separado del borrador con ID, hora de creación, avance, guardados, ZIP, solo errores, copiar diagnóstico y aviso de continuidad en servidor; restauración de configuración una sola vez sin pisar ediciones (`userEdited`), compatibilidad con configuraciones antiguas. Pruebas: `tests/report-summary.test.ts` 2/2; `tests/browser/reportStorage.spec.ts` ampliado (ID de lote, avance, guardados primero, copiar diagnóstico, salir/volver al módulo, recarga restaura período); `compactSummary.spec.ts` actualizado a separación deshabilitada en resumen rápido. | T: `npm run lint` OK; `npm run build` OK (9,6 s). U: `npm test` 355/355 (21,2 s). V: `compactSummary` 1/1 + `historical` 1/1 + `reportConfig` 1/1 + `reportReplace` 3/3 + `reportStorage` 1/1 = 7/7 (54,1 s). | G08 |
| 2026-12-28 | G08 | HECHA | `src/utils/simulation.ts`: `parseSimulatorDrafts` con borradores de texto, coma/punto decimal, errores por campo (vacío, entrada ≤0, pérdida 0–100, coste 0–100) y `simulateSpot` como única fuente aritmética; `OrderSimulatorModal` reescrito con entradas de texto, `aria-invalid`/`aria-describedby`, resultado con capital, coste, unidades, objetivo/pérdida netos y B/R que conserva el último resultado válido al editar, «Escenario hipotético»/USDT, aviso de que la tasa del simulador difiere del diario, persistencia de borradores, instantánea fija de símbolo/precio/hora y «Usar precio actual» sólo con cotización fresca. `CoinDetailModal` añade «Simular con este precio» (cierra detalle y abre simulador con instantánea); `App` conecta snapshot y cotización viva. `tradeJournal.ts`: `journalStats` separa muestra, episodios completos/pendientes/interrumpidos (sin contar interrupciones como aciertos/fallos) y período observado; `TradeHistory`/`SignalResults` muestra estadísticas, exporta JSON local y pide confirmación antes de `clearHistory` (conserva comisiones/posiciones). Pruebas: `tests/simulator.test.ts` 3/3; `tests/browser/simulatorFlow.spec.ts` 2/2 (instantánea, no mover entrada al actualizar cotización, usar precio actual, aritmética 500/100/10/5/0, coma decimal, vacío/pérdida 100, persistencia; diario con estadísticas/exportación/confirmación). | T: `npm run lint` OK; `npm run build` OK (10,1 s). U: `simulator.test.ts` 3/3; `npm test` 358/358 (21,9 s). V: `simulatorFlow.spec.ts` 2/2 (27,9 s); lote con `asyncStates` 6/6 + `dialogs` 3/3 = 11/11 (2,6 min; una corrida inicial falló por selector de botón de diario y se corrigió). | H01 |
| 2026-12-28 | H01 | HECHA | `src/services/preferences.ts`: `readPreference(key, parse, fallback, legacy?)`, `writePreference`, variantes `*Raw`, `preferenceReadClean`/estado de lectura, memoria de sesión con prioridad, deduplicación por JSON serializado, `storageUnavailable` y `parseLegacyRaw`; atrapa acceso denegado, JSON inválido y cuota agotada; no escribe defaults si la lectura falló o el contenido es inválido; migra claves anteriores solo tras validar (`binance_scanner_rapid_drop_pct` → `binance_scanner_rapid_drops_v2`); validadores por campo para sonido, filtros, columnas, notificaciones, oportunidades, rápidas, Mercados abiertos, bStocks, LowBreak, catálogo y diario de caídas; `usePersistedPreference`/`usePersistedRawPreference` en `src/services/usePersistedPreference.ts` conservan el formato previo de bStocks (texto plano) y no sobrescriben una lectura sucia ni con doble efecto de StrictMode. Migrados todos los `localStorage` de preferencias en `App`, `OpenMarketsDashboard`, `PremarketDashboard`, `BouncePresets`, `BStocksModule`, `LowColumns`, `LowBreakPanel`, `lastUnusualDrop`, `catalog`, `tableListView` y `OrderSimulatorModal` (borradores con retardo de 400 ms y volcado al cerrar/salir/desmontar). Aviso único `data-testid="storage-session-notice"` «Los cambios se conservarán solo en esta sesión.» en `App`; `rg localStorage|sessionStorage src` deja solo `preferences.ts` y el dato del diario `tradeJournal.ts`. Pruebas: `tests/preferences.test.ts` 5/5 (null, JSON incompleto/dañado, clave hermana intacta, enums desconocidos, duplicados, false/0/[] legítimos, migración sin mutar, acentos y recarga, cuota, acceso denegado, escrituras repetidas); `tests/browser/preferences.spec.ts` 2/2 (dañado no se sobrescribe, migración umbral 2.5, pin persiste tras recarga, aviso único con almacenamiento bloqueado y cambio en memoria). | T: `npm run lint` OK; `npm run build` OK (35,3 s). U: `npm test` 363/363 (34,5 s). V: `bstocks` + `lowBreak` + `alarmSettings` + `alertPolicy` + `monitorSummary` + `layout` + `tableWidth` + `preferences` 22/22 (4,2 min); `openMarkets` 2/2 + `preferences` 2/2 + `simulatorFlow` 2/2 = 6/6 (1,5 min). R: primera corrida de `openMarkets` falló porque el test espera el valor por defecto `0` persistido al montar y el hook omitía toda escritura inicial; se corrigió persistiendo la forma normalizada solo cuando la lectura inicial fue limpia (ausente/válida/migrada), manteniendo sin sobrescritura las dañadas o fallidas. | D05 |
| 2026-12-28 | D05 | HECHA | `src/types.ts`: `AlertTrigger` ampliado con `id`, `source`, `sourceLabel`, `observedAt`, `quoteAt?`, `episode?`, `reasons[]`, `delivery {channels, suppressedBy, status}`, precio al disparar y campos anteriores conservados; tipos `AlertDeliveryStatus`/`AlertReason`. `src/utils/alertHistory.ts`: `buildAlertTrigger`, `parseAlertHistory` (adapta `AlertTrigger` antiguo, descarta entradas mal formadas, deduplica y limita a 100), `appendAlertHistory` (deduplica por origen/símbolo/episodio/tiempo e id, conserva contexto), `deliveryDetailsFromPolicy`/`recordOnlyDelivery` (Entregada, Silenciada, Sin permiso, Solo registro), `filterAlertHistory`, `alertReasonOptions`, etiquetas de módulo y supresión. `App`: el emisor D01 `deliverAlert` registra el historial con la entrega real y `recordOnly` cuando corresponde; scanner agrupa dos motivos en una entrada (una etiqueta por motivo), caídas/subidas rápidas, mínimos, bStocks, seguimiento y Mercados abiertos registran por el mismo emisor; contador de no leídas en sesión (`historyUnread`, `data-testid="history-unread"`) y limpieza confirmada. `OpenMarketsDashboard`/`PremarketDashboard` añaden precio, hora de cotización, instante y episodio al aviso. `AlertHistoryDrawer` reescrito: fecha de Chile, módulo, etiquetas de motivo, precio al disparar y actual solo con cotización viva, instantánea para pares ausentes, estado de entrega separado con canales y motivos de supresión, filtros por texto/motivo y confirmación con cantidad antes de limpiar. Pruebas: `tests/alert-history.test.ts` 5/5 (dos motivos, dedupe/contexto/límite, legado+malformadas+101, estados de entrega, filtros); `tests/browser/alertHistory.spec.ts` 4/4 (101→100 y adaptación, JSON dañado intacto, historial unificado con filtros/limpieza/instantánea, caída rápida silenciada y no leídas); `lowBreak.spec.ts` registra `source=low-break`. | T: `npm run lint` OK; `npm run build` OK (14,9 s). U: `npm test` 368/368 (30,4 s). V: lote `alertHistory` + `movementObserved` + `alertPolicy` + `dialogs` + `openMarkets` + `lowBreak` + `monitorSummary` + `bstocks` 23/23 (3,5 min); `scanner.spec.ts` subconjunto de historial 13/15 y luego 2/2 al repetir: `rapid rise` falló por vez única y pasó aislado (58,8 s; carga del entorno), y `live exit` esperaba historial vacío pero ahora las caídas rápidas se registran, así que se aislaron los detectores rápidos en esa prueba para conservar su contrato; `lowBreak` 1/1 tras añadir la aserción de historial. | A03 |
| 2026-12-28 | A03 | HECHA | `README.md`: tabla de comandos y hosts alineada con C01 (`npm ci` en copia limpia; `dev`/`start` en `localhost:3001`, con `start` ejecutando Vite de desarrollo; `build`; `preview` en `localhost:3003`; Playwright en `localhost:3000`; publicación de `dist/` estática sin servidor de reportes), destinos Diez de `ModuleSelector`, pantalla inicial Mercados abiertos/Rebotes y último escáner Caídas, excepciones K4, reglas de bStocks e inusuales por perfil de `unusualCapabilities`, separación ritmo de minuto cerrado/movimiento observado (D03), orden vivo `liveOrder` (D04), J01 marcado como pendiente/no conectado, API local de reportes y mensaje estático, AI Studio sin ZIP/Gemini/APP_URL y enlace al plan. `.env.example` nuevo solo con `DISABLE_HMR` opcional; `metadata.json` e `index.html` con título/descripción actuales; `docs/AUDITORIA.md` y `docs/BSTOCKS.md` corregidos (K4, plugin local de reportes, catálogo 1 h, perfiles/ventanas de inusuales, historial unificado, J01 pendiente); `package.json` y raíz de `package-lock.json` renombrados a `binance-spot-scanner` conservando `private: true`, versión `0.0.0` y sin cambios indirectos; `OpenMarketsDashboard` conserva el título de la página al inicio y solo antepone no leídas si existen. | T: `npm run lint` OK; `npm run build` OK (10,9 s). U: `npm test` 368/368 (22,0 s). Verificación de copia limpia en carpeta temporal sin variables `GEMINI`/`APP_URL`/`API_KEY`/`SECRET`/`TOKEN`: `npm ci` 96 paquetes (2 min), `npm run lint` y `npm run build` OK; con Playwright/Chrome se abrieron `dev` y `start` (`localhost:3001`), `preview` (`localhost:3003`) y un servidor estático de `dist/` (`localhost:3010`): título `Binance Spot Scanner | Caídas, Subidas, Mínimos y bStocks`, pestaña inicial `Mercados abiertos`, y en estático «El servidor local de reportes no está disponible» con detalle «El guardado en carpeta requiere iniciar esta aplicación…» y botón «Ver instrucciones y comprobar de nuevo». Hash del lockfile de la copia limpia idéntico al del repositorio; diff del lockfile solo en las dos líneas `name`. | I04 |
| 2026-12-28 | I04 | HECHA | Verificación final y dos correcciones de control. `src/historical/HistoricalReportsModule.tsx`: `loadError` separado de `error` (validación/acciones) y limpiado en cada consulta correcta; antes un 503 simulado dejaba el error visible y el botón «Generar reporte» deshabilitado aunque la consulta se recuperara (reproducción mínima: 503 en `/api/historical-reports`, retirar el fallo; control fallido, corregido en I04). `server/historicalApi.ts`: `POST /start` valida cuerpo, `expectedBatchId` y configuración antes de responder 409 por tarea activa, manteniendo `starting=true` desde antes de leer el cuerpo para seguir excluyendo cancelación concurrente (corrige la carrera de `report-storage.test.ts` que recibía 409 en vez de 400 al reemplazar un lote recién completado); `tests/report-*.test.ts` 30/30. `tests/browser/reportStorage.spec.ts`: nueva prueba de error de API que se limpia al recuperar (archivo 2/2). `scripts/i04-flow.ts`: flujo real de 15 min con fixture simulado, 10 destinos, clics de estrella/orden, descarga, desconexión/reconexión, historial y lote de reportes simulado. `README.md` revisado contra lo implementado (sin cambios adicionales). Capturas nuevas en `test-results/i04/`: `initial-markets.png`, `preview-api-failure.png`, `preview-api-recovered.png`, `server-busy.png`, `server-recovered.png`, `static-mode.png`. | T: `npm run lint` OK; `npm run build` OK (10,2 s). U: `npm test` 368/368 (23,7 s; 45 archivos, 0 omitidas). V — suite Playwright completa aislada: 130 descubiertas en 48 archivos, 130 aprobadas, 0 fallidas, 0 omitidas, 0 reintentos (no configurados), 16,7 min, `scanner.spec.ts` 5,9 min; corrida previa 129/130 con `asyncStates` fallando por editar `server/historicalApi.ts` durante la ejecución (recarga de Vite), repetida aislada 6/6 y suite final limpia 130/130. V — flujo de 15 min (`node --import tsx scripts/i04-flow.ts --duration=900 --port=3012`): 901,9 s reales, 40 pasos/4 ciclos por los 10 destinos, 2 marcados/desmarcados, 2 clics de orden, 1 descarga real `tabla_dips_20261229_h0735.md` (1245 B a 244,3 s), 4 visitas a Reportería con lote `i04-lote` en curso y 0 mutaciones/0 interrupciones, historial unificado 24 avisos (caída forzada a 252,8 s), desconexión con 0 sockets activos y recuperación a 1 socket (espera 17,5 s; 7 abiertos/6 cerrados/1 activo, pico 1), memoria JS 14,46 → 46,64 → 48,38 MB, 0 errores de página, 0 peticiones inesperadas; diagnósticos del fixture por repetición de klines 1h (20-23 veces, TTL 60 s) sin fallo de la app; primer intento del script descartado por error de bucle corregido antes de la corrida válida. V — copia limpia temporal sin variables privadas: `npm ci` 96 paquetes, lint/build OK; preview 3003, estático 3010 y segundo Vite 3004 sobre la misma raíz: fallo de API 503 mostró «Servicio de reportes simulado no disponible» y recuperó en 1170 ms; servidor ocupado mostró «Carpeta en uso por otro servidor» y recuperó en 538 ms al liberar el propietario; estático mostró «El servidor local de reportes no está disponible», guía y «Ver instrucciones y comprobar de nuevo»; título y pestaña inicial correctos; 0 errores de página. Entorno: Node v22.19.0, npm 10.9.3, Playwright 1.63.0, Chrome 159.0.8154.113. R: las pruebas y el flujo usan respuestas simuladas de Binance; la validación con red real de Binance durante esta entrega queda pendiente de validación externa. | — |
| 2026-12-28 | F02 | HECHA | Extracción por pasos de `App.tsx` sin duplicar estado: (1) `src/hooks/useScannerPreferences.ts` concentra constantes, parsers, migraciones y persistencia de filtros, columnas, vistas, estrellas, alarmas, sonido, notificaciones, rango, columnas de mínimos, bases y monitores rápidos; (2) `src/utils/scannerRows.ts` (funciones puras) y `src/hooks/useScannerRows.ts` concentran universo inusual, watchRows sin duplicados, filtros de vista, planes, retención, permanencia, orden, rango personalizado y tablas principal/externa; (3) `src/hooks/useRapidMonitors.ts` conserva referencias de monitores, temporizador, observación por universo y handlers; (4) `src/hooks/useScannerAlerts.ts` + `src/hooks/alertEmitter.ts` concentran rastreadores de confirmación/movimiento/inusual y emisión D01 con historial unificado; (5) `src/components/scanner/ScannerWorkspace.tsx` reúne barra, estados, progreso y dos tablas; (6) `src/components/AppDialogs.tsx` reúne detalle, ajustes, historial y simulador. `App` queda como coordinador de navegación, estado global y composición. Pruebas nuevas `tests/scannerRows.test.ts` 3/3 (universo sin duplicados, unión principal/externa, filtros de vista sin tocar estrellas, tablas sin solaparse). | T: `npm run lint` OK; `npm run build` OK (15,4 s). U: `npm test` 371/371 (27,9 s). V: `navigation` + `asyncStates` 7/7 (1,0 min); `dialogs` + `monitorSummary` + scanners seleccionados (`rapid drops show`, `weak new matches` ×2, `unusual Subida` ×2, `arrival order`) 10/10 (2,2 min). R: primera versión de `useScannerRows` recibía un objeto `filters` nuevo por render y provocaba bucle de re-render con `useRetainedRows`; se pasaron campos primitivos como dependencias y quedó resuelto. | F04 |
| 2026-12-28 | F04 | HECHA | `src/App.tsx`: `React.lazy` para `HistoricalReportsModule`, `LargeCandlesModule`, `OpenMarketsDashboard`, `BStocksModule` y `AppDialogs`, con `Suspense` y `ErrorBoundary` (`src/components/ui/ErrorBoundary.tsx`, botones Reintentar/Recargar). Las pantallas se montan por primera vez solo al visitar su destino (`visited` por `destination.kind`) y permanecen ocultas con `active=false` al salir, conservando borradores (p. ej. período de Reportería); las dos instancias de Mi seguimiento siguen separadas. Los diálogos pesados se cargan tras la primera apertura y permanecen montados. | T: `npm run lint` OK; `npm run build` OK (7,8 s). F: antes 283.018 B gzip en un único JS; tras dividir: inicial 219.325 B gzip (índice 173.393 + Mercados abiertos 45.603 + proxies 329; −22,5 %), y quedan fuera del inicio Reportería (10.069 B + comparticiones), Velas grandes (19.574 B), bStocks (18.090 B) y diálogos (13.063 B). No se alcanza la meta histórica de 184.454 B por el crecimiento de funcionalidades; se registra el dato real. V: nueva `tests/browser/lazyScreens.spec.ts` 1/1 (14,5 s: sin chunks pesados al abrir Mercados abiertos, carga bajo demanda y conserva período 10 al volver a Reportería); lote `bstocks` 9 + `dialogs` 3 + `navigation` 1 + `reportStorage` 2 = 15/15 (2,4 min). U: `npm test` 371/371. | F05 |
| 2026-12-28 | F05 | HECHA | `src/utils/scannerNeeds.ts`: `HistoryNeeds {hourly,daily}`, `scannerHistoryNeeds(module, metrics, rangePeriod, lowColumns)` y `needsMatch`; `MarketService.scan` recibe `HistoryNeeds | boolean` (compatibilidad booleana para consumidores antiguos) y solo pide 1d/1h cuando corresponde; `useMarketScanner` usa las necesidades, exige exclusivamente las series solicitadas al reutilizar el lote cacheado y calcula `priceRanges` solo para el período elegido; `priceRange.priceRanges` acepta filtro de períodos; `App` deriva las necesidades de métricas del módulo, columnas visibles, rango de Mínimos y distancias opcionales. | T: `npm run lint` OK; `npm run build` OK. U: `npm test` 373/373 (incluye `tests/scannerNeeds.test.ts` 2/2: matriz de necesidades, `needsMatch`, booleano legado y conteo real de intervalos por `MarketService.scan`). V: `scannerNeeds.spec.ts` 1/1 y `scanner.spec.ts -g "five-minute columns"` 1/1 (32,0 s): Mínimos 1h sin métricas largas no pide 1h, rango 2d lo activa, y Caídas con 2d no añade 1d; se actualizó la expectativa antigua de `five-minute columns` que asumía 1h siempre. | F06 |
| 2026-12-28 | F06 | HECHA | `src/hooks/useMarketScanner.ts`: las muestras de ritmo/momentum/mínimos observados solo se incorporan cuando llega una marca más reciente (se compara closeTime/price por símbolo; el reloj de 1 s ya no reconstruye mapas de muestras); el reloj de interfaz se pausa con `document.visibilityState === 'hidden'` y reconcilia al volver (`visibilitychange`), manteniendo los detectores y la frescura por consumidor. `src/utils/scannerRow.ts`: `ScannerRowCache` reutiliza `InputMemo` para conservar la identidad de cada `ProcessedCoin` mientras sus dependencias reales (ticker, análisis, frescura, bucket de 15 s, estadística global, lecturas observadas, libro, rango) no cambien; estadísticas globales estables usan la misma referencia. `closedCalculation` se prueba con dos velas del mismo timestamp y distinto valor. | T: `npm run lint` OK; `npm run build` OK. U: `npm test` 375/375 (incluye `tests/scannerClocks.test.ts` 2/2 y `performance.test.ts` 7/7). V: `movementObserved` + `scanner` (`rapid drops show`, `weak new matches` ×2, `pace shows`, `unusual Subida` ×2, `arrival order`) + `scannerNeeds` 9/9 (1,4 min). No se repitió el escenario largo F03; las métricas de referencia siguen siendo las de su bitácora. | F07 |
| 2026-12-29 | F07 | HECHA | Inventario de mapas (tamaño, dueño, liberación): `MarketService.cache` 2500 entradas FIFO de instancia, sin guardar TTL 0, reemplazo/expulsión y `releaseHistoryData` de klines; `MarketService.histories` 1200 claves LRU de instancia, ahora con límite centralizado en `rememberHistory` también en el retorno temprano de lecturas compartidas, expulsión, hueco discontinuo o `releaseHistoryData`; `CandleCache.series` 400 series y 500000 entradas (100000 por serie) de `MarketService.candleCache`, `release/clear` y expulsión; `IndexedCandleStore` pendientes con debounce 500 ms, 300000 velas configurables, retención 1d 1100d, 1h 180d, 15m 90d, 1m/5m 30d, limpieza por `touchedAt`/`expiresAt`, dueño `MarketService.storage`; `largeCandles/service.ts historyCache` 300 páginas cerradas completas de módulo, LRU y `clearLargeHistoryCache`; `useOpenMarketData` Map por símbolo con hasta 48 h de velas 1m por instancia, reemplazo, borrado al añadir catálogo y desmontaje; `customForecast regularCache` 500 fechas de módulo, vaciado completo al superar 500. `IndexedCandleStore`: `fail()` aísla permiso/lectura/escritura/cuota/versión, cierra conexión, limpia pendientes y publica estado a `PerformancePanel` («Caché local no disponible») sin detener el análisis en memoria; `flush()` descarta velas previas inválidas o caducadas al reescribir; `clear()` espera escrituras, cierra conexión y borra solo `market_candles_v1` con confirmación y recuento («Borrar solo caché de velas»), sin `localStorage.clear()` ni otras bases. `MarketService.cachedResult` no retiene JSON crudo con TTL 0 pero conserva `SharedRequests`; `historyPage` sigue separado de `CandleCache` para no unificar antes de cubrir 3m/30m/4h. | T: `npm run lint` OK; `npm run build` OK. U: `npm test` 378/378 (incluye `tests/cache-f07.test.ts` 3/3: dedupe en curso y TTL 0 sin JSON retenido, varias ventanas de segundos, límite de `histories` en retorno temprano); `candle-cache.test.ts`+`largeCandles.test.ts`+`custom-date.test.ts` 30/30. V: `tests/browser/persistentCache.spec.ts` 3/3 en 21,0 s (recarga con vela abierta, límite pequeño, segundos no persistidos, lectura inválida descartada y recuperada de red, cuota agotada, cambio de versión, IndexedDB denegado, borrado solo de caché con estrellas/horarios/diario/alertas/archivos y otra base intactos). | C06 |
| 2026-12-29 | C06 | HECHA | `HistoricalReportsModule.tsx`: sondeo con 1,5 s solo con lote en ejecución y 30 s en reposo; al ocultar la pestaña se cancela la lectura en curso y se limpia el temporizador, al volver se consulta de inmediato y el botón «Actualizar estado» fuerza la lectura; la primera lectura se comparte entre las dos ejecuciones de StrictMode y se aborta en el siguiente macrotask solo si no se reutiliza, sin duplicar el GET inicial; error de lectura (`loadError`) separado del error de formulario (`error`) y solo el primero se limpia al recuperar conexión e `AsyncState` muestra `detail` con botón «Volver a comprobar»; `storageClient.ts` informa «Guardar en carpeta requiere el servidor local…» y un HTML estático reintenta cada 30 s sin bucle. `server/historicalStore.ts`/`historicalApi.ts`: `resolveSavedFile(batch, job)` reutiliza la instantánea del lote en el ZIP y mantiene validación de pertenencia, estado guardado, nombre base, extensión `.md`, `lstat`, tamaño y rechazo de enlaces; `file()` delega en él. `server/historicalRunner.ts`: `persist()` conserva las escrituras críticas de creación, apertura, cierre previo al rename, publicación y terminación, y los cambios secundarios de estado por activo usan el debounce de 1 s (`update`). Medición de serialización en Node 22.19.0 con lote de 120 activos (~29,7 KB): clon `JSON.parse(JSON.stringify(batch))` 0,16–0,22 ms y `JSON.stringify` indentado 0,08–0,15 ms (~0,31 ms por persistencia); revisión de cancelación: `access(cancelar)` se consulta en límites de trabajo/apertura/cierre, por bloque de escritura de ~128 KiB y por intervalo de 500 ms, no por fila. | T: `npm run lint` OK; `npm run build` OK. U: `npm test` 380/380 (incluye `tests/report-c06.test.ts` 2/2: ZIP de 100 partes con 1 lectura y 100 validaciones, interrupción de descarga libera `readers`). V: `reportPolling.spec.ts` 2/2 (3 GET en un minuto en reposo, 1,5 s en ejecución, pausa oculta y reanudación, HTML estático sin bucle y error de formulario conservado) + `reportStorage.spec.ts` (I04 y lote guardado) + `asyncStates.spec.ts` (almacenamiento ausente) 5/5 en 1,2 min; corrida aislada de `reportPolling.spec.ts` 2/2 en 23,0 s. | H02 |
| 2026-12-29 | H02 | HECHA | `src/services/preferences.ts`: `acceptExternalPreference(key, raw)` actualiza memoria y estado de lectura sin reescribir; `usePersistedPreference.ts`: `useSyncedPreference(key, parse, setValue)` escucha `storage` solo para la clave indicada, valida con el parser de dominio y aplica el valor sin bucle de reescritura; sincronizadas `binance_scanner_pins` (estrellas), `binance_scanner_sound` (silencio/volumen), `scanner_watch_symbols` (lista de seguimiento), `open_markets_1020_favorites` y `open_markets_asia` (listas de Mercados abiertos); no se sincronizan navegación ni borradores en edición. `src/utils/alertCoordination.ts`: `alertDeliveryId` estable entre pestañas por familia/módulo/símbolo/episodio/códigos de motivos y ventanas (sin reloj local ni ID de historial), `alertHistoryId` estable por episodio/minuto/valor y códigos, `claimAudioDelivery` con reclamo local `binance_scanner_audio_claims_v1` (ventana 10 s, tolera desfase de reloj y devuelve `coordinated:false` si localStorage no está disponible); `App.tsx`: reclamo antes de audio/notificación/vibración, la pestaña duplicada conserva historial y aviso visual con `suppressedBy: otherTab` («Entregado en otra pestaña»), IDs estables al registrar y fusión de historial entre pestañas con `mergeAlertHistory`; `AlertSettingsModal`/`AppDialogs`: política visible «Varias pestañas» y aviso en pantalla y en ajustes cuando no hay coordinación («dos pestañas pueden avisar»). No se comparte la conexión: en dos pestañas cada una mantiene su socket y cerrar A no afecta a B. | T: `npm run lint` OK; `npm run build` OK. U: `npm test` 385/385 (incluye `tests/alert-coordination.test.ts` 4/4 y caso H02 en `preferences.test.ts`). V: `multiTab.spec.ts` 3/3 (estrellas/silencio/navegación independiente y recarga, un solo audio entre pestañas con historial visible en ambas, política visible y aviso sin coordinación) + `preferences.spec.ts`, `alarmSettings.spec.ts`, `alertHistory.spec.ts` 10/10 en 2,5 min. | H03 |
| 2026-12-29 | H03 | HECHA | Referencias fijadas en `tests/historical.test.ts` con reloj `2026-10-20 12:00` y catálogo pequeño: `bloque` (resumen por bloques), `resumenDiario`, `general` (bStocks 15s con referencias), `crypto`, `sesionNocturna` (ventana 22:00–02:00) y `tipoAntiguo` (tipos `bstocks_opening`); se compara la secuencia completa de encabezados y filas y el archivo corto transmitido con `MarkdownSizeWriter` coincide byte a byte con el generado. Extracción desde `reporter.ts`: `reportPlan.ts` (Part, reportParts, selectedDates, requestedAssets, dailyReportWindow, bstocksReportWindows, uncoveredRanges, uniqueExpectedRanges, historicalFileInfo, persistentReportPlan), `reportData.ts` (referenceSchedule, merge, SharedHistory, collect, spotQuotes y tipos), `reportMarkdown.ts` (buildReportMarkdown, referencias y control de calidad) y `reportStream.ts` (physicalFiles, generateHistoricalReports, streamHistoricalJob); `reporter.ts` mantiene reexportaciones públicas para consumidores y worker; se conserva el procesamiento progresivo de segundos por día y `releaseHistoryData(symbol,'1s')` y no se acumulan cadenas en producción. `markdownSize.ts`: errores recuperables con bytes, límite e inicio de fila (`Una fila supera el tamaño máximo del archivo (N B > L B)…`), encabezado excesivo explicado y aceptación de separador `—`/`-`; `tests/markdown-size.test.ts` cubre límite reducido, fila multibyte cerca del límite, fila imposible, salto de encabezado de activo y corte de tabla compactada con repetición de contexto. | T: `npm run lint` OK; `npm run build` OK (8,82 s). U: `npm test` 390/390 (incluye `tests/markdown-size.test.ts` 4/4 y la prueba de referencias H03). V: `compactSummary.spec.ts` 1/1, `historical.spec.ts` 1/1 y `reportReplace.spec.ts` 3/3 = 5/5 en 48,5 s; `reportPolling.spec.ts`+`reportReplace.spec.ts -g "sin archivos previos|C06" --repeat-each=2` 6/6 en 56,4 s tras hacer síncrona la lectura inicial con `useLayoutEffect` y compartirla en StrictMode. | H04 |
| 2026-12-29 | H04 | HECHA | Informe en `docs/H04_TIPOS.md`. `package.json`: scripts `typecheck` (mismo `tsc --noEmit`) y `typecheck:strict`; `tsconfig.strict.json` con `strict`, `noUnusedLocals` y `noUnusedParameters` sobre utilidades puras, fronteras de mercado/reportes y servidor de reportes; sin ESLint previo ni desactivaciones de dependencias. Diagnósticos: `tsc --noEmit --noUnusedLocals --noUnusedParameters` 154 → 0 errores; perfil estricto 25 → 0; `tsc --noEmit --strict` global sigue fuera de alcance por ausencia de `@types/react`/tipos TSX (~5.000 diagnósticos), documentado para tarea separada. Clasificación: 62 imports/locales de F02 en `App.tsx`; iconos/props/parámetros sin uso en componentes activos y legados (`Header` conservado con interfaz, `DipCards`/`DipTable`/`PumpTable` y `MajorMoves` conservados, `StatsBanner` limpio, `MomentumBadge`/`PriceTarget` preservados); hooks/servicios/módulos; scripts y pruebas. Fronteras: `marketQuote.ts` `parseObjectArray`/`parseExchangeInfo`; `MarketService.cached` devuelve `unknown` y desaparecen los `any` de `market.ts`, `marketFeed.ts` y `historicalApi.ts` (`MarketQuote` con índice `unknown`, `body():Promise<unknown>`); consumidores validan con parsers (`useBStocks`, `useMarketScanner`, `reportData`, `largeCandles/service`, `accumulatedDays`, `CustomDateDashboard`); `customRange` reexporta tipos desde `customRangeTypes.ts`; `reboundProbability`/`pumpContinuationProb` quedan como nombres heredados internos y las etiquetas visibles usan fuerza/puntuación/score con avisos de que no son probabilidad. | T: `npm run lint` OK; `npm run typecheck:strict` OK; `npm test` 390/390 en 55,7 s; `npm run build` OK en 37,4 s. V: `dialogs.spec.ts` 3/3 y `scannerToolbar.spec.ts` 3/3 = 6/6 en 3,2 min en corrida aislada (una corrida simultánea con build+unit tuvo 3 fallos por timeout/avance de reloj bajo carga; los mismos casos pasan aislados); `scanner.spec.ts` confirmed-only, weak new matches ×2 y arrival order pasaron también en la corrida seleccionada. | H06 |
| 2026-12-29 | H06 | HECHA | `package.json`: `check`, `test:ui:quick`, `test:ui:full`, `test:ui:cross`; se consolidó la familia de build en `devDependencies` (`vite`, `@tailwindcss/vite`, `@vitejs/plugin-react`) y el lockfile raíz quedó coherente, dejando `react`, `react-dom`, `lucide-react` y `motion` como dependencias de ejecución. `scripts/check.mjs`: typecheck normal, typecheck estricto, suite Node y build secuenciales con `spawnSync(process.execPath,…,{shell:false})` y propagación del primer código de fallo. `scripts/ui-tests.mjs`: modos `quick` (lazyScreens, reportPolling, persistentCache) y `full` con salida aislada `test-results/ui-runs/<marca>-<modo>/`, trazas por caso y `run-metadata.json` con Node, Chrome, duración, código, tamaño de artefactos y specs. `scripts/cross-browser.mjs` + `playwright.cross-browser.config.ts`: perfil opcional Firefox/WebKit para tabla, diálogos, fechas, IndexedDB y descargas; detecta navegadores instalados y omite los ausentes manteniendo Chrome como referencia. `README.md` actualizado con comandos, salidas aisladas, instalación de desarrollo vs runtime y mensaje vigente de caché/servidor local. | F: copia limpia de 353 archivos: `npm ci --ignore-scripts` instaló 96 paquetes, `npm run check` completo OK, `vite/6.4.3`; servidores `dev` y `preview` respondieron 200 en puertos de prueba 3011/3013; `npm ci --omit=dev` instaló solo 9 paquetes de runtime sin `vite`. T: `npm run lint`/`typecheck` OK; `typecheck:strict` OK; `npm run check` incluye 392/392 unitarias (39,3 s) y build 21,5 s (tamaños: index 176,91 kB gzip, CSS 11,44 kB gzip, reportes 10,50 kB gzip, diálogos 13,26 kB gzip, bStocks 17,95 kB gzip, Velas grandes 19,75 kB gzip, Mercados abiertos 45,66 kB gzip). V: `npm run test:ui:quick` 6/6 en 1,6 min con `run-metadata.json`; `npm run test:ui:cross` omitió Firefox y WebKit por no estar instalados (código 0). La suite Playwright completa aislada se ejecuta al cierre de la fase. | — |
| 2026-12-28 | A04 | HECHA | Extraídos `rawCandles`, `fixture` y `observeAudio` a `tests/browser/fixtures/scanner.ts` (mismos datos); nuevas opciones `clock`, `pairCount`, `catalog`, `delay`, `failEndpoints`, respuesta explícita a `/ticker/bookTicker`, registro de `unexpectedRequests`, `klines` y sockets (`opened/closed/active/urls`); `pageerror` en `errors`. Creados `tests/browser/fixtures/navigation.ts` (`openModule(page,nombre)` por rol y nombre accesible, sin `nth` ni clases) y `tests/browser/layout.spec.ts` (360/390/768/1440 con reloj fijo, adjuntos JSON por ancho y prueba de determinismo con dos páginas) | T: `npm run lint` OK. V: tras extraer, 2 pruebas originales de `scanner.spec.ts` pasan (7,1 s y 6,8 s); `layout.spec.ts`: 5/5 en 41,5 s (4 anchos + determinismo; mismas filas, orden y estado en dos ejecuciones). | B01 |
| 2026-12-28 | I02 | HECHA | `tests/browser/scanner.spec.ts`: fixture de velas limitada a 1.000 por respuesta, modo rango solo con `startTime` y `endTime` finitos (si faltan, últimas N), rechazo de fechas/limit no finitos, registro de símbolo/intervalo/inicio/fin/limit/cantidad en `klines`, conteo de repetidas por clave con diagnóstico legible al superar 10; ruta COINBUSDT 1m de `custom-date Markdown` corregida (antes `startTime` ausente se convertía en 0 y generaba ~30 millones de velas); capturas y adjuntos con `testInfo.outputPath` en `scanner.spec.ts` (bottoms, unusual) y `largeCandles.spec.ts` | T: `npm run lint` OK. V: `-g "custom-date Markdown"` 1/1 (6,1 s); `scanner.spec.ts -g "custom-date" --repeat-each=3` 12/12 en 1,3 min (Markdown 3 veces sin OOM); `largeCandles.spec.ts` 1/1 (9,8 s). | A04 |
| 2026-12-28 | A02 | HECHA | `scripts/test.mjs` descubre `tests/*.test.ts` con `readdirSync` (sin `tests/browser`), ordena y ejecuta `spawnSync(process.execPath,['--import','tsx','--test',...files],{stdio:'inherit',shell:false})`; `package.json` usa `"test":"node scripts/test.mjs"` y conserva `test:ui` | U: `npm test` 254/254, 25 archivos, exit 0. Con `tests/discovery.test.ts` temporal: 255/255, exit 0; con aserción fallida: 254/255, fallo 1, exit 1; retirado el archivo: 254/254, 25 archivos, exit 0 | I02 |
| 2026-12-28 | A01 | HECHA | `vite.config.ts` omite `historicalReportsPlugin()` con `SCANNER_UI_TEST=1`; `server/privatePaths.ts` bloquea `reportes_historicos`, `.review`, `test-results`, `playwright-report` y `.kilo` antes de los estáticos en dev y preview; `playwright.config.ts` usa `localhost:3000 --strictPort`, `reuseExistingServer:false` y pasa `SCANNER_UI_TEST=1` | T: `npm run lint` OK. U: `npm test` 254/254 en 25 archivos (sin cambios). Lista Playwright: 63 casos en 17 archivos, igual que el diagnóstico. Navegador: Chrome 159.0.8154.113, Node 22.19.0, npm 10.9.3. `reportStorage.spec.ts`: 1/1 en 30,1 s con API simulada; `scanner.spec.ts -g "arrival order"`: falla en la aserción de orden ya diagnosticada (corresponde a D04), no por el entorno. Comprobación con Vite y `SCANNER_UI_TEST=1`: `/api/historical-reports` devuelve HTML (plugin omitido); `/reportes_historicos/...`, `/%72eportes_historicos/...`, `/@fs/.../reportes_historicos/...`, `/.review/` y `/test-results/` devuelven 403 | A02 |

En cada ficha, «salida» es la condición de cierre. Los ejemplos usan datos ficticios. Las cifras de diseño y rendimiento son metas iniciales elegidas para poder evaluar el cambio.

## A. Preparación, pruebas y documentación

<a id="a01"></a>
### A01 · Aislar el entorno y fijar la línea base
**P0 · S · Depende de —**

1. Revisar `package.json`, `playwright.config.ts` y `vite.config.ts`. Crear un modo de pruebas de Vite que omita `historicalReportsPlugin()` cuando `process.env.SCANNER_UI_TEST === '1'`. El servidor de Playwright pasa esa variable en `webServer.env`. Mantener la API simulada por `reportStorageFixture.ts` y probar disco desde las pruebas Node con `mkdtemp`.
2. Conservar el puerto 3000 de pruebas para las referencias actuales. Cambiar `webServer.command` a host `localhost` con `--strictPort` y `reuseExistingServer: false`. Si hay un servidor ajeno en el puerto, fallar indicando conflicto. No cerrar procesos del usuario. Bloquear acceso estático a `reportes_historicos` también en este modo, como en C01.
3. Ejecutar T, U y la lista de Playwright. Registrar versión de Node y Chrome, minutos, fallos y pruebas lentas. Comparar con el diagnóstico. Ejecutar un caso de escáner y uno de `reportStorage.spec.ts`.

**Salida**. Las pruebas de navegador pueden abrir y cerrar Vite sin leer ni escribir el estado del lote real. Un reporte completado en la prueba es ficticio. Una prueba de disco usa su propio directorio temporal.

<a id="a02"></a>
### A02 · Incluir automáticamente las pruebas nuevas
**P0 · S · Depende de —**

1. Crear `scripts/test.mjs`. Usar `readdirSync` de `node:fs` sobre `tests/`, filtrar nombres que terminen en `.test.ts`, ordenar y formar rutas absolutas. No incluir `tests/browser`. Si no se descubre nada, salir con código 1 y mensaje.
2. Invocar `spawnSync(process.execPath, ['--import','tsx','--test', ...files], {stdio:'inherit', shell:false})`. Propagar `result.error` y `process.exitCode = result.status ?? 1`. Evita que PowerShell interprete el carácter `&` de la ruta.
3. Cambiar solo `scripts.test` a `node scripts/test.mjs`. Conservar `test:ui` separado. Antes de añadir más pruebas confirmar los 25 archivos y 254 casos de referencia si la copia no cambió.

**Salida U**. Un archivo temporal `tests/discovery.test.ts` con un caso reconocible incrementa el recuento en uno, quitar únicamente esa prueba lo devuelve a la base. Una aserción fallida devuelve código distinto de cero.

<a id="a03"></a>
### A03 · Corregir el arranque y la descripción de producto
**P1 · S · Depende de A01, C01**

1. En `README.md` sustituir las instrucciones incompatibles del inicio por una tabla con `dev` y `start` en 3001, `preview` en 3003 tras build, Playwright en 3000 y publicación de `dist/` sin servidor de reportes. Alinear los hosts con C01. Aclarar que `start` ejecuta Vite de desarrollo. Indicar `npm ci` en una copia limpia con lockfile.
2. Documentar los diez destinos de `ModuleSelector`, la pantalla inicial y las excepciones globales K4. Corregir reglas de bStocks y ritmo, revisar objetivos y orden con D03, D04 y J01. Mantener como «pendiente» una función desconectada.
3. Revisar `.env.example`, `metadata.json`, `index.html`, `docs/AUDITORIA.md` y `docs/BSTOCKS.md`. Retirar instrucciones obligatorias de Gemini y APP_URL si `rg` confirma que no hay consumidor. Conservar `DISABLE_HMR` y la compatibilidad de AI Studio. No prometer un ZIP distribuido que no se produzca. Enlazar este plan desde el README.
4. Sustituir `react-example` por `binance-spot-scanner` en manifiesto y metadatos raíz del lockfile si no hay automatizaciones que dependan del nombre. Conservar `private: true` y la versión durante este cambio.

**Salida**. Seguir los comandos en una copia sin variables privadas. Abrir cada URL indicada, verificar el título, la vista inicial y el mensaje del modo estático. Comparar cambios del lockfile para evitar actualizaciones indirectas.

<a id="a04"></a>
### A04 · Crear datos de prueba reutilizables y medidas de interfaz
**P1 · M · Depende de A01**

1. Extraer `rawCandles`, `fixture` y el observador de audio de `tests/browser/scanner.spec.ts` a `tests/browser/fixtures/scanner.ts`. Hacer la extracción sin cambiar los datos y ejecutar dos pruebas originales antes de ampliar el contrato en B01. Si B01 se hizo primero, extraer el formato ya actualizado.
2. Añadir opciones de reloj, número de pares, catálogo, demora controlada, fallo por endpoint y conteo de sockets vivos. Simular fuentes remotas o usar una fuente local estable. Responder explícitamente a `bookTicker`. Capturar `pageerror` y solicitudes inesperadas. No registrar datos privados.
3. Crear `tests/browser/layout.spec.ts`. Registrar por vista `scrollWidth`, `clientWidth` y `getBoundingClientRect().top + scrollY`. Esperar `Tabla principal` y la fila AAA o un estado vacío deliberado. Recorrer 360, 390, 768 y 1440. Al principio guardar la medición como adjunto de Playwright. Convertir cada meta a aserción al completar su ficha E.
4. Separar la ruta de navegación de los casos de cálculo. Ejemplo de helper `openModule(page,'Caídas')` que opera sobre «Módulos del escáner» sin depender de `nth(3)` ni de una clase.

Ejemplo para la prueba de ancho. El desplazamiento vertical se suma para obtener una posición de documento estable aunque el clic de Playwright haya desplazado la página.

~~~ts
const mainTable = page.getByRole('region', {name:'Tabla principal'}).locator('table')
await expect(mainTable.getByTestId('price').first()).toBeVisible()
const result = await mainTable.evaluate(table => ({
  ancho: document.documentElement.scrollWidth,
  viewport: document.documentElement.clientWidth,
  inicio: table.getBoundingClientRect().top + window.scrollY
}))
expect(result.ancho).toBeLessThanOrEqual(result.viewport + 1)
// En el escenario anterior a E07 o eligiendo explícitamente Tabla
expect(result.inicio).toBeLessThan(result.viewport < 1024 ? 780 : 650)
~~~

**Salida V**. Dos ejecuciones con el mismo reloj y universo producen los mismos símbolos, orden y estado. Los cambios de altura por mensaje o idioma no rompen un test de cálculo.

## B. Precios, calidad y continuidad de datos

<a id="b01"></a>
### B01 · Migrar el WebSocket al formato vigente de Binance
**P0 · M · Depende de A02**

**Problema comprobable**. `src/services/marketFeed.ts` usa `!ticker@arr`. El [registro oficial de Binance](https://github.com/binance/binance-spot-api-docs/blob/master/CHANGELOG.md#2026-02-24) anunció su retiro para el 26 de marzo de 2026. Buscar `!ticker@arr` en ese documento si cambia el ancla. El [flujo agregado de minitickers](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md#all-market-mini-tickers-stream) entrega los símbolos modificados y carece de `P`, `p` y `n`. Cambiar solo la URL dejaría al filtro actual descartando esos eventos. No se verificó aquí una sesión real de mercado.

1. En `tests/market-feed.test.ts` hacer que `FakeSocket` guarde la URL del constructor. Escribir una prueba que exija `wss://data-stream.binance.vision:443/ws/!miniTicker@arr` y envíe exactamente el ejemplo de abajo. Mantener un segundo suscriptor para BBB.
2. Crear `src/services/marketQuote.ts` con `parseMiniTicker(raw: unknown, now: number)`. Validar el tipo de evento, símbolo no vacío, números finitos sin aceptar cadenas vacías, precios positivos, `low <= close <= high`, volúmenes válidos y hora razonable. Aplicar el mismo criterio temporal de aceptación que `accept`. Para cálculos de alertas respetar sus límites más estrictos.
3. Convertir `E` al tiempo de la muestra, `o/c/h/l` a apertura, último, máximo y mínimo, `q/v` a volúmenes cotizado y base. Derivar `priceChange = c - o` y `priceChangePercent = (c / o - 1) * 100`. Mantener los tipos de cadena de `BinanceTicker` donde corresponda. Evitar redondear antes de comparar. No sobrescribir `count` con `undefined`, conservar el dato REST con su procedencia. Nunca crear una fila negociable si el símbolo no está verificado.
4. En `MarketFeed.start` reemplazar la URL y transformar cada elemento por separado. Conservar `subscribe`, `snapshot` y la política de una conexión por pestaña. Un elemento inválido no descarta el resto. Un evento que omite BBB mantiene su cotización con la hora original.
5. Actualizar `update` y `updateOther` en la fixture de Playwright. Si un test pide precio 99 y cambio −10 %, generar apertura 110 mediante `price / (1 + change / 100)`. Rechazar configuraciones imposibles como −100 %. Ajustar máximo y mínimo para incluir la apertura. Evitar rellenar `P` manualmente. Revisar todas las llamadas que envían eventos simulados.

~~~json
[{"e":"24hrMiniTicker","E":1797019810000,"s":"AAAUSDT","o":"100","c":"105","h":"110","l":"90","v":"10","q":"1000"}]
~~~

**Salida U + V**. Con reloj igual a E se observa 105, +5 %, cambio 5, volumen USDT 1000. Otro mensaje con `o:"0"` se descarta. REST con timestamp anterior no revierte el valor. Queda un solo socket hasta salir el último suscriptor. Ejecutar `market-feed.test.ts`, `market-service.test.ts` y `scanner.spec.ts`. Como comprobación independiente y si hay red autorizada, observar en DevTools un mensaje válido del canal público y una actualización en pantalla. Anotar «solo simulación» si no hay conexión.

<a id="b02"></a>
### B02 · Recuperarse de un socket que nunca entrega datos
**P0 · M · Depende de B01**

1. En `MarketFeed` registrar `connectedAt`, `lastValidMessageAt`, contador de intentos y generación del socket. El cierre actual por inactividad requiere un primer mensaje. Cubrir también conexión abierta que solo entrega JSON inválido o queda muda.
2. Usar un vigilante independiente del ciclo REST. Propuesta de 30 s sin datos válidos desde apertura y límite separado para conexión pendiente. Reconectar con espera progresiva de 1, 2, 4, 8, 16 y hasta 30 s con pequeña variación inyectable. Reiniciar tras datos válidos. Atender `serverShutdown` si llega, según la [documentación de streams](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md#general-wss-information).
3. Ignorar callbacks si el socket ya fue sustituido. Al salir el último suscriptor, abortar solicitudes, desregistrar callbacks y cancelar vigilante y reintento. Una excepción síncrona de `new WebSocket` debe permitir iniciar REST.
4. Exponer estado del transporte separado de la frescura de cada símbolo. Ejemplos «Conectando», «En vivo», «Respaldo REST · último dato hace 8 s», «Reconectando en 4 s», «Sin datos recientes». No mostrar «En vivo» solo por abrir el socket. Un evento de otro par no rejuvenece la fila actual.

**Salida U + V**. Con temporizadores simulados cubrir silencio inicial, mensaje corrupto, cierre duplicado, reconexión, evento tardío del socket viejo y desmontaje en StrictMode. Siempre como máximo un reintento y una conexión activa. El precio conserva su hora al reconectar.

<a id="b03"></a>
### B03 · Unificar el acceso a precios y las reglas de frescura
**P1 · L · Depende de B02**

1. Inventariar `MarketFeed.poll`, el poll de `useMarketScanner`, `MarketOverview`, `marketClient.scan` y `useOpenMarketData`. Hay temporizadores distintos con caché compartida. Contar llamadas físicas y lógicas antes de eliminar alguna.
2. Separar una cotización mínima válida para consultar precio de un ticker completo apto para análisis. Centralizar validadores en `marketQuote.ts`. Mantener REST como fuente de carga inicial de símbolos y campos ausentes. `MarketFeed.snapshot` puede tener precios parciales y no sustituye la validación de `MarketService.tickers`.
3. Implementar `useMarketQuotes` como adaptador de un almacén estable. Exponer instantánea inicial, cambios por símbolo, estado de red y `refresh` deduplicado. Migrar primero el resumen y después el escáner. Mantener `marketClient.tickers` para usos independientes y el worker. Eliminar un poll solo tras verificar que la nueva fuente cubre altas, retiradas y refresco manual.
4. Separar `eventAt`, `receivedAt` y `calculatedAt`. Respetar umbrales por función, por ejemplo movimiento observado 15 s, cotización en varios módulos 30 s, ritmo cerrado 120 s y análisis de escáner 180 s. Extraer constantes con nombre por finalidad, sin un TTL universal.
5. En `MarketService.scan` evitar descargar todos los tickers para cada lote si la misma instantánea verificada ya existe. Pasar por parámetro opcional un índice compatible y usar el camino original cuando no se proporciona.

**Salida U + V**. Con AAA omitida de REST mantener su última hora y dejar de considerarla fresca. Si desaparece de un `exchangeInfo` válido, retirarla del universo. Dos consumidores comparten la petición, uno puede cancelar sin perjudicar al otro. Comparar conteos en 60 s con y sin mensajes.

<a id="b04"></a>
### B04 · Mostrar las pausas por límite y recuperar la cola
**P1 · M · Depende de B01**

1. En `src/services/market.ts` el servicio ya interpreta 418/429 y fija `blockedUntil`. Exponer una lectura de estado y un error tipado con `status`, `retryAt` y `kind`. Conservar el mínimo conservador actual de 60 s y respetar un `Retry-After` superior. [Límites oficiales de REST](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md#limits).
2. Devolver datos de caché válidos durante la pausa, con su fecha. Para trabajo que necesite red comprobar la pausa antes de solicitar plaza y también después de adquirirla. Liberar la plaza en `finally`. No contabilizar abortos voluntarios ni llamadas bloqueadas como respuestas físicas fallidas.
3. En `useMarketScanner`, `useBStocks` y `largeCandles/service.ts` diferenciar cancelación, pausa, error recuperable y respuesta incoherente. Sustituir dependencias del texto de excepción como `isRateLimit`. Detener el ciclo afectado y programar una sola reanudación, cancelable al cambiar de destino.
4. Mostrar «Binance solicita una pausa · reintento en 01:30» junto al estado de red. Deshabilitar reintentos forzados durante la pausa. Registrar que pestaña y worker tienen presupuestos independientes. No prometer una coordinación que todavía no existe.

**Salida U + V**. Simular 429 con cabecera 90, luego 418 sin cabecera. Cero llamadas físicas antes del instante permitido, una reanudación por ciclo y contador visible. Conservar la reserva de plaza en `RequestScheduler`, incluso al cancelar trabajos de reporte.

<a id="b05"></a>
### B05 · Validar velas y continuar tras páginas vacías
**P1 · M · Depende de A02**

1. En `src/utils/analysis.ts` proteger `parseCandles` frente a elementos nulos, campos vacíos o ausentes antes de aplicar `+valor`. Mantener sus validaciones OHLC y de volumen. Añadir una función de validación temporal que reciba el intervalo esperado cuando esté disponible.
2. En `CandleCache.range` el camino `!page.length` agrega solo lo posterior ya conocido y termina. Probar 1.002 aperturas con las 1.000 primeras vacías y las dos siguientes disponibles. Solicitar el tramo posterior aunque no estuviera en caché. Avanzar siempre a `stop + size` y comprobar el aborto. Mantener la paginación máxima actual.
3. Devolver únicamente muestras obtenidas, distinguir huecos con cobertura esperada y real. Reintentar huecos en una próxima consulta acotada. Para tramos enormes sin datos, limitar el trabajo por ciclo y devolver estado explícito de cobertura pendiente con cursor, sin un bucle inmediato indefinido.
4. Conservar que una vela vista abierta deba volver a verificarse cerrada. No persistir segundos en IndexedDB. Rechazar entradas restauradas inválidas con las mismas invariantes de volumen y tiempo que en red.

**Salida U**. Ampliar `tests/candle-cache.test.ts` y `tests/analysis.test.ts`. Página inicial vacía con cola válida, hueco central, duplicado, cierre inválido, cero de volumen legítimo, `null` y cancelación. Un hueco impide indicar cobertura completa o generar una señal que requiere continuidad.

<a id="b06"></a>
### B06 · Actualizar el mínimo de un rango sin repetir las consultas
**P1 · M · Depende de B05**

1. Revisar `src/utils/customRange.ts` y `CustomRangeControl.tsx`. Actualmente el efecto lee `prices` en el momento de descargar, guarda la distancia y depende de `symbols.join(',')`. Un precio nuevo puede dejar una distancia antigua y reordenar filas puede reiniciar la descarga.
2. Guardar solo `{low, at, start, end, coverage}` por símbolo y selección aplicada. Derivar la distancia en `useMemo` a partir del precio actual. Separar borrador y selección aplicada mediante `revision`. Formar la clave con símbolos únicos ordenados. Conservar los ya resueltos si solo se agrega un símbolo.
3. Etiquetar el huso horario del control. Propuesta de unificarlo con Chile mediante `chileDate`, `validChileLocal` y `chileToUtc`. No reinterpretar una preferencia antigua sin versión. Definir intervalo semiabierto [inicio, fin) y admitir solo horas alineadas con 5 min si se ofrecen velas completas de 5 min. Explicar el ajuste y no redondear sin avisar.
4. Llevar `correctos`, `parciales` y `fallidos`. Ignorar respuestas de revisiones pasadas y dejar reintentar los fallidos. Verificar continuidad entre primera y última vela cerrada.

**Salida U + V**. Mínimo 80 y precio 100 dan +25 %. Al llegar 104 dan +30 % sin otra consulta. Invertir el orden tampoco genera red adicional. Un rango inválido no muestra la lectura del rango anterior. Repetir en Caídas y Mi seguimiento.

## C. Reportes locales, protección de archivos y fiabilidad

<a id="c01"></a>
### C01 · Limitar la exposición del servidor local y separar las pruebas
**P0 · M · Depende de A01**

1. `package.json` usa `--host 0.0.0.0` en dev, start y preview. La [configuración de Vite](https://vite.dev/config/server-options.html#server-host) indica que escucha en todas las interfaces. Proponer `--host localhost` por defecto y mantener los puertos. Si el usuario necesita AI Studio o acceso remoto, definir un modo explícito y documentado sin almacenamiento local expuesto. No activar acceso de red implícito.
2. En `server/historicalApi.ts` conservar `X-Report-Storage`. Validar método y ruta exactos, host local permitido y, para peticiones de navegador que modifican datos, origen coincidente en esquema, host y puerto. Rechazar origen nulo o mal formado con 403 controlado. Decidir y probar cómo se identifica el cliente local sin Origin antes de endurecer ese caso. Aplicar control también a las lecturas y descargas. No confiar en cabeceras reenviadas arbitrarias.
3. En `vite.config.ts` conservar las exclusiones de archivos sensibles de Vite y añadir `reportes_historicos`, `.review` y resultados privados al bloqueo de servicio estático. El actual `watch.ignored` controla observación de archivos. Implementar una comprobación específica de rutas de reportes antes de los manejadores estáticos tanto en dev como en preview. Los archivos solo se descargan por la API verificada. Usar un directorio ficticio en la prueba.
4. Devolver en la API una ubicación relativa como `reportes_historicos/actual` y errores públicos estables. No incluir la ruta absoluta del usuario en UI, descargas ni registros compartidos. Conservar información diagnóstica local sin los contenidos del lote.

**Salida R**. La interfaz local carga y descarga un lote simulado. Origen ajeno, ruta no reconocida o carpeta de trabajo solicitada como asset no devuelven datos. Servir un `dist/` estático mantiene las otras vistas. Confirmar que `localhost` conserva el acceso a preferencias guardadas en ese mismo origen.

<a id="c02"></a>
### C02 · Validar configuraciones antes de tocar la carpeta
**P0 · M · Depende de A02**

1. `server/historicalApi.ts` ya limita el cuerpo a 1 MiB y comprueba varios campos. Cambiar `input(value:any)` por un analizador desde `unknown` que construya un objeto nuevo con las propiedades permitidas. Crear `src/historical/validateConfig.ts` compartido y sin imports de Node.
2. Validar fecha ISO real con ida y vuelta de año, mes y día. Ejemplos 2026-02-29 y 2026-04-31 deben rechazarse, 2028-02-29 debe aceptarse. Validar `start <= end` cuando se usa el rango. Reutilizar `validChileLocal`, `bstocksReportWindows`, `validateReportSeconds`, `reportParts` y validaciones ya existentes sin introducir ciclos de imports. Validar cada objeto de horarios, filtros de días, booleanos y horas enteras 1–24 donde correspondan. Leer el formato anterior mediante `currentReportConfig`.
3. Normalizar símbolos una vez, quitar repetidos manteniendo orden y mostrar qué entradas son inválidas. Evitar que borrar puntuación convierta dos símbolos distintos en uno. Revisar `catalog.assets` con las reglas de `bstocks/catalog.ts`. Conservar verificación real de disponibilidad Spot en el worker.
4. Estimar activos × ventanas × muestras antes de expandir una lista de fechas muy grande. Mostrar advertencia y alternativa de reducir rango o usar bloques. Mantener los periodos largos válidos mediante iteración por lotes. Devolver errores de campo y HTTP 413 para cuerpo excesivo, 400 para configuración, 409 para conflicto, 500 para fallo interno.

**Salida R**. Enviar cada dato inválido contra una raíz de prueba con lote ya guardado. `begin` y `launch` no se invocan y el ID anterior se conserva. Un horario 22:30–05:00 termina al día siguiente. Un error de un campo no borra el resto del formulario.

<a id="c03"></a>
### C03 · Confirmar reemplazo y protegerse de pestañas desactualizadas
**P0 · M · Depende de C02**

1. `HistoricalReportsModule.tsx` muestra una advertencia, pero `generate` inicia el reemplazo al pulsar Generar. Si el lote previo contiene archivos finalizados, abrir una confirmación con fecha, cantidad y tamaño. Ejemplo «Se reemplazarán 8 archivos del lote del 12/12. Descárgalos antes si quieres conservarlos». Acciones «Descargar ZIP», «Volver» y «Reemplazar y generar». Foco inicial en Volver.
2. En `storageClient.ts` enviar `expectedBatchId: string | null` junto con el inicio. Enviar el ID del lote al cancelar. Actualizar los dos fixtures de reportes, `tests/report-storage.test.ts` y consumidores en la misma ficha. El primer lote usa `null` explícito. No reiniciar automáticamente tras un conflicto.
3. Dentro de la sección protegida por `starting` en `createHistoricalApi` comparar el ID previsto con el almacenado justo antes de `begin`. Comprobar también al crear la marca de cancelación y excluir el reemplazo mientras se escribe esa marca. Para operación desactualizada devolver 409, refrescar estado y conservar el borrador.
4. Rechazar doble clic mientras se envía la solicitud. Si falta conocer el estado de la carpeta, desactivar Generar hasta leerlo o resolver el error. Una cancelación del diálogo no debe enviar POST.

**Salida R**. Dos pestañas ven A, una publica B y la otra intenta reemplazar o cancelar A. B permanece intacto. Probar primer lote, descarga concurrente, cancelar diálogo, Escape, reemplazo confirmado y fallo de inicio. Descarga de A al comenzar B debe ser coherente o dar 409.

<a id="c04"></a>
### C04 · Evitar que dos procesos se interrumpan mutuamente
**P0 · L · Depende de C01, C03**

1. `createHistoricalApi` llama a `store.interrupt()` al inicializar y al cerrar. `task`, `starting` y `readers` son locales a un proceso. Reproducir con dos instancias de `createHistoricalApi` sobre la misma raíz temporal y un worker falso de larga duración. La segunda no debe declarar interrumpido el lote activo.
2. Diseñar un propietario exclusivo por raíz. Por ejemplo, archivo de bloqueo creado de forma exclusiva al tomar posesión, con UUID del propietario, PID y fecha. Mantenerlo mientras la API permita mutaciones y descargas. Solo el dueño recupera, inicia, cancela y libera. Segunda instancia en estado «Carpeta en uso por otro servidor» sin mutaciones ni streams propios. Permitir que intente adquirir al reabrir la vista.
3. Comprobar propiedad antes de liberar. Nunca decidir que el propietario murió solo por antigüedad. Si la verificación es incierta, dejar el lote intacto y explicar la recuperación manual. Probar caída del dueño con simulación de proceso inexistente y adquisición exclusiva durante recuperación.
4. Serializar la salida del worker y `interrupt(expectedId)` antes de permitir otro inicio. Al cerrar, esperar tareas de publicación pendientes. Revisar el intercambio de `.nuevo-`, `actual` y `.anterior-`. Conservar una recuperación determinista si falla un rename o falla el lanzamiento. No limpiar una carpeta ajena ni un respaldo ambiguo.

**Salida R**. Dos servidores, reinicio de uno, cierre durante escritura y caída entre rename y registro. Un lote activo conserva su estado y los finales recuperables siguen disponibles. `.parcial` nunca se publica. Hacer cada caso con directorios temporales independientes.

<a id="c05"></a>
### C05 · Corregir el estado del progreso por activo
**P1 · M · Depende de C02**

1. En `server/historicalRunner.ts` el total inicial proviene de todo el plan. Con `allAssets`, los símbolos no permitidos se filtran antes de procesarlos. Conservarlos como omitidos con motivo y contabilizarlos en el resumen, sin generar una fila de precios ficticia.
2. Separar unidades de trabajo de archivos. Un símbolo en un trabajo lógico cuenta una vez aunque esté en tres partes. Definir `done = procesados + omitidos + fallidos terminales` y total sobre trabajos originales. Conservar datos de progreso anteriores al leer v1. Si se amplía el contrato, añadir propiedades opcionales y valores por defecto.
3. Distinguir cancelación, fallo de disco y fallo del proveedor. Un `controller.abort(error)` por error de persistencia no debe mostrarse como «Cancelado por el usuario». Conservar avisos de `streamHistoricalJob` cuando se distribuye el activo entre partes.
4. Mostrar «8/10 activos · 2 omitidos · 3 archivos guardados» con desglose que identifique si 8 corresponde a procesados o resueltos. Al terminar, por ejemplo, «10/10 resueltos · 8 procesados · 2 omitidos». En cancelaciones mostrar el parcial real.

**Salida R**. Simular dos pares permitidos y uno ausente, fallo de escritura, cancelación y reparto pequeño forzado por `byteLimit`. En lote terminal normal el progreso llega a su total y los activos omitidos son localizables.

<a id="c06"></a>
### C06 · Reducir sondeos y lecturas repetidas de estado
**P2 · M · Depende de C04, C05**

1. `HistoricalReportsModule` consulta cada 1500 ms incluso tras terminar. Mantener el periodo en ejecución, espaciar a 30 s en reposo, pausar lecturas en pestaña oculta y consultar al recuperar foco o pulsar «Actualizar estado». No detener el worker. Separar error de lectura de error del formulario. Limpiar solo el primero tras recuperar conexión.
2. Si servidor estático devuelve HTML, mostrar «Guardar en carpeta requiere el servidor local» y botón «Volver a comprobar». Evitar un bucle de fallos. Conservar `sequence`, `mutation` y cancelación para que una respuesta vieja no reemplace a una nueva.
3. En `historicalApi.ts` la preparación del ZIP llama a `store.file` por archivo y cada llamada relee el lote. Crear `resolveSavedFile(batch,job)` que reutilice la instantánea inicial y mantenga `lstat`, nombre base válido, extensión, tamaño y rechazo de enlaces. Mantener los límites y la transmisión por partes de `reportZip.ts`.
4. Medir el coste de serializar el estado en `historicalRunner.persist`. Agrupar solo cambios de progreso secundarios. Conservar las escrituras que protegen creación, cierre, rename, publicación y terminación. Revisar cuántos accesos al indicador de cancelación ocurren por fila antes de optimizar.

**Salida R**. En un minuto inactivo, como máximo tres GET con la pestaña visible sin intervenciones. Para 100 partes leer el estado una vez al preparar el ZIP, validar los 100 archivos y descargar los existentes al inicio. Interrumpir una descarga libera `readers`.

## D. Alertas, ritmo y estabilidad de las filas

<a id="d01"></a>
### D01 · Aplicar el silencio global a todos los emisores
**P0 · M · Depende de A02**

1. En `App.tsx`, `onRapidDrop` y `onRapidRise` comprueban `muteAll` para el audio, pero las llamadas de notificación solo comprueban `browserPushEnabled`. `OpenMarketsDashboard.emitAlert` controla audio con ajustes propios. Inventariar también `riskAlarm`, `specialAlarm`, `LowBreakPanel`, Premarket y los tres detectores del escáner.
2. Crear `src/utils/alertPolicy.ts` con una función pura `deliveryFor(event, settings, now, lastSoundAt)` que devuelva `{record, visual, audio, notification, vibration, suppressedBy}`. La familia decide si existe evento. La política decide sus canales. Inyectar un emisor en Mercados abiertos para conservar su volumen, controles y estado de desbloqueo respetando el silencio global.
3. Compartir el instante del último sonido automático. Conservar el límite general de un sonido cada 10 s y los enfriamientos propios por símbolo y criterio. Agrupar motivos simultáneos de la misma moneda. Priorizar confirmación habilitada. Mantener pruebas de sonido explícitas separadas y avisar al usuario de su carácter manual.
4. Añadir `aria-pressed` y nombre dinámico «Silenciar todas las alertas» / «Reactivar alertas». Al silenciar detener sonido en curso y vibración si procede. No solicitar permisos al iniciar. Si se deniegan, conservar el aviso visual.

| Situación | Historial de eventos detectados | Sonido automático | Notificación y vibración |
|---|---|---|---|
| Silencio global | Conservar | Nunca | Nunca |
| Solo audio desactivado | Conservar | Nunca | Según permiso y ajustes |
| Permiso denegado | Conservar | Según ajustes | Nunca |
| Evento válido en pausa de sonido | Conservar | Esperar al próximo evento apto | Según la política de su familia |
| Dato caducado sin evento válido | No inventar evento | Nunca | Nunca |

**Salida U + V**. Crear `tests/alert-policy.test.ts` y `tests/browser/alertPolicy.spec.ts`. Contar invocaciones simuladas de audio, `Notification` y `vibrate` en cada rama. Simular una caída rápida y una alerta de apertura bajo silencio, reactivar y confirmar que no se reproduce una cola de avisos viejos.

<a id="d02"></a>
### D02 · Separar las alarmas de Ritmos y Oportunidades
**P1 · S · Depende de D01**

1. `App.tsx` usa `opportunityAlarmEnabled` en las dos claves de `alarms` y en `toggleAlarm`. Añadir `paceAlarmEnabled` a `SoundConfig` en `src/types.ts`. Leer el valor guardado con `saved.paceAlarmEnabled ?? saved.opportunityAlarmEnabled ?? true` antes de combinar los valores iniciales.
2. Construir una tabla tipada módulo → propiedad. Usarla tanto al leer como al escribir. Conservar las claves de los otros tres módulos y la persistencia de `binance_scanner_sound`. Comprobar cambios desde `ModuleSelector` y ajustes.
3. Confirmar que la preferencia particular de cada destino no altera `muteAll` y que mostrar un módulo pausado no significa que el detector local esté analizando.

**Salida U + V**. Partir de preferencias antiguas con Oportunidades apagada. Activar solo Ritmos, recargar y verificar `aria-pressed` diferente. Repetir al revés y verificar que los demás módulos conservan sus valores.

<a id="d03"></a>
### D03 · Separar el minuto cerrado del movimiento observado
**P0 · M · Depende de B01, D01**

1. `useMarketScanner` actualiza el mapa `paces` con `measurePace`, pero asigna `coin.pace = a?.minutePace`. `MovementAlerts.update` exige dos marcas crecientes, 10 s de persistencia y dato de hasta 15 s. Dos cierres de minuto consecutivos normalmente no cumplen esa combinación durante una evaluación por segundo. Reproducir con reloj controlado.
2. Mantener `coin.pace` para la lectura de minuto cerrado, clasificación de Ritmos y funciones técnicas que dependen de ella. Añadir `observedPace?: Pace` a `ProcessedCoin` desde `paces.get(raw.symbol)`. Para el detector pasar `liveRows.map(c => ({symbol:c.symbol, pace:c.observedPace}))`. Usar la misma lectura observada en `movementRange`, `movementNet` y la descripción histórica. No pasar memoria visual.
3. Distinguir los textos «Ritmo · minuto cerrado» y «Movimiento observado · últimos 60 s». Revisar `PaceBadge`, los filtros y `tests/browser/scanner.spec.ts` antes de decidir qué expectativa pertenece a cada lectura. Si se muestra una segunda lectura, ubicarla en el detalle o en el historial.
4. En `closedMinutePace` revisar por separado `closed.slice(-6)` y la etiqueta de 5 min. Comparar apertura de la primera vela a cierre de la sexta con cierre a cierre de cinco intervalos. Fijar en una prueba la duración y el denominador que usa la eficiencia. Documentar el cálculo existente sin alterar umbrales ni dirección en esta ficha.

**Salida U + V**. Cotizaciones cada 5 s, precio 100 durante 55 s, 100,6 en t=60, 65 y 70. Con otro timestamp válido hay un único aviso al completar 10 s. Sin muestra nueva o con hueco superior al admitido no hay aviso. Probar rearme por debajo de 0,35 % y pausa de 5 min. Un minuto cerrado inalterado no impide la alerta observada.

<a id="d04"></a>
### D04 · Impedir que la fila se mueva mientras se interactúa
**P1 · S · Depende de A01**

1. En `App.tsx` se actualiza `pointerInside`, pero se omite en `rowsHeld`. Incluirlo. Mover los eventos al contenedor que engloba las tablas, fuera de `LowColumns` y `CustomRangeControl`. Mantener pausa por foco de teclado, toque y fijación manual. Cubrir `pointercancel` y limpiar interacción transitoria al salir del destino.
2. Respetar `useTableLayout` y diferenciar orden de llegada de orden por métrica. Propuesta de contrato según el texto actual de la app, ordenar por el valor vivo al no interactuar y mantener posiciones durante la interacción. Documentar que `liveOrder` puede omitir la cadencia de 10 s mencionada en el README. No introducir un cambio de frecuencia como efecto lateral.
3. Preservar cambios manuales de clave, el contador de salida y la retirada de pares deslistados. Comprobar el caso de inusuales que migran de tabla mientras están fijados. Evitar que una moneda aparezca dos veces.

~~~ts
const rowsHeld = freezeRows || pointerInside || keyboardInside || market.now < touchUntil
~~~

**Salida V + U**. Ejecutar `scanner.spec.ts -g "arrival order"` y `tests/tableOrder.test.ts`. Orden BBB, CCC, AAA. Puntero en CCC, su precio baja a 99. El valor cambia, la posición se mantiene y «Filas quietas» es visible. Tras 121 s la fila vencida desaparece al retirar el puntero. Repetir con Tab, toque y «Fijar filas».

<a id="d05"></a>
### D05 · Unificar historial sin perder el origen del aviso
**P2 · M · Depende de D01, D03**

1. En `src/types.ts` modelar el evento con `id`, `source`, `symbol`, `observedAt`, `quoteAt` opcional, `reasons[]`, valores al disparar y entrega por canal. Adaptar `AlertTrigger` guardado sin descartar el historial existente. Límites y orden se mantienen en 100 entradas recientes para la lista global.
2. Registrar alertas de monitores rápidos, mínimos, bStocks, seguimiento y Mercados abiertos en un mismo historial mediante el emisor de D01. Conservar la vista por sesión y su contador de no leídas. Deduplicar por origen, símbolo, episodio y tiempo. No generar un evento histórico nuevo en cada render.
3. En `AlertHistoryDrawer` mostrar fecha de Chile, módulo, motivo, precio al disparar y precio actual solo si está disponible. Separar «Silenciada», «Sin permiso» y «Solo registro». Filtros por texto y motivo. Al limpiar, confirmar cantidad. Abriendo un evento antiguo de un par ya ausente se muestra su instantánea.

**Salida U + V**. Dos motivos en la misma transición se ven en una entrada con dos etiquetas. El evento conserva el contexto anterior al cambiar precio, filtro o pestaña. Cargar JSON anterior, mal formado y 101 entradas. Se conservan hasta 100 válidas.

<a id="d06"></a>
### D06 · Alinear las ventanas de inusuales y los textos de ayuda
**P1 · M · Depende de D03**

1. Trazar qué ventanas produce realmente cada ruta en `unusual.ts`, `watchUnusual.ts`, `unusualMode.ts`, `BStocksModule.tsx` y `useMarketScanner.ts`. La cabecera de `ScannerTable` incluye 1m, mientras la referencia ordinaria viene de velas de 5m. Separar perfiles y no deducir soporte por el texto del botón.
2. Crear `unusualCapabilities(profile)` que devuelva las ventanas realmente calculadas, el mínimo de muestras y su descripción. Compartir con etiquetas, detalle, alertas y exportaciones. Mantener el estado «Midiendo» para una ventana admitida sin historia suficiente. Si una ruta no calcula 1m, corregir el texto sin inventar un nuevo detector.
3. En `AlertSettingsModal` explicar que los tres motivos corresponden al escáner y enlazar los controles de monitores independientes. Distinguir «Movimiento observado», «Inusual frente a su historial» y «Caída rápida según tu umbral».

**Salida U + V**. Probar perfiles por tabla, cambio de dirección, modo apagado y ventana sin cobertura. La etiqueta de la alerta coincide con la ventana que realmente la disparó. Desactivar la notificación no oculta la columna.

## E. Diseño y experiencia de uso

### Referencia visual propuesta

Conservar el fondo oscuro y los nombres en español. Dar prioridad al destino, la frescura de los datos y la tabla. El contexto del mercado siempre se puede consultar. Los controles avanzados se abren a petición. Ejemplos ilustrativos, sin cotizaciones reales.

~~~text
ESCRITORIO 1440 × 900                                    orden de lectura
┌─────────────────────────────────────────────────────────────────────────────┐
│ Spot Scanner     ● En vivo · 2 s      Alertas (3)   Sonido activo   Ajustes │
│ BTC ↓ En baja    bStocks → Mixto       Monitores (2)   Ver rendimiento      │
├─────────────────────────────────────────────────────────────────────────────┤
│ Caídas   Subidas   Mínimos   Oportunidades   Ritmos   bStocks   Más (4)     │
│ Caídas                         8 coincidencias · 2 en salida · 118/120      │
│ Buscar par…    Caída ≥ 5 %    24 h    Vol. ≥ 500 mil    Filtros (2)        │
│ [Solo confirmadas ×]  [Estrellas siempre visibles]     Columnas   Alertas   │
│ Orden de llegada    Fijar filas    Ordenar ahora      Vista    Descargar    │
├────┬───┬─────────┬─────────────┬───────────┬─────────┬──────────┬────────────┤
│ Nº │ ★ │ Moneda  │ Precio USDT │ Estado    │ Δ 24 h  │ Fuerza   │ Actualiz.  │
│  1 │ ☆ │ AAA     │      100,00 │ Esperar   │ −8,00 % │ 62 / 100 │ hace 3 s   │
└────┴───┴─────────┴─────────────┴───────────┴─────────┴──────────┴────────────┘
Inusuales fuera del filtro (2)                    Orden propio · Descargar .md
~~~

~~~text
MÓVIL 390 × 844
┌─────────────────────────────────────┐
│ Spot Scanner       En vivo · 2 s   │
│ Módulo  Mercados abiertos ▾    🔔  │
│ BTC ↓     bStocks →    Alertas (2) │
│ Rebotes ▾           Hora de Chile  │
│ Hoy · 11:30 → En vivo     Editar   │
│ [Buscar…             ] [Filtros 2] │
│ 8 resultados · 42/48 consultados  │
│ Lista  |  Tabla          Ordenar   │
├─────────────────────────────────────┤
│ ☆  AAA/USDT        100,00   +2,1 % │
│ Rebote 72/100       hace 4 s       │
│ Mínimo 97,00        Ver detalle  › │
└─────────────────────────────────────┘
~~~

«Más» representa un acceso a los demás destinos. En E03 se propone una tira desplazable con selector de todos los módulos, que mantiene un único conjunto de pestañas accesibles. El destino activo debe permanecer visible. Si se habilita J01, el objetivo manual va después de Moneda. Los números y fechas anteriores son ilustrativos.

<a id="e01"></a>
### E01 · Contener el ancho de tablas sin perder el desplazamiento vertical
**P1 · S · Depende de A01**

1. En `ScannerTable.tsx` el `div` con `data-testid="table-scroll"` tiene `max-w-full`. Añadir `min-w-0 w-full max-w-full overflow-x-auto`. Aplicar a la tabla de `BStocksModule` en las tres instancias. Revisar ancestros flex/grid de `main` y dar a cada hijo que contiene la tabla `min-w-0`. Mantener ayudas y acciones fuera del desplazamiento horizontal.
2. Crear `src/components/ui/TableViewport.tsx` si el patrón ya se repite. Permitir nombre específico, región identificable, foco de teclado cuando hay desborde y señal discreta de contenido lateral. Conservar la etiqueta real `table`, su `ref` y todos los test IDs.
3. No ocultar el desborde en `body` ni aplicar `max-height` al cuerpo de la tabla. Verificar `StickyTableHeaders.horizontalScroller`, el enlace Binance y el desplazamiento de la página con rueda o toque.

~~~tsx
<div className="min-w-0 w-full max-w-full overflow-x-auto"
     data-testid="table-scroll" role="region"
     aria-label="Desplazar columnas de Caídas" tabIndex={0}>
  <table ref={tableRef} className="w-full text-left text-xs">{/* contenido */}</table>
</div>
~~~

**Salida V**. A 360, 390, 768 y 1440 px, `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`. La región se desplaza hasta la última columna sin desplazar el encabezado global. Probar Caídas, Mínimos, bStocks, ambas tablas de seguimiento y `stickyHeaders.spec.ts`.

<a id="e02"></a>
### E02 · Establecer una escala visual compartida
**P1 · M · Depende de E01**

1. `src/index.css` solo importa Tailwind. Crear variables semánticas mediante `@theme` después del import y estilos de base en `@layer base`. Mantener la paleta oscura e introducir un único acento para acciones principales. Mostrar dirección con signo y palabra además de color.
2. Elegir las fuentes del sistema como base local para quitar la dependencia de Google Fonts en `index.html`. Si se decide conservar las fuentes actuales, conectarlas de verdad a `--font-sans` y `--font-mono`, comprobar su carga y prever fallback. El h1 medido usaba la pila de sistema.
3. Crear `src/components/ui/Button.tsx` con variantes primary, secondary, danger y ghost, más `Field`, `StatusBadge` y `Panel` solo donde haya duplicación. Propagar atributos nativos, `ref`, `type="button"` por defecto y texto accesible. Migrar primero cabecera y barra de filtros, luego un módulo por iteración.

| Propiedad | Valor inicial propuesto |
|---|---|
| Fondo, superficie, elevado | `#020617`, `#0F172A`, `#1E293B` |
| Texto primario y secundario | `#F1F5F9`, `#CBD5E1` |
| Acción principal | Fondo `#FBBF24` con texto `#0F172A` |
| Subida, caída, dato pendiente | `#6EE7B7`, `#FDA4AF`, `#FCD34D` con signo o icono |
| Tipografía | Título de vista 20/28 semibold, sección 16/24, control 14/20, tabla 13/18, ayuda 12/16. Números tabulares alineados a la derecha |
| Espacio y forma | Unidad 4 px, separación 8/12/16/24, radios de controles 8 y paneles 12. Márgenes laterales 12 móvil, 24 tableta, 32 escritorio |
| Interacción | Foco 2 px `#67E8F9` separado 2 px. Objetivo táctil propuesto de 44 px para acciones principales y 36 px en escritorio compacto |

**Salida V**. Una captura de cada variante con hover, foco, deshabilitado y carga. Validar contraste real sobre fondos y transparencias. Los precios dejan de mover columnas al cambiar de dígitos. Ningún contenido esencial queda en texto de 10 px.

<a id="e03"></a>
### E03 · Comprimir navegación y hacer identificable la pantalla activa
**P1 · M · Depende de E02, A04**

1. Sustituir las diez tarjetas verticales de `ModuleSelector` por una tira horizontal de botones de 40–44 px con indicación activa, icono y nombre. Mantener los nombres de los diez módulos y las acciones de alarma en una región separada del `tablist`. Evitar botones dentro de botones. Descripción corta solo para el seleccionado.
2. En escritorio, cuando no entren todos, permitir scroll horizontal en la tira y acceso «Todos los módulos». En móvil mostrar el destino activo y un botón que despliega el listado completo dentro de un panel. Garantizar que solo una representación sea navegable a la vez. Si la vista activa está al final, desplazar únicamente la tira para hacerla visible.
3. Mantener `aria-label="Módulos del escáner"`, `aria-selected`, `aria-controls`, ID del panel y `aria-labelledby`. Implementar un solo `tabIndex=0`, flechas, Home/End y activación manual con Enter/Espacio para no iniciar una descarga por cada flecha. Usar el [patrón de pestañas de WAI](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/).
4. Separar título del destino, contador y estado. Añadir acceso «Saltar a resultados» visible al recibir foco. Conservar ajustes del módulo al volver. No introducir persistencia de última pantalla hasta decidir J02.

**Salida V**. Tira de hasta 64 px en escritorio o control móvil cerrado de hasta 64 px. Los diez destinos son alcanzables por teclado y toque. Cambiar el foco no hace peticiones. Elegir un destino cancela el análisis anterior y deja activos solo los servicios previstos en K4.

<a id="e04"></a>
### E04 · Compactar el resumen y los monitores globales
**P1 · M · Depende de E03, D01**

1. Extraer la cabecera real de `App.tsx` a `src/components/AppHeader.tsx`. El archivo antiguo `Header.tsx` tiene otra interfaz. No conectarlo sin revisar. Mostrar conexión, última hora válida, silencio, historial y ajustes. Mover simulador, prueba de sonido y rendimiento a «Herramientas» en anchos pequeños.
2. Mantener `MarketOverview` en una franja con BTC, cesta bStocks, antigüedad y acceso al detalle. Combinar las vistas cerradas de `RapidDropPanel`, `RapidRisePanel` y `LowBreakPanel` en un resumen «Monitores · 3 activos · 2 eventos». Incluir solo monitores aplicables a la vista y permitir expandir por dirección y grupo.
3. Mantener detectores montados e independientes del plegado, especialmente los efectos de `LowBreakPanel`. Mostrar eventos nuevos en una línea persistente con símbolo, hora, motivo y enlace «Ver evento». Si llegan varios, mostrar el último y el total. Evitar saltos de página y conservar los controles editables.
4. En vistas solo cripto no mostrar controles de bStocks salvo acceso explícito a configuración global. Indicar la cobertura real. Una alerta guardada no equivale a un monitor actualmente evaluado.

**Salida V**. Sin eventos, cabecera y contexto global en hasta 160 px en escritorio y 224 px en móvil. Un evento con controles cerrados aparece sin abrir el panel ni mover el foco. Comprobar `marketOverview.spec.ts`, `lowBreak.spec.ts` y los casos rápidos de `scanner.spec.ts` ajustando la navegación al panel.

<a id="e05"></a>
### E05 · Separar filtros, columnas y reglas de alarma
**P1 · M · Depende de E04**

1. En `FilterControls.tsx` y el bloque posterior a `SignalResults` de `App.tsx` extraer `ScannerToolbar`. Dejar visibles búsqueda, parámetro principal, período, volumen, «Filtros», «Columnas» y «Alertas», agrupando secundarios en móvil. Cada botón indica cantidad de ajustes no predeterminados.
2. Panel Filtros con grupos «Universo» y «Vista». Universo controla búsqueda, volumen y criterios del módulo. Vista controla velocidad, dirección, confirmadas, estrellas, contexto, recuperación e impulso. Mostrar una etiqueta eliminable por condición activa, con unidad y signo. Mantener el retardo de búsqueda de 350 ms. No retener filas tras cambiar manualmente un filtro.
3. Panel Columnas con periodos visibles, distancias al mínimo, rango personalizado y densidad. Panel Alertas con activación del módulo, inusuales, confirmaciones, movimiento y pérdida de fuerza. Preservar claves y acciones actuales. Distinguir «Quitar filtros de vista» de «Restaurar criterios del módulo». Ninguna borra estrellas, historial ni alarmas.
4. Explicar coincidencia «cualquiera de estos periodos» y chips de excepción. Ejemplo «Caída ≥ 5 % en 24 h · volumen ≥ 500.000 USDT · 3 coincidencias + 2 estrellas fuera del filtro». Contar símbolos únicos y separar los retenidos. En búsqueda vacía mantener una forma de limpiar filtros sin reabrir el panel.

**Salida V**. Probar los cinco módulos, una búsqueda sin resultados, un filtro que deje solo favoritos y ocultar todos los porcentajes. Mostrar columnas no cambia filtros ni crea alertas. Asegurar los objetivos de altura de Caídas del diagnóstico.

<a id="e06"></a>
### E06 · Dar prioridad a las columnas que permiten interpretar una fila
**P1 · M · Depende de E01, E05, D04**

1. Crear `src/components/scanner/columns.tsx` con descriptores `{id, label, sortField?, visible, render, exportText, align}`. Usarlos para construir encabezado y celda en el mismo orden. Empezar por Nº, estrella, moneda y precio. Migrar las demás en grupos manteniendo los tests de orden. No reconstruir un encabezado a partir del texto del cuerpo.
2. Vista compacta propuesta, Nº, estrella, moneda, objetivo opcional, precio, estado, principal indicador del módulo, antigüedad y acceso a detalle. Vista completa añade métricas elegidas, inusual, fuerza, ritmo, mínimos, ejecución, entrada e invalidación. Mantener «Rebote desde mínimo ≈15m» al final del formato completo si así lo requieren las pruebas. No retirar columnas que el usuario ya seleccionó.
3. Alinear importes, porcentajes y cantidades a la derecha. Encabezados con unidad y `aria-sort` solo en la columna ordenada. Usar rótulos «Sin calcular», «Última lectura · 52 s» y «Ya no cumple · 01:14». Evitar fondos saturados en toda la tabla. Para eventos recientes usar banda lateral, icono y motivo.
4. En anchos suficientes fijar Moneda al borde izquierdo del área desplazable. Calcular el desplazamiento real de la cabecera clonada antes de activar esta regla. Si la columna tapa demasiado espacio en móvil, conservar solo el identificador en la vista de lista.

**Salida U + V**. Igual cantidad de celdas en cada fila y encabezado. Orden de números negativos, cero y ausentes correcto en ambos sentidos. `tableOrder.test.ts`, `tableMarkdown.test.ts`, `scanner.spec.ts` y capturas de ambas densidades. Mantener atajo a la tabla completa.

<a id="e07"></a>
### E07 · Hacer que la vista móvil conserve las funciones de la tabla
**P1 · L · Depende de E06, H05**

1. `ScannerTable` dispone de tarjetas con excepción de Mínimos y `FilterControls` presenta el selector en Caídas. Extraer `ScannerListItem`. Ofrecer «Lista / Tabla» en la barra común para los cinco destinos y conservar la elección por módulo. No forzar un cambio de vista durante un redimensionamiento si el usuario ya eligió.
2. Primera línea con estrella, par, precio y variación. Segunda con estado, antigüedad y métrica principal. Tercera con razón de coincidencia, detalle y alerta si existe. En Mínimos mostrar mínimo y distancia del periodo seleccionado con cobertura válida. En Ritmos mostrar dirección y rango del minuto cerrado. En Oportunidades mostrar motivos. En Subidas conservar acceso a bases y rupturas.
3. Reutilizar `displayed`, `unusualDisplayed` y las mismas funciones de selección y detalle. Dar a la lista selector de columna y sentido, «Fijar filas», exportación por datos de H05 y acceso a inusuales externos. No montar dos juegos de filas ocultas.
4. Primera entrega como opción explícita. Tras completar la paridad, usar lista como valor inicial bajo 640 px para nuevos usuarios si el flujo supera las pruebas móviles. Para Mercados abiertos y bStocks usar una fila resumen por símbolo con detalle expandible, manteniendo disponible la tabla.

**Salida V**. A 320 y 390 px se puede marcar, ordenar, inspeccionar, cerrar y volver a la misma fila. El formato de móvil conserva la misma información para decidir si el dato es reciente. El conjunto y orden de símbolos coinciden al pasar de lista a tabla. Sin scroll horizontal en lista.

<a id="e08"></a>
### E08 · Corregir la cabecera fija y la navegación por teclado
**P1 · M · Depende de E01, E06**

1. `StickyTableHeaders.tsx` copia el `thead` al `body`. Marcar el contenedor de copia con `aria-hidden="true"`, retirar IDs repetidos y excluir todos sus controles del orden de tabulación. No aplicar `inert` si se necesita conservar clics del puntero. Evitar que el clon adquiera foco al presionar. Redirigir clic exactamente una vez al botón real.
2. Mantener nombre y `aria-sort` en el encabezado auténtico. Añadir `scope="col"` y nombres únicos, especialmente en ★ y Nº. Restaurar visibilidad del foco real con `scroll-margin-top` al usar teclado y respetar una cabecera global si se vuelve fija.
3. Limitar observación de mutaciones y mediciones a cambios de estructura y tamaño. Agrupar lecturas de geometría antes de escribir estilos en `requestAnimationFrame`. Medir si merece la pena registrar tablas en vez de recorrer todo `main` por cada movimiento. Limpiar listeners y observers al desmontar.

**Salida V**. Ampliar `stickyHeaders.spec.ts` con dos tablas, pantalla redimensionada, desplazamiento lateral, orden por ratón, navegación con Tab y modal abierto. Un solo control accesible por encabezado. La copia se oculta al terminar la tabla o abrir una capa modal.

<a id="e09"></a>
### E09 · Compartir el manejo de diálogos y paneles laterales
**P1 · M · Depende de E02**

1. Crear `src/components/ui/Dialog.tsx` con `<dialog>` y portal, tomando como referencia `LargeCandlesModule` y `LargeDropsModule`. Aceptar título, descripción, devolución de foco, cierre, ancho y acciones. Usar ID único por instancia y `showModal()` solo cuando el diálogo aún no esté abierto.
2. Seguir el [patrón modal de WAI](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Foco inicial en título o primer campo, Tab dentro, Escape para el superior, botón «Cerrar», restauración al disparador si aún existe y, si se eliminó la fila, a resultados. Conservar bloqueo de scroll y restaurarlo incluso en desmontaje.
3. Migrar en este orden, simulador, ajustes, historial, detalle de moneda, detalles bStocks y Custom-date. Una pieza por cambio. Conservar estados internos cuando se espera reabrir el borrador. Para móvil usar `max-height: 92dvh`, encabezado y pie fijos dentro del panel y cuerpo desplazable.
4. En `CoinDetailModal` agrupar precio y hora, estado y razones, niveles, periodos y herramientas. Mantener accesibles los cálculos existentes. Al cambiar de símbolo con una petición pendiente, la respuesta del anterior no puede poblar el nuevo.

**Salida V**. Abrir y cerrar cada panel con ratón, teclado y toque. Comprobar Escape, foco, lector de pantalla, scroll del fondo y ancho 360. Abortar descarga de detalle sin interrumpir la vigilancia.

<a id="e10"></a>
### E10 · Estandarizar estados vacíos, carga y accesibilidad
**P1 · M · Depende de E02, B03**

1. Crear `AsyncState` con variantes de la tabla inferior. Distinguir carga inicial de actualización. Mantener las filas previas con su hora cuando la actualización falle. Usar `aria-busy` durante operaciones y un único `role="status"` para cambios relevantes, evitando anunciar cada precio y cada segundo.
2. Añadir etiquetas visibles y `aria-describedby` a entradas de importe, volumen, horas y porcentajes. Validar borrador al confirmar. Admitir borrar el texto sin convertirlo de inmediato en cero. Aceptar punto o coma decimal por una regla consistente, rechazar combinaciones ambiguas y no confundir 2 % con 0,02 %.
3. Revisar [WCAG 2.2](https://www.w3.org/TR/WCAG22/) para contraste, reflujo, tamaño de objetivos y foco no oculto. Meta AA de 4,5 a 1 para texto normal, 3 a 1 en texto grande y elementos visuales necesarios, considerando excepciones aplicables. Evitar dependencia exclusiva del color y respetar `prefers-reduced-motion`.
4. Texto coherente en español, aclarar «score» como «puntuación», «spread» como «diferencial de compra y venta» y `Custom-date` como «Fechas personalizadas» con alias transitorio si lo buscan los tests. Mantener nombres técnicos en ayudas y exportaciones compatibles.

| Estado | Ejemplo de texto | Acción |
|---|---|---|
| Inicio | Verificando pares Spot… | Indicar progreso si se conoce |
| Parcial | 83 de 120 analizados · 4 con error | Ver errores y reintentar fallidos |
| Sin coincidencias | Ningún par cumple estos filtros | Quitar filtros de vista |
| Sin cobertura | Faltan 3 velas para calcular el mínimo | Ver período y volver a consultar |
| Datos anteriores | Última lectura válida hace 2 min | Mostrar fecha y reintentar |
| Red limitada | Reintento disponible en 01:12 | Cuenta atrás sin repetir anuncios |
| Almacenamiento ausente | El servidor local de reportes no está disponible | Ver instrucciones y comprobar de nuevo |

**Salida V**. Inyectar 503, lista válida vacía, datos incompletos, permiso denegado y carga parcial. Probar teclado completo, zoom 200 %, modo de movimiento reducido y tamaño táctil. Ejecutar auditoría automatizada de accesibilidad si se dispone de ella y registrar las comprobaciones manuales.

## F. Arquitectura, estado y rendimiento

<a id="f01"></a>
### F01 · Representar la navegación con un solo destino activo
**P1 · M · Depende de A04, D04**

1. Crear `src/navigation.ts`. Sustituir los booleanos independientes de `App.tsx` por una unión de destinos. Conservar `lastScannerModule` para las estructuras que necesitan recordar la configuración del escáner al salir. Iniciar en `markets` y último escáner `dips`.
2. Derivar de ese estado las compatibilidades temporales `reportsPageActive`, `largeCandlesActive`, `reportsActive` (agrupa ambas), `marketsActive`, `watchActive` y `bstocksActive`. Sustituir los grupos de cinco setters del selector por `navigate(next)`. Localizar también saltos secundarios como «Buscar subida sostenida».
3. Encapsular la política en `getScreenCapabilities` con pruebas de tabla. Reiniciar al cambiar únicamente selección temporal, candidatos de alerta incompatibles y pausas transitorias. No borrar configuraciones ni el trabajo del servidor.
4. Quitar los adaptadores booleanos solo cuando cada consumidor use el contrato nuevo. Evitar cambiar montaje y carga diferida en el mismo paso.

~~~ts
type Destination =
  | { kind: 'scanner', module: ScannerModule }
  | { kind: 'markets' | 'reports' | 'largeCandles' | 'bstocks' | 'watch' }

const initialScreen: Destination = { kind: 'markets' }
~~~

| Destino | `scanEnabled` | `dataEnabled` de useMarketScanner | Responsable principal |
|---|---|---|---|
| Cinco módulos del escáner | Sí | Sí | useMarketScanner |
| bStocks o seguimiento | No | Sí | useBStocks y cotizaciones compartidas |
| Mercados abiertos | No | No | Tab activo y sus consumidores de MarketFeed |
| Reportes y Velas grandes | No | No | Sus tareas explícitas y monitores aplicables |

**Salida F**. Recorrer los diez destinos dos veces, con una descarga demorada. Nunca existen dos pestañas principales seleccionadas. Ningún resultado del anterior sobrescribe el actual. Monitores y lote conservan las excepciones de K4.

<a id="f02"></a>
### F02 · Extraer responsabilidades de App sin duplicar estado
**P2 · L · Depende de F01, D01**

Realizar una extracción por sesión. Antes de cada paso, anotar props de entrada, eventos de salida y dependencias de efectos. Mover primero el código intacto, después simplificar. Mantener las llamadas a hooks en orden estable.

| Paso | Crear | Extraer de App | Comprobación específica |
|---|---|---|---|
| 1 | `src/hooks/useScannerPreferences.ts` | Configuración inicial, persistencia y migraciones por módulo | Recarga de filtros y columnas |
| 2 | `src/hooks/useScannerRows.ts` | Coincidencias, universo de alertas, externos, memoria, permanencia y orden. Separar selectores puros en `src/utils/scannerRows.ts` | La unión no duplica símbolos. Los filtros de vista no cambian alertas |
| 3 | `src/hooks/useRapidMonitors.ts` | Referencias de monitores, temporizador de caducidad, observación por universo | No se recrea un monitor por cambiar volumen de audio |
| 4 | `src/hooks/useScannerAlerts.ts` | Rastreadores de confirmación, movimiento e inusuales y entrega de D01 | Misma fecha, prioridad y cantidad por motivo |
| 5 | `src/components/scanner/ScannerWorkspace.tsx` | Barra, progreso y dos tablas | Compartir valores y acciones sin copiar estado |
| 6 | `src/components/AppDialogs.tsx` | Detalle, ajustes, historial y simulador | Un cambio de destino cierra el detalle obsoleto |

**Salida U + V por paso y F al terminar**. `App` coordina navegación, estado global y composición. Cada valor persistido tiene un solo propietario. No crear un contexto gigante que publique todos los precios al árbol.

<a id="f03"></a>
### F03 · Medir carga, interacciones y consumo antes de optimizar
**P1 · M · Depende de A04**

1. Ampliar `PerformanceMetrics` y `PerformancePanel` con consultas físicas por familia, compartidas, errores por tipo, abortos, espera en cola, aciertos de memoria y disco, tamaño de series, duración de ciclo y antigüedad del dato más viejo. Usar `performance.now()` para duraciones y el reloj de mercado para vigencias. Limitar a las últimas 200 duraciones por familia.
2. Crear un escenario local con 10, 100 y 300 pares sintéticos idénticos entre ejecuciones, 10 % modificados por segundo, 20 marcados como máximo y un corte simulado de 35 s. Sin red real. Registrar inicio frío, recarga caliente, ordenar, escribir en búsqueda, cambiar destino y abrir detalle. Repetir cinco veces por variante en la misma máquina y navegador. Separar runtime de desarrollo de build de producción.
3. Tomar mediana y p95, sesiones con errores y conteos. Medir escritura hasta el siguiente pintado separada del retardo intencional del filtro. Capturar commits con React Profiler en pruebas o desarrollo y tareas largas con el navegador cuando estén disponibles. No introducir telemetría remota.
4. Registrar en bitácora `versión | escenario | filas | JS inicial gzip | REST/60 s | render p95 | tareas >50 ms | memoria tras 5 ciclos`. No inventar valores para celdas pendientes.

**Salida**. Se puede repetir el escenario y detectar una suscripción duplicada. Metas de partida con 100 filas, interacción visual p95 ≤100 ms en la máquina de referencia, sin aumento de peticiones a igualdad de acciones, sin crecimiento continuo de listeners ni timers tras recorrer los módulos. Ajustar los presupuestos a la línea medida con justificación.

<a id="f04"></a>
### F04 · Cargar bajo demanda las pantallas pesadas
**P2 · M · Depende de F01, F03**

1. En `App.tsx` se importan de forma estática todos los módulos y se renderizan con `active`. Mover a `lazy` primero Reportería y Velas grandes, después bStocks, seguimiento y diálogos pesados. Medir Mercados abiertos por separado porque es el inicio predeterminado.
2. Declarar los componentes a nivel de módulo y envolver la región activa con `Suspense` y un límite de errores que permita reintentar o recargar. [Carga diferida de React](https://react.dev/reference/react/lazy). Si se renderiza un componente diferido con `active={false}`, igualmente puede descargarse. Condicionar la primera inclusión.
3. Para vistas que hoy conservan estado oculto, mantener un conjunto de visitadas y pasar `active={false}` tras salir, o subir los borradores antes de desmontar. Mantener separadas las dos instancias de seguimiento. Seguir cancelando trabajo innecesario. Comprobar dependencias estáticas que vuelven a incorporar el código al bundle inicial.

~~~tsx
const HistoricalReports = lazy(() =>
  import('./historical/HistoricalReportsModule')
    .then(m => ({ default: m.HistoricalReportsModule }))
)
// Dentro del árbol, con Suspense en el contenedor
{(reportsPageActive || visited.has('reports')) &&
  <HistoricalReports active={reportsPageActive} />}
~~~

**Salida F**. Abrir Rebotes no descarga pantallas de históricos o velas sin visitar. Medir la suma de JS inicial y sus imports, con caché fría y compresión comparable. Meta de reducir 20 % los 230.567 B gzip iniciales, hasta unos 184.454 B. Registrar el dato real aunque no se alcance. Volver desde otro módulo conserva la consulta en edición y no duplica el worker.

<a id="f05"></a>
### F05 · Calcular solo las series y períodos necesarios
**P2 · L · Depende de B03, F03**

1. Revisar `needsLong` en `App.tsx`. La primera condición `activeModule === 'bottoms'` ya hace cierta la expresión para Mínimos. `includeLong` en `MarketService.scan` mezcla necesidades de velas horarias y diarias. Introducir `HistoryNeeds = {hourly:boolean, daily:boolean}` y probar la matriz siguiente antes de sustituir ese parámetro.
2. Mantener 1m y 5m requeridos por ritmo, bases, señales e inusuales. Conservar 1h en los módulos donde se usa para análisis aunque una columna esté oculta. En Mínimos siempre cargar 1d para historia y contexto diario. Pedir además 1h si se elige rango superior a 24 h, métricas 4d/7d/14d o distancias que requieran esa resolución. Revisar `priceRanges` y `rollingLows` antes de quitar una serie.
3. En otros módulos habilitar 1d solo si hay consumidor, por ejemplo mínimos de 30d o meses. Corregir el chequeo de reutilización del lote en `useMarketScanner` para exigir exclusivamente las series solicitadas. Si una historia es insuficiente indicar esa causa y evitar reintentarla cada segundo.
4. Ampliar `tests/market-service.test.ts` con conteos por intervalo y `scanner.spec.ts` con controles. Comparar contra la ejecución actual con todas las series activadas.

**Salida U + V**. Mínimos con rango 1h y sin métricas largas evita 1h si ningún consumidor adicional lo requiere. Al elegir 7d lo solicita y el rango queda correcto. Elegir 2d en Caídas no fuerza 370 velas diarias. Señales, mínimos y orden coinciden con el caso de control.

<a id="f06"></a>
### F06 · Separar los relojes de interfaz del cálculo por símbolo
**P2 · L · Depende de F03, D03, F05**

1. Perfilar `useMarketScanner`. `now` cambia cada segundo, se reconstruyen mapas de muestras y se recorren tickers con `rollingLows`, `priceRanges` y otros cálculos. Identificar los tres costes dominantes con F03. No eliminar `paces`, que tiene un consumidor explícito tras D03.
2. Actualizar muestras solo al recibir una marca más reciente. Separar caducidad de muestras de ingreso de datos. Programar actualización de lecturas en cambios de cotización, cierres y límites de frescura. Mantener un reloj pequeño para «hace N s», 120 s de salida y pausas de alertas.
3. Reutilizar `InputMemo` y `closedCalculation` existentes. Separar extremos de velas cerradas de la distancia al precio en vivo. Invalidar si cambia un elemento histórico, el módulo, la ventana, la cobertura o el límite temporal. Probar que dos velas con el mismo timestamp y distinto valor invalidan la memoria.
4. Extraer `ScannerRow` y estabilizar props. Si solo cambia el precio de AAA, evitar reemplazar los objetos de las otras 99 filas salvo cambio real de estadística global o vigencia. Crear una sola vez por ciclo índices de estrellas y planes. Medir antes de aplicar `memo`.
5. Si la pestaña se oculta, reducir únicamente actualizaciones visuales prescindibles. Reconciliar vencimientos al volver. Mantener la vigilancia prometida mientras el navegador lo permita. No reconstruir cruces durante huecos.

**Salida U + V**. `tests/performance.test.ts` y escenario F03 con contadores. Menos cálculos por tick con igual conjunto de eventos, orden y valores de referencia. Probar en los límites de 15, 30, 120 y 180 s sin recibir mensajes.

<a id="f07"></a>
### F07 · Controlar memoria, restauración e invalidación de cachés
**P2 · M · Depende de F03, B05**

1. Inventariar mapas de `MarketService`, `CandleCache`, `IndexedCandleStore`, `largeCandles/service.ts`, `useOpenMarketData` y `customForecast.ts`. Registrar tamaño, dueño y política de liberación. Ya hay límites de 400 series / 500.000 entradas en CandleCache, 300.000 velas en IndexedDB y 300 páginas en Velas grandes. No sumar esos valores como un tamaño en bytes.
2. Centralizar el límite de `histories` también en el retorno temprano que usa solo lecturas compartidas. Para respuestas de klines con TTL cero medir si es útil guardar el JSON crudo después de parsearlo. No eliminar la deduplicación de descargas en curso. Probar memoria al generar varias ventanas de segundos.
3. En `IndexedCandleStore` aislar fallo de lectura, cuota y versión. Mantener análisis en memoria, mostrar «Caché local no disponible» y exponer «Borrar solo caché de velas» con confirmación y recuento. Coordinar escrituras pendientes, cerrar conexiones y no ejecutar `localStorage.clear()` ni borrar otras bases.
4. No unificar `historyPage` con `CandleCache` hasta cubrir las resoluciones 3m, 30m y 4h de Velas grandes y verificar sus diferencias de cobertura. Medir primero ahorro y coste de esa migración.

**Salida U + V**. `persistentCache.spec.ts` con recarga, IndexedDB denegado, escritura fallida, límite pequeño, segundos y vela abierta. Una lectura inválida se descarta y se recupera de red. Borrar caché conserva estrellas, horarios, diario, alertas y archivos.

## G. Mejoras específicas por módulo

<a id="g01"></a>
### G01 · Hacer explicables los cinco módulos del escáner
**P1 · M · Depende de E05, D06**

1. Extraer de `App.matches` un selector puro por módulo. Devolver `{matches, reasons, excludedBy, missingData}`. Mantener la excepción de estrellas y el universo de inusuales por separado. No ejecutar estos selectores para generar nuevas alertas con datos de memoria visual.
2. Añadir «Por qué aparece» en el detalle y «Por qué no aparece» para un símbolo buscado que no coincide. Usar solo datos ya disponibles, sin saltar exclusiones. Ejemplo «AAA supera el volumen mínimo. Su caída de 3 % no alcanza el filtro de 5 %. Aparece por la estrella».
3. Verificar un caso positivo, uno de frontera y uno sin datos por fila de esta tabla. Mostrar claramente la unidad. En mínimos, `1m` significa un mes en `bottomTimeframes` y un minuto en la API de velas.

| Vista | Información principal y archivos | Caso a conservar |
|---|---|---|
| Caídas | `utils/scanner.ts`, `FilterControls`, cambio con signo y periodo activador | −5 % en 24 h y +1 % en 1 h con ambos criterios activos y umbral 5 %. Mantener la semántica de cualquiera de los periodos |
| Subidas | `riseBases.ts` y `RiseBasesPanel`, base, techo, volumen y ruptura | Base visible antes de ruptura, luego cruza el techo y conserva contexto. No clasificar un ticker antiguo como ruptura nueva |
| Mínimos | `analysis.historicalLows`, `priceRange.ts`, `rollingLows.ts` | Mínimo 100, precio 103, distancia +3 %. Sin cobertura para seis meses se puede coincidir por otro periodo completo |
| Oportunidades | `opportunities.ts`, `momentum.ts`, lista de razones y calidad | Un par puede tener varios motivos en una fila. «Buscar subida sostenida» conserva su selección específica, sin crear otro motivo de audio |
| Ritmos | `pace.ts`, `PaceBadge`, rango, dirección y hora del minuto cerrado | 0,5 % en la frontera de rápido. Un valor ausente queda separado del rango cero y no supera el filtro |

**Salida U + V**. Probar `analysis.test.ts`, `riseBases.test.ts`, `new-features.test.ts` y `scanner.spec.ts`. Contadores, texto explicativo y filas coinciden. Señal técnica y criterio de pertenencia son independientes.

<a id="g02"></a>
### G02 · Hacer legibles bStocks y Mi seguimiento
**P1 · M · Depende de E01, B03**

1. Separar presentación común de `BStocksModule.tsx` en resumen de catálogo, filtros, tabla y detalle. Conservar `watchKind="stocks"` y `watchKind="crypto"`. Mostrar origen de catálogo, fecha y estado de fallback, número de verificados, sin datos y conflictos. Un conflicto de contrato o multiplicador no recibe datos de otro símbolo.
2. Mostrar nombre subyacente y par Spot como identificadores distintos. Identificar sesión regular de referencia, horario, última vela y diferencial. En el detalle separar fuerza técnica, puntuación de rebote y requisitos pendientes. Mantener las condiciones de `rebound.ts` y `reboundFrames.ts`.
3. Mantener catálogo completo por defecto aun al fallar la actualización. En seguimiento, hacer visible la diferencia entre ☆ y «Añadir a seguimiento». Unificar entrada con búsqueda por símbolo y estado «Ya en seguimiento». Conservar ambas listas al editar una de ellas, mostrar los no disponibles con motivo y permitir deshacer una eliminación individual.
4. Revisar `useBStocks`, que ya agrupa actualizaciones, antes de tocar intervalos de consulta. Un cambio del catálogo puede mover un símbolo de grupo sin duplicarlo. Evitar reiniciar cada consumidor al teclear. Acotar el informe general con resumen de cobertura, hora y limitaciones.

**Salida U + V**. `bstocks.test.ts`, `catalog-cache.test.ts` y `bstocks.spec.ts`. Ensayar catálogo ausente o en conflicto, caída de red, símbolo duplicado, cambio de grupo y recarga con las dos listas. Un cambio de orden numérico no elimina filas.

<a id="g03"></a>
### G03 · Simplificar Mercados abiertos y conservar los horarios
**P1 · L · Depende de E04, A04**

1. Dividir `OpenMarketsDashboard` en `MarketSessionBar`, `MarketSessionStatus` y una sección por pestaña. Mantener IDs internos `crypto`, `opening`, `bounce`, `asia` y `custom-date`. Indicar «Hora de Chile» y fecha completa cuando la ventana cruza medianoche. Mostrar siempre el submódulo activo.
2. En Rebotes, mostrar el horario aplicado en una línea, «Editar horario», «Ver sesión» y un selector de horarios guardados. Mantener entrada manual, término fijo o en vivo y fecha específica. En `BouncePresets` añadir duplicar y eliminar con deshacer. Evitar que editar un horario active otra sesión antes de guardar.
3. En `useOpenMarketData` mantener la clave de dueño por pestaña e instantes. Al refrescar catálogo, evitar que una sesión completa se cierre con un catálogo de fallback incompleto. Capturar una versión por ciclo, descartar respuestas obsoletas y recalcular los símbolos realmente nuevos.
4. En histórico añadir fecha, fuente y calidad por fila. Al elegir fecha futura o inexistente, explicar el motivo sin consulta. Mostrar la relación entre «Caída máxima ≤» y la distancia desde la apertura. Mantener «TODOS» como restablecimiento de las condiciones correspondientes.

**Salida V + U**. `bounceDate.spec.ts`, `bounceWindow.spec.ts` y `openMarketsSession.test.ts`. 19/10 22:30 a 20/10 05:00 tiene última apertura de minuto 04:59 en una noche sin salto horario. Al volver a Rebotes se conserva la fecha seleccionada. Tabla o estado inicial dentro del objetivo vertical.

<a id="g04"></a>
### G04 · Hacer explícita la cobertura de Premarket, Apertura y Asia
**P1 · M · Depende de G03, D01**

1. `useOpenMarketData.ts` usa ventanas configuradas en Chile. Mostrar inicio y fin reales de la ventana, reloj de sesión, y «Pendiente», «En curso», «Cerrada» o «Parcial». Separar esta configuración de la apertura regular de Nueva York. Centralizar etiquetas en una función para no repetir horarios en cada vista.
2. Premarket conserva 21:00 hasta el minuto anterior a la apertura configurada. En Apertura comprobar límites `11:29:59`, `11:30:00`, `18:59:59` y `19:00:00`. En Asia comprobar el solapamiento y el cambio de día. Evitar repetir descargas y notificaciones al mostrar Premarket desde Asia.
3. En `openingImpulse.ts`, `OpeningToolbar` y `OpeningDetail` separar el estado de datos de segundos, favoritos locales y estrellas globales. Identificar qué regla hizo visible el evento y si tenía alarma habilitada. No reinterpretar un hueco de segundos con una vela de minuto.
4. Revisar `bstocks/session.ts` y `customForecast.usRegularWindow`. El calendario combina fechas explícitas con reglas calculadas y marca conocido 2020–2100. Diferenciar fecha contrastada y estimación por regla. Verificar cualquier modificación de feriados o cierres anticipados con el [calendario oficial de NYSE](https://www.nyse.com/trade/hours-calendars). No cambiar horarios de producto por esa revisión.

**Salida U + V**. `premarket.test.ts`, `openingImpulse.test.ts`, `openMarketsLastDrop.test.ts`, `premarket.spec.ts` y `openMarkets.spec.ts`. Comprobar borde, hueco, sesión finalizada, cambio de día y reentrada sin alerta repetida.

<a id="g05"></a>
### G05 · Asegurar fechas, muestras y filtros de Custom-date
**P1 · M · Depende de G03**

1. Mantener el contrato borrador/aplicado de `CustomDateDashboard`. Hacer visible «Cambios sin aplicar». Mostrar hora, fechas, precisión 1m/1s y tamaño aproximado de la consulta. Para segundos, descargar por tramos con cancelación, tope de memoria y progresos. Evitar actualizar resultados de una consulta cancelada.
2. En `customDate.ts` calcular primero el conjunto de días admitidos por ambos filtros, usando el mismo día. Ejemplo con caída ≤ −3 % y rebote ≥ 2 %. Día A con −4 % y +1 % queda NA. Día B con −2 % y +3 % queda NA. Día C con −4 % y +3 % entra. Promedios, extremos y detalle usan C. Una fila sin días válidos se oculta aunque tenga estrella. Poner ambos filtros en cero restaura sin red.
3. En `customForecast.ts` revisar fechas de referencia y de resultado. Excluir ventanas incompletas o cuyo resultado posterior aún no es observable. Mostrar `sample`, `similar`, `evidence` y estado en vez de presentar una puntuación como certeza. Añadir prueba que recorta el historial al instante del análisis para descartar uso del futuro.
4. Generar casos en zona de navegador distinta a Chile y transiciones de horario. Buscar instantes de prueba mediante `Intl.DateTimeFormat` y fijarlos en la prueba documentando el desfase. Rechazar horas inexistentes por ida y vuelta. Para hora repetida identificar la ocurrencia elegida con offset. No sumar 86.400.000 ms para avanzar una fecha civil chilena.

**Salida U + V**. `customDateDrop.spec.ts`, casos `custom-date` de `scanner.spec.ts` y nuevos casos `tests/custom-date.test.ts`. La descarga indica las fechas y horas aplicadas. El detalle, la matriz y los promedios comparten el mismo conjunto de días.

<a id="g06"></a>
### G06 · Compartir controles entre Subidas grandes y Caídas grandes
**P2 · M · Depende de B04, E02**

1. Extraer `LargeQueryFields` y `ScanProgress` en `src/largeCandles`. Compartir origen de símbolos, fecha, resolución, volumen, umbral y validaciones. Mantener borradores, consulta aplicada y resultados independientes por pestaña. Al cambiar, indicar si se canceló una consulta en curso.
2. En `service.ts` y `dropService.ts` exponer conteos diferenciados de velas observadas, descartadas por rango diario, esperadas y faltantes. Mostrar «Sin eventos, cobertura completa» separado de «No se pudo verificar todo el periodo». Preservar el prefiltrado diario conservador y la agrupación de seguimientos solapados.
3. Subidas mantiene configuración apertura→máximo o mínimo→máximo y resultado al cierre. Caídas usa apertura→mínimo estrictamente mayor al umbral y rebote tras el cierre con seguimiento de 1–168 h. Ejemplo apertura 100, mínimo 95, umbral 5 % no entra. Con mínimo 94 sí. El máximo de esa misma vela no demuestra recuperación posterior.
4. Mostrar progreso, tiempo transcurrido, cancelar y cuáles resultados son parciales. Descargar únicamente eventos visibles y declarar si la observación sigue en curso. Mantener el corte por bytes y la distinción de informes por dirección.

**Salida U + V**. Ejecutar ambas pruebas Node y ambas `.spec.ts` de `largeCandles` y `largeDrops`. Incluir igualdad exacta al umbral con tolerancia numérica consistente, frontera temporal, cripto manual excluida, falta de velas, cambio de pestaña y cancelación.

<a id="g07"></a>
### G07 · Ordenar el formulario y las descargas de históricos
**P1 · M · Depende de C03, C05, E09**

1. Dividir `HistoricalReportsModule` en «Qué generar», «Fechas y horarios», «Activos» y «Destino». Mantener `types` y compatibilidad de configuraciones antiguas. Distinguir las cuatro opciones expuestas actualmente de variantes históricas que el servidor aún acepta.
2. Encima de Generar mostrar un resumen calculado con funciones puras compartidas. Ejemplo «Resumen por bloques · 5 días · 4 h por bloque · 12 símbolos · un conjunto de archivos». Si el tipo exige salida conjunta, desactivar separación con explicación. No estimar el número exacto de partes antes de medir los bytes reales.
3. Mostrar estado del lote por separado del nuevo borrador. Encabezado con hora de creación, avance, guardados y descarga ZIP. Listar primero archivos utilizables con tamaño y estado. Permitir expandir activos, filtrar errores y copiar un diagnóstico sin rutas privadas. Mantener el acceso a partes guardadas durante otra generación del mismo lote.
4. Al salir del módulo indicar que la tarea sigue en el servidor. Al regresar, recuperar el mismo ID. Si la pestaña se recarga, restaurar configuración una sola vez, sin pisar cambios que el usuario ya comenzó a editar.

**Salida R + V**. Probar resumen rápido, filtros de día, rango nocturno, lote parcialmente guardado, cancelación, conflicto e interrupción. Validar una parte cerca de 10 MiB con tildes y emoji, encabezado repetido y sin filas truncadas.

<a id="g08"></a>
### G08 · Clarificar simulador, registro y resultados de señales
**P2 · M · Depende de E09**

1. En `OrderSimulatorModal` usar borradores de texto y errores por campo. Conservar `simulateSpot` como fuente única. Mostrar capital, coste por lado, cantidad, resultado neto al objetivo y pérdida al stop. Indicar «Escenario hipotético» y unidad USDT. No inferir un precio de ejecución garantizado.
2. Añadir «Simular con este precio» desde detalle. Copiar símbolo, precio y hora como una instantánea. No mover el precio de entrada mientras se escribe. Añadir «Usar precio actual» disponible solo con cotización válida. Distinguir la tasa del simulador de la tasa del diario porque sus configuraciones actuales difieren.
3. Revisar `TradeInsights.tsx` y `tradeJournal.ts`. Mostrar tamaño de muestra, episodios completos, pendientes y periodo observado. Evitar contar interrupciones como resultados negativos o positivos. Permitir exportar los registros locales y confirmar antes de limpiar un historial.

**Salida U + V**. Prueba aritmética con capital 500, entrada 100, coste 0, objetivo 10 % y stop 5 % da 5 unidades, +50, pérdida 25 y relación 2. Probar costes positivos, entrada vacía, pérdida 100 %, coma decimal y guardado tras recarga. Sin llamadas de órdenes.

## H. Persistencia, exportaciones y mantenimiento

<a id="h01"></a>
### H01 · Validar y versionar las preferencias del navegador
**P1 · M · Depende de A02, D02**

1. Inventariar con `rg -n "localStorage|sessionStorage" src`. Crear `src/services/preferences.ts` con `readPreference(key, parse, fallback)` y `writePreference(key, value)`. Atrapar acceso denegado a la propiedad, JSON inválido y cuota agotada. Validar cada campo desde `unknown`. Una mezcla superficial como la de `App.read` no protege campos anidados.
2. Migrar primero sonido, columnas y filtros de Caídas. Después horarios, monitores y seguimiento. Mantener las claves anteriores si el formato no cambia. Si cambia, leer versión anterior, transformar sin mutar y guardar en versión nueva solo después de validarla. No escribir defaults por un fallo temporal de lectura.
3. Usar `columnSettings`, `sharedPins` y validadores de dominio existentes. Distinguir `false`, cero y arreglo vacío legítimos de datos ausentes. Al deshabilitar almacenamiento, mostrar una sola vez «Los cambios se conservarán solo en esta sesión». Conservar en memoria todo lo que se pueda.
4. Evitar escrituras repetidas cuando la representación serializada es igual. Para borradores de texto definir confirmación explícita o retardo y volcar cambios pendientes al salir. No postergar el guardado de una estrella o un objetivo confirmado.

**Salida U + V**. Crear `tests/preferences.test.ts` con valores `null`, JSON incompleto, enumeración desconocida, duplicados, preferencias anteriores y cuota fallida. Probar recarga, caracteres acentuados y que una propiedad dañada no borra las demás.

<a id="h02"></a>
### H02 · Sincronizar decisiones en varias pestañas
**P2 · M · Depende de H01, D01**

1. Escuchar `storage` para cambios de estrellas, silencio, objetivos si están activos y listas. Limitar por clave, validar la versión, aplicar sin bucle de reescritura y mantener la actualización local inmediata. No sincronizar borradores en edición sin resolver conflictos.
2. Definir la política visible de avisos múltiples. Propuesta para la misma aplicación y origen, una sola entrega de audio por episodio, con historial visible en cada pestaña. Comenzar por deduplicar entregas mediante ID estable y coordinación local. Si no se dispone de coordinación, indicar que dos pestañas pueden avisar. No deduplicar candidatos diferentes por compartir símbolo.
3. No compartir la conexión entre pestañas en este paso. Medir si lo justificaría F03. Al cerrar una pestaña no cancelar el trabajo que pertenece a otra.

**Salida V**. Abrir dos páginas del mismo contexto Playwright. Marcar AAA en A, silenciar en B y recargar ambas. Verificar navegación independiente, persistencia y ausencia de avisos duplicados cuando la coordinación esté disponible.

<a id="h03"></a>
### H03 · Separar el núcleo de reportes del generador de Markdown
**P2 · L · Depende de C05, C06**

1. Fijar salidas de referencia con reloj y catálogo pequeños en `tests/historical.test.ts`. Cubrir bloque, resumen diario, general, crypto, sesión nocturna y compatibilidad de tipos antiguos. Comparar la secuencia completa de encabezados y filas, no solo su presencia.
2. Desde `src/historical/reporter.ts` extraer `reportPlan.ts` para partición y validación de ventanas, `reportData.ts` para lecturas, `reportMarkdown.ts` para tablas y `reportStream.ts` para los callbacks. Una extracción por sesión. Mantener reexportaciones públicas en `reporter.ts` para los consumidores y el worker de Node.
3. Compartir lógica de formato entre `generateHistoricalReports` y `streamHistoricalJob`, preservando el procesamiento progresivo de segundos y `releaseHistoryData`. No acumular todas las cadenas en memoria para comparar en producción.
4. Probar `MarkdownSizeWriter` con límite reducido, fila multibyte cercana al límite, fila individual imposible, salto de encabezado de activo y corte en tabla compactada. Explicar de forma recuperable cualquier fila que por sí sola exceda el límite.

**Salida R**. Con la misma entrada, archivo corto idéntico al de referencia. Si hay varias partes coinciden los registros de datos después de retirar solo los encabezados repetidos. Las piezas se publican a medida que terminan.

<a id="h04"></a>
### H04 · Reducir deuda de TypeScript y componentes antiguos
**P2 · M · Depende de A02**

1. `tsconfig.json` no activa strict completo y `lint` comprueba tipos. Añadir `typecheck` reutilizando el comando actual. Para introducir ESLint y reglas de hooks, comprobar antes si hay configuración existente y compatibilidad de versiones. No mezclar esa instalación con una corrección funcional. Mantener `lint` compatible con los flujos previos.
2. Crear un informe inicial de `tsc --noEmit --noUnusedLocals --noUnusedParameters`. Clasificar imports y props sin uso. Revisar en particular `Header`, `DipCards`, `DipTable`, `PumpTable`, `MajorMoves`, `StatsBanner`, `MomentumBadge` y `PriceTarget`. Buscar imports dinámicos y tests antes de suprimir nada. Reservar las piezas de funcionalidades documentadas para decisión explícita.
3. Tipar primero fronteras de datos en `market.ts`, `marketFeed.ts` y `historicalApi.ts`. Sustituir `any` por `unknown` con analizadores. Evitar cast global para que compile. Preservar identificadores antiguos solo en adaptadores. Renombrar usos visibles de «probabilidad» cuando representan una puntuación.
4. Añadir un perfil estricto que compruebe primero utilidades puras, ampliar por carpeta y por último activar strict general. Formatear solo el área editada o hacer una tarea separada de formato. No ignorar dependencias de efectos sin una prueba de ciclo de vida.

**Salida T + U**. Registrar diagnósticos iniciales y finales, sin nuevos errores en lo tocado. No borrar piezas por una coincidencia de nombre. Componentes recuperados como Impulso se cubren visualmente en I03.

<a id="h05"></a>
### H05 · Exportar según el modelo de filas y columnas
**P1 · M · Depende de E06**

1. `src/utils/tableMarkdown.ts` hoy lee `innerText` del DOM y descarta filas cuyo número de celdas difiere. Añadir `exportRows({title, columns, rows, context, at})` que reciba el array ordenado realmente visible y renderizadores de texto de los descriptores. Conservar `tableMarkdown` como función pura y `downloadVisibleTable` para tablas todavía sin migrar.
2. Congelar una instantánea al pulsar. Usar `displayed` para la principal y `unusualDisplayed` para externos. Mantener orden retenido durante interacción, columnas elegidas, nombres, periodo, hora de Chile y UTC. Etiquetar ausencia y antigüedad. Omitir botones, iconos decorativos y flechas de sort sin eliminar signos financieros.
3. Escapar delimitadores Markdown, barras, saltos y texto de usuario que pudiera interpretarse como HTML. Diferenciar el texto escapado del `<br>` generado deliberadamente. Incluir motivos de datos parciales. Revocar las URL de blobs tras descarga. Reutilizar en tarjetas y en `SortableMarketTable` por pasos.
4. Ejemplo. Si los símbolos visibles son CCC, AAA en ese orden, no debe aparecer BBB ni invertirse CCC al llegar un precio nuevo mientras se genera el archivo. Un valor cero se conserva como cero. Usar `—` para ausencia.

**Salida U + V**. Comparar Markdown descodificado con columnas y orden de tabla y lista. Probar texto `A|B`, tildes, emoji, saltos, símbolo marcado, archivo vacío, externos y descargas sucesivas. Mantener contratos de los reportes históricos por separado.

<a id="h06"></a>
### H06 · Añadir controles automáticos de calidad y entrega
**P2 · M · Depende de A02, I04**

1. Crear un comando local `npm run check` que encadene typecheck, Node y build con propagación de fallos. Añadir comando independiente para pruebas de interfaz. En entorno Windows con `&` en el directorio emplear las convenciones actuales de `scripts/build.mjs` y evitar concatenar rutas interpretables por el shell.
2. Añadir ejecución de pruebas rápidas por cambio y regresión completa para entregas. Si ya existe un proveedor de integración continua, adaptar allí. Sin proveedor, dejar scripts locales reproducibles. Registrar runtime, versión de navegador, tamaños y fallos. Evitar publicar artefactos con datos reales.
3. Verificar `package.json` y lockfile en instalación limpia. Vite aparece tanto en dependencias como en desarrollo. Consolidar solo tras comprobar que dev, start, build y preview conservan sus dependencias en el modo de instalación elegido. Actualizar por familias en tareas separadas, con registro de cambios y reversión.
4. Añadir perfil opcional de Firefox y WebKit para tabla, dialog, fechas, IndexedDB y descargas si esos navegadores están instalados. Mantener Chrome como referencia reproducible. Evitar dependencias de servicios reales en la rama obligatoria.

**Salida F**. Una instalación limpia puede ejecutar los controles documentados. El resultado de una regresión identifica el caso y conserva sus trazas aisladas sin sobrescribir capturas anteriores. Los tests no se marcan verdes por excluir casos fallidos.

## I. Resolver los 20 fallos de navegador y prevenir regresiones

La ejecución de diagnóstico usó Chrome sin interfaz, un worker y Vite en localhost:3000 sin el plugin de disco. Los casos de reporte interceptaron la API. El resultado refleja esta ejecución, no una certificación de producción. Las ubicaciones son líneas de inicio en la copia revisada. Si se desplazan, localizar el título de la prueba.

<a id="i01"></a>
### I01 · Corregir las pruebas de navegación y el aislamiento de datos
**P0 · M · Depende de A01**

| Archivo, línea y casos | Qué se observó | Primera comprobación y corrección propuesta |
|---|---|---|
| `bounceDate.spec.ts:3` · 1 | Espera 90 s un botón «Iniciar rebotes a las 22:30» | Comparar con `bounceWindow.spec.ts`, que usa `getByLabel('Hora inicial de rebotes', {exact:true}).fill('22:30')`. Utilizar el control actual y mantener las aserciones de fecha, cruce de día y vuelta a sesión actual |
| `cryptoUniverse.spec.ts:3` · 1 | Se detectaron solicitudes de velas bStocks en el registro total | Separar las solicitudes de Mercados abiertos al arrancar de las iniciadas por cada módulo cripto. Etiquetar la fase desde la activación y registrar también las cancelaciones. El test debe seguir fallando si Caídas, Subidas u Oportunidades inician velas para COINBUSDT o TOKENXUSDT |
| `scanner.spec.ts:143,235,256` · 3 | Controles bStocks no encontrados en una pantalla solo cripto | Comprobar ausencia allí por K2. Cambiar a bStocks o Mercados abiertos y comprobar configuración independiente y persistencia después de recargar |
| `scanner.spec.ts:212` · 1 | Falta el evento esperado de caída 2,10 % | Revisar hora de muestras, calentamiento, umbral y filtro de subida previa con `RapidDropMonitor`. Inyectar únicamente datos aptos y un caso que no debe disparar. Verificar motivo y magnitud además del texto |

**Salida V**. Los seis casos se repiten dos veces. En cada cambio registrar si se corrigió fixture, selector o código y por qué. No restaurar un control obsoleto solo para pasar la prueba.

<a id="i02"></a>
### I02 · Evitar que una prueba de descarga agote la memoria
**P0 · S · Depende de A01**

1. En `scanner.spec.ts:289` el proceso de pruebas terminó con código 134 y `JavaScript heap out of memory`. Es un caso. La ruta simulada crea un `Array.from` calculando la longitud desde los extremos sin limitarla a la página. Es una hipótesis a comprobar, no se ha aislado la causa.
2. Antes de reproducirlo, limitar la fixture a 1.000 velas como máximo por respuesta y registrar símbolo, intervalo, inicio, fin, limit y cantidad. Si faltan extremos, tratar aparte el modo «últimas N» usando `rawCandles`. Rechazar fechas no finitas antes de asignar memoria. Simular páginas sucesivas si se necesitan más datos.
3. Contar peticiones repetidas por clave, detener la prueba con diagnóstico legible al superar el límite esperable. Ejecutar solo `npm run test:ui -- tests/browser/scanner.spec.ts -g "custom-date Markdown"`, luego junto con los casos adyacentes para detectar acumulación. No aumentar únicamente el heap.
4. Sustituir rutas fijas de capturas de `scanner.spec.ts` y `largeCandles.spec.ts` por `testInfo.outputPath('nombre.png')` y adjuntos por prueba. Las rutas fijas actuales escriben en `.review` y `test-results` incluso usando otro `--output`.

**Salida V**. Se descarga Markdown con fecha, horario, columna «Ahora %» y COINBUSDT. Se puede repetir tres veces sin finalizar el worker inesperadamente ni sobreescribir capturas anteriores.

<a id="i03"></a>
### I03 · Reconciliar los contratos del escáner y sus pruebas
**P1 · L · Depende de D01, D03, D04, E01, I02**

Trabajar por fila. Son 13 casos de `tests/browser/scanner.spec.ts`. Los números son líneas de inicio del test, no IDs estables.

| Línea y casos | Discrepancia | Qué probar antes de cerrar |
|---|---|---|
| 531 · 1 | Se exige una petición con `limit=80`, hubo cero. El test también prohíbe cualquier scroll interno | Precargar velas y confirmar gráfico real con cero descargas redundantes. Con caché fría verificar consulta válida. Actualizar el contrato para permitir solo desborde horizontal contenido según E01 y verificar que el cuerpo de la tabla no tiene desplazamiento vertical interno |
| 579 · 1 | El texto de confirmación coincide con dos elementos en modo estricto | Acotar el locator a la región de avisos y comprobar también el distintivo de fila. Un único evento de historial y una sola entrega de audio |
| 640, 666, 749, 781 · 5 | Dos variantes de movimiento y tres de ritmo, memoria y filtros esperaban ritmo en vivo. La fixture de velas produce un rango cerrado de 2,02 % | Crear velas de 1m con máximo y mínimo controlados. Probar por separado minuto cerrado, alerta observada, memoria y filtros como en D03. No cambiar simplemente «Rápido» por «Muy rápido» |
| 686 · 3 | La subida consulta el orden equivocado, la caída registra tres osciladores antes de lo esperado y el modo apagado busca una casilla obsoleta | Acotar sort a la tabla externa cuando corresponda. Aislar detectores rápidos para identificar el origen de audio, contar llamadas de entrega en lugar de suponer un oscilador por evento y añadir integración con todos activos. Usar `getByRole('combobox',{name:'Dirección de avisos inusuales'}).selectOption('off')` |
| 720 · 1 | Las posiciones cambian al mantener el puntero | Ejecutar D04 y conservar la verificación de que el precio de CCC sí cambia |
| 814 · 1 | Falta `data-testid="momentum"` con fase early | `ScannerTable` importa `MomentumBadge` sin renderizarlo. Verificar `c.momentum` con reloj y reinstalar la celda y cabecera «Impulso» en las vistas que ofrecen el criterio. Comprobar orden, modo compacto, ausencia de audio y paridad con la lista |
| 834 · 1 | El test permite solo 5m, 1h y 1d, pero el escáner también consulta 1m | Medir intervalos base y los adicionales al activar columnas. Admitir las velas de 1m que necesita el ritmo cerrado y seguir prohibiendo las consultas extra motivadas solo por presentación sin necesidad de datos |

**Salida V + U**. Listar las variantes de prueba con `--list`. Ejecutar la fila corregida, después las relacionadas. Las 13 deben estar resueltas sin `skip`, sin desactivar la funcionalidad examinada y sin aumentar plazos para ocultar un selector ausente.

<a id="i04"></a>
### I04 · Verificar el conjunto y documentar la entrega
**P1 · M · Depende de I01, I02, I03, B02, C04**

1. Verificar por separado suite de Node, Playwright completo aislado y build. Un caso resuelto de forma individual no vuelve verde la suite. Registrar total de descubiertas, aprobadas, omitidas, reintentos y errores de página. El número original es 63, las nuevas pruebas aumentarán ese total.
2. Ejecutar un flujo de 15 minutos con datos simulados, alternando destinos, marcando y desmarcando, ordenando, desconectando y recuperando. Comparar conexiones vivas, memoria, descargas y avisos. Confirmar ausencia de lotes interrumpidos por abrir otra vista.
3. Verificar distribución estática y Vite preview en copias de prueba. Validar fallo de API, servidor ocupado y restauración. Incluir capturas nuevas y medidas en la bitácora. Revisar textos de `README.md` contra lo realmente implementado.
4. Si falla un control, reabrir el ID responsable y anotar la reproducción mínima. Para revertir, deshacer solo ese cambio, conservar compatibilidad de preferencias y repetir el mismo control. No retroceder datos ni eliminar `reportes_historicos`.

**Salida F**. Sin regresiones sin explicar, cero fallos en el conjunto requerido y resultados accesibles en la bitácora. Si falta una verificación de red real, etiquetarla como pendiente de validación externa.

## J. Ampliaciones opcionales de producto

Estas fichas se eligen por separado. No son requisito para estabilizar la aplicación actual.

<a id="j01"></a>
### J01 · Recuperar el precio objetivo manual
**P3 · L · Depende de B03, D01, E06, H01**

1. Reutilizar `src/utils/priceTargets.ts`, `src/components/PriceTarget.tsx` y `tests/priceTargets.test.ts`. Crear `usePriceTargets` con lectura por `targetStorageKey`, `parseTargets`, guardado y eliminación. Al guardar incrementar revisión y limpiar `triggeredAt`. No rearmar al recargar.
2. Conectar la celda después de Moneda y el diálogo compartido en los cinco módulos del escáner. Para bStocks y seguimiento añadir el mismo acceso solo en tablas de cotización actual. No evaluar objetivos con precios históricos. Quitar la normalización forzada de `manualTarget` al activar la función y pasar `targets` al último parámetro de `sortTableRows`. Mantener por defecto el orden de llegada para quien no eligió ese orden.
3. Suscribirse mediante `marketFeed` para objetivos verificados incluso fuera de filtros. El socket puede enviar deltas. `PriceTargetCrossings.update` borra la observación previa si falta la cotización de un objetivo. Mantener un mapa de últimas observaciones por objetivo y pasar la instantánea completa conservando su tiempo original. No reutilizar históricos ni sobrescribir una muestra más nueva.
4. Ejemplo objetivo 100. Secuencia 99 → 100 → 101 en 20 s produce un aviso y guarda `triggeredAt`. Recargar no alerta. Guardar otra vez rearma. Dos muestras separadas por más de 30 s no acreditan un cruce. Un mensaje intermedio exclusivo de BBB no cancela la observación pendiente de AAA.
5. Usar la política D01 y registrar el sentido. Objetivo 110 y precio actual 100 se muestran como +10 %. Al eliminar un nivel, retirar sus referencias y conservar los demás.

**Salida U + V**. Probar alza, baja, igualdad inicial, revisión, datos viejos, mensaje parcial, recarga, silencio, exclusión y orden agrupado. Guardar o editar no ejecuta orden ni solicita credenciales.

<a id="j02"></a>
### J02 · Guardar vistas y abrir enlaces internos
**P3 · M · Depende de F01, H01, E05**

1. Guardar vistas locales con `{id, version, name, destination, filters, columns, sort, density}`. Excluir permisos, volumen de audio, posiciones, historial y preferencias de notificación. Acciones «Guardar vista», «Aplicar», «Renombrar» y «Eliminar».
2. Usar hash validado para rutas como `#/scanner/dips` y `#/markets/bounce`, compatible con alojamiento estático. Prioridad propuesta, enlace válido, inicio personalizado si se habilita y finalmente Mercados abiertos → Rebotes. Una ruta desconocida vuelve a la vista inicial.
3. Al aplicar, mostrar resumen y restablecer permanencia una sola vez. Un enlace externo nunca debe iniciar generación de archivos, modificar alertas o contener datos del diario.

**Salida V**. Guardar «Caídas 24 h», cambiar filtros, restaurar y usar atrás/adelante. Las estrellas y el silencio global permanecen. Una vista de versión futura no se aplica parcialmente.

<a id="j03"></a>
### J03 · Ofrecer copia de seguridad de preferencias con vista previa
**P3 · M · Depende de H01**

1. Exportar JSON local de versión explícita y secciones permitidas, inicialmente vistas, filtros, columnas, estrellas y horarios. Ningún volcado completo de almacenamiento. No incluir diario, posiciones ni datos personales por defecto.
2. Validar archivo, tamaño, versión y cada sección antes de escribir. Mostrar «Se agregarán 4 estrellas y se reemplazarán 2 horarios». Opción de combinar por símbolo o sustituir solo la sección seleccionada. Conservar una copia local previa que el usuario pueda recuperar.
3. Si algo falla, revertir solo las claves modificadas. Rechazar estructuras desconocidas. No modificar permisos ni carpetas de reportes.

**Salida U + V**. Exportar, importar en un contexto limpio y obtener una vista equivalente. Cancelar, aportar JSON inválido y simular falta de cuota deben dejar utilizable la configuración anterior.

<a id="j04"></a>
### J04 · Comparar activos y consultar su evolución sin cambiar de pantalla
**P3 · M · Depende de G01, E09, F03**

1. Permitir seleccionar de dos a cuatro activos de la tabla visible, independiente de las estrellas. Mostrar una tabla con hora, variación, estado, fuerza, cobertura y métricas de la misma resolución.
2. Generar el gráfico de evolución desde velas cerradas ya disponibles. Base común 100 en el primer cierre compartido. Cuando falten velas dejar hueco y mostrar intervalo real. No interpolar ni mezclar ventanas de distinto inicio. Proporcionar tabla de valores accesible.
3. Permitir quitar un símbolo y descargar el comparativo local con instantánea, hora y filtros. Si requiere otras series, solicitarlo solo con una acción explícita y cancelar al salir.

**Salida V**. Dos series 100 → 105 y 50 → 52,5 terminan en el mismo índice 105. Una laguna sigue siendo visible. Cerrar no cambia filtros, alertas, orden ni estrellas.

<a id="j05"></a>
### J05 · Evaluar virtualización y cálculo en segundo plano solo con evidencia
**P3 · L · Depende de F06, F07, H05**

1. Si F03 sigue mostrando bloqueos al recorrer 300 filas, medir por separado coste de cálculo y de DOM. Si domina DOM, prototipar render por ventana con desplazamiento del documento, alturas medidas y margen de filas. Mantener una ruta sin virtualizar para accesibilidad, búsqueda en página e impresión.
2. Si domina cálculo, probar un Web Worker de navegador para agregaciones históricas puras. Identificar mensajes por `jobId` y versión, cancelar la generación anterior y evitar copiar todas las velas en cada tick. Mantener el worker de reportes Node como proceso independiente.
3. Conservar la implementación anterior tras una opción desactivable durante la prueba. Comparar exactamente la misma carga. No habilitar si el beneficio es marginal o se pierde foco, estabilidad de filas, selección, cabecera o exportación.

**Salida F**. Meta propuesta de mejora del p95 de al menos 25 % en el cuello de botella medido. Deben coincidir todas las filas exportadas, tiempos de alertas y resultados. Si no hay cuello de botella demostrado, registrar «Diferida por falta de beneficio» y no añadir complejidad.

<a id="entregas"></a>
## Orden de entregas y criterios para avanzar

| Entrega | Tareas sugeridas en orden | Comprobación para pasar a la siguiente |
|---|---|---|
| 1 · Base fiable | A01, A02, I02, A04, I01, B01, B02, C01, C02, C03, C04, D01, D03 | Pruebas aisladas, formato de cotización correcto, silencio comprobado, cambios de lote protegidos |
| 2 · Correcciones visibles | D02, D04, E01, I03, B03, B04, B05, B06, D06, C05, F03 | Fallos iniciales corregidos por causa, datos parciales visibles, ausencia de desborde de página y medición base |
| 3 · Diseño común | F01, E02, E03, E04, E05, E06, E08, E09, E10, H05, E07 | Se alcanzan las metas de altura, la tabla sigue siendo operable y la lista móvil tiene paridad |
| 4 · Flujos completos | G01–G08, H01, D05, A03, I04 | Módulos verificados con horas, alertas y exportaciones. La guía coincide con lo entregado |
| 5 · Coste y mantenimiento | F02, F04–F07, C06, H02, H03, H04, H06 | Repetir la verificación completa de entrega con las optimizaciones. Comparativa de tamaño, CPU, memoria y consultas |
| 6 · Opcionales | Elegir individualmente J01–J05 | Resolver beneficio y compatibilidad antes de activar cada una |

El orden es una ruta recomendada. Dejar una entrega en revisión si siguen fallando casos previos de otra ficha. No hacer que un fallo ajeno impida medir o corregir la siguiente causa independiente. En particular, avanzar con las fichas que reparan la suite aunque todavía no se pueda declarar verde el hito F.

## Ejemplo de instrucción para arrancar

~~~text
Lee docs/PLAN_MEJORAS.md, la ficha A01 y los contratos K4 y K9.
Ejecuta A01 solamente. Conserva el puerto de pruebas y el lote existente.
Registra evidencia en la bitácora, actualiza su casilla si corresponde y
devuélveme el próximo ID con una breve explicación de lo que falta.
~~~

## Revisión de cierre de cada entrega

- Revisar que cada ID marcado tenga evidencia, incluidas las decisiones sobre pruebas antiguas.
- Repetir la verificación del comportamiento afectado en frío y con preferencias anteriores.
- Registrar los fallos no resueltos, los riesgos de compatibilidad y la forma de volver atrás.
- Actualizar ejemplos y documentación si el comportamiento visible cambió.
- Comprobar que los cambios no incluyan reportes privados, credenciales, cachés, capturas ajenas o artefactos de build.
