# Binance Spot Scanner

Aplicación React + Vite que se ejecuta en el navegador para observar Binance Spot Global (pares USDT verificados). Reúne cinco módulos de escáner —Caídas, Subidas, Mínimos, Oportunidades y Ritmos— y cinco destinos adicionales: bStocks, Mi seguimiento, Velas grandes, Reportería histórica y Mercados abiertos. El análisis detallado solo se ejecuta en el destino activo, con las excepciones K4 documentadas más abajo.

**bStocks:** catálogo completo siempre visible, recuperación temprana tras caídas, timeframes seleccionables (5m a 14d, desde máximo/mínimo 24h), fuerza técnica, ritmo, impulso, inusuales (5m, 15m, 30m y 1h), spread, entrada/invalidación/objetivo y un único informe `.md` general. [Guía del módulo y del informe para LLM](docs/BSTOCKS.md). Los cinco módulos del escáner conservan sus cálculos y siguen incluyendo estos activos.

El navegador consulta directamente los endpoints públicos REST y WebSocket de Binance; no hay backend de mercado, Express ni claves de Binance o Gemini. Para guardar reportería histórica en disco, Vite ofrece en `dev`, `start` y `preview` un plugin local en `/api/historical-reports`; una publicación estática de `dist/` no incluye ese servidor. Se conserva la opción `DISABLE_HMR` de AI Studio.

Plan de mejoras y bitácora: [docs/PLAN_MEJORAS.md](docs/PLAN_MEJORAS.md).

## Ejecutar

Node.js 22 o posterior se usa solo como herramienta para Vite y las pruebas; no hay un servidor de aplicación Node/Express. No hay variables de entorno obligatorias; `.env.example` solo documenta `DISABLE_HMR` como opción.

| Comando | URL / uso |
|---|---|
| `npm ci` en una copia limpia con `package-lock.json` (en desarrollo, `npm install`) | instala las dependencias fijadas por el lockfile |
| `npm run dev` | `http://localhost:3001` · Vite en desarrollo con HMR y API local de reportes |
| `npm start` | `http://localhost:3001` · ejecuta el mismo Vite de desarrollo; no es un servidor de producción |
| `npm run build` | genera únicamente archivos estáticos en `dist/` |
| `npm run preview` | `http://localhost:3003` después de `npm run build`; sirve `dist/` con Vite preview y API local de reportes |
| `npm run test:ui` | Playwright en `http://localhost:3000` con `--strictPort` y `SCANNER_UI_TEST=1`, sin plugin de disco real; usa Chrome instalado e intercepta las peticiones a Binance |
| `npm run check` | typecheck normal y estricto, suite Node y build, propagando el primer fallo |
| `npm run test:ui:quick` | subconjunto rápido de Playwright (carga diferida, sondeo de reportes y caché persistente) |
| `npm run test:ui:full` | suite Playwright completa con salida aislada por ejecución |
| `npm run test:ui:cross` | perfil opcional Firefox/WebKit; se omite cada navegador no instalado y Chrome sigue siendo la referencia obligatoria |
| Publicar `dist/` | en un alojamiento estático; no incluye servidor de reportes |

Los hosts quedan ligados a `localhost` por defecto (no se expone la red local). Si se necesita acceso remoto o AI Studio, hay que definir un modo explícito; no se activa implícitamente.

Comprobaciones: `npm run check` (typecheck, perfil estricto, suite Node y build), `npm test`, `npm run build`, `npm run test:ui` y `npm run test:ui:full`. `npm run lint` y `npm run typecheck` ejecutan el mismo `tsc --noEmit`; `npm run typecheck:strict` usa el perfil de utilidades y fronteras. Los comandos admiten carpetas de Windows cuyo nombre contenga `&` y no concatenan rutas interpretables por el shell.

Las ejecuciones de `test:ui:quick`, `test:ui:full` y `test:ui:cross` guardan sus artefactos y trazas en `test-results/ui-runs/<marca>-<modo>/` con un `run-metadata.json` (Node, Chrome, duración, código de salida, tamaño de trazas y caso de cada prueba), sin pisar ejecuciones anteriores. La suite Playwright obligatoria usa Chrome instalado y respuestas simuladas; no depende de servicios reales. El perfil Firefox/WebKit es opcional y solo se ejecuta si esos navegadores están instalados. `npm ci` instala el conjunto completo para desarrollo y build; `vite`, `@vitejs/plugin-react` y `@tailwindcss/vite` quedan en `devDependencies`, de modo que `npm ci --omit=dev` solo deja las dependencias de ejecución del bundle estático.

`npm run build` genera solo `dist/`. En una publicación estática todas las vistas funcionan, pero guardar lotes de Reportería histórica en carpeta requiere el servidor local (`npm run dev`, `npm start` o `npm run preview`); la interfaz muestra «El servidor local de reportes no está disponible», «Guardar en carpeta requiere el servidor local. Inicia la aplicación con npm run dev, npm start o npm run preview.» y la acción «Volver a comprobar». No existe un ZIP de entrega generado por este repositorio ni un paquete descargable que se prometa como tal.

## Destinos, pantalla inicial y K4

El selector `ModuleSelector` ofrece diez destinos, todos alcanzables por teclado y toque:

| Destino | Qué hace |
|---|---|
| Caídas | escáner de retrocesos y señales de rebote; filtros y umbrales propios |
| Subidas | bases laterales, rupturas e impulso; filtros propios |
| Mínimos | mínimos de 14 días UTC, 1, 2, 3, 6 y 12 meses; los períodos sin historial completo no cuentan |
| Oportunidades | reúne confirmaciones, movimiento inusual y fuerza técnica, con motivos y umbral configurables |
| Ritmos | movimiento del minuto cerrado y dirección; filtros de velocidad y dirección |
| bStocks | acciones y ETF tokenizados: catálogo completo, rebotes, avisos de inusual/debilidad y exportación |
| Mi seguimiento | listas explícitas de bStocks y criptomonedas con búsqueda, rebotes y avisos propios |
| Velas grandes | análisis histórico de subidas o caídas grandes, con pestañas Subidas grandes y Caídas grandes |
| Reportería histórica | configura y guarda lotes Markdown en `reportes_historicos/` mediante el servidor local |
| Mercados abiertos | pestañas Premarket, Apertura, Rebotes (inicial), Asia y Fechas personalizadas |

La pantalla inicial es **Mercados abiertos** (`destination = { kind: 'markets' }`) y abre la pestaña **Rebotes**. El último módulo de escáner recordado para las estructuras que lo necesitan es **Caídas** (`dips`); la pantalla activa no se persiste (J02 no está implementado).

**Contrato K4.** Solo se ejecuta el análisis detallado del destino activo. Excepciones intencionadas y documentadas:
- el resumen global BTC/ETH/SOL de la cabecera se consulta siempre, sin sonidos ni análisis de módulos inactivos;
- los monitores rápidos (caídas/subidas) y el rompe mínimos de bStocks corresponden a la pantalla o grupo aplicable (cripto o bStocks) y siguen montados aunque su panel esté plegado; cerrar un panel visual no apaga el detector;
- la vigilancia explícita de precios objetivo manuales sería una excepción si se activara J01, pero **no está conectada** en esta versión (ver más abajo);
- las tareas de reportes ya iniciadas en el servidor local continúan aunque se cambie de vista;
- bStocks y Mi seguimiento comparten la conexión de cotizaciones sin iniciar el análisis detallado del escáner; Mercados abiertos, Velas grandes y Reportería histórica no consumen el escáner.

## Llevar el proyecto a AI Studio

No hay un ZIP generado ni un paquete de entrega descargable. Para trasladar el proyecto, usa los archivos versionados de este repositorio y conserva sus rutas; no copies `node_modules/`, `dist/`, `.review/`, `.env` ni resultados de pruebas. La compatibilidad de AI Studio se mantiene con `DISABLE_HMR=true` (opcional) y el build Vite; no se requieren Gemini ni `APP_URL`. La comprobación dentro del iframe concreto de AI Studio debe hacerse allí y el navegador necesita acceso a los dominios públicos de Binance; no se eluden bloqueos de red con proxies.

## Uso

- **Velas grandes:** analiza únicamente criptomonedas Spot USDT; excluye bStocks incluso en la selección manual y oculta monedas sin eventos. Permite configurar timeframe (1m inicialmente), período y umbral de subida. Por defecto cuenta velas cuyo máximo supera la apertura en más de 5%, aunque terminen en rojo. También permite medir mínimo→máximo, que describe el rango sin inferir el orden intrabar. Se usan únicamente velas cerradas completas dentro del rango de fechas de Chile. El ranking muestra la última subida y su fecha; «Ver eventos» abre un popup con el historial más reciente primero.
- **Resultado al cierre:** «consumida» conserva menos del porcentaje configurado del avance hasta el máximo; «mantenida» conserva al menos ese porcentaje (50% inicialmente). Las mantenidas incluyen las que cerraron en el máximo, que aparecen además como subconjunto. No se evalúan velas posteriores. El ranking permite filtrar estos resultados, revisar cada fecha y descargar el historial en Markdown.
- **Búsqueda optimizada:** consulta primero máximos y mínimos diarios y descarta los días cuyo rango no permite superar el umbral; conserva las subidas que se consumieron al cierre. Descarga el timeframe solicitado para los días restantes, con cuatro consultas concurrentes y reutilización de páginas históricas completas durante la sesión. Períodos más cortos y un volumen mínimo mayor reducen el trabajo inicial.
- **Frecuencia:** muestra eventos, días con eventos, intervalo medio entre eventos consecutivos y eventos por día verificado. Cada vela cuenta individualmente, aunque varias pertenezcan al mismo impulso. La cobertura suma velas recibidas y períodos descartados por el rango diario, comparándolos con las velas esperadas; los datos incompletos quedan identificados. El universo usa los pares actualmente listados y, si se configura, su volumen actual de 24h. Estas frecuencias no son probabilidades predictivas.

- **Precio objetivo manual (J01, pendiente):** las utilidades `src/utils/priceTargets.ts` y `src/components/PriceTarget.tsx` existen, pero la función **no está conectada** a la interfaz actual: no hay columna, edición ni alertas de precios objetivo. Se documenta como pendiente y no como función activa. `sortTableRows` conserva el parámetro `targets` vacío por compatibilidad.

- **Caídas/Subidas:** elige umbral y períodos. Basta que coincida uno. Buscar no fuerza a una moneda a pasar los demás filtros.
- **Mínimos:** elige 3/6/12 meses y distancia máxima: en el mínimo, 2 %, 3 %, 5 %, 8 %, 10 %, 15 %, etc., o un valor personalizado. Los períodos sin historial completo no cuentan como coincidencias.
- **Estado:** una lectura principal: Esperar, Confirmada, Precio extendido, Señal invalidada o Sin datos recientes. Debajo aparecen las condiciones pendientes y, cuando falta un cierre, el tiempo hasta la próxima vela de 5 min. El análisis puede llegar después de ese cierre. «Solo confirmadas» filtra la vista sin detener el escaneo ni borrar las estrellas.
- **Señales:** abre «Ver razones». La fuerza de 0 a 100 es una puntuación técnica, no probabilidad de acierto. Mínimos muestra también el contexto diario; opcionalmente exige confirmación de recuperación en ambos plazos.
- **Entrada a vigilar:** junto al precio actual verás niveles en USDT y su distancia porcentual: superar resistencia, recuperar soporte perdido o esperar un retroceso/rebote. «Qué esperar» explica la confirmación requerida. Son referencias técnicas condicionadas; tocar el precio no basta para confirmar entrada. Se recalculan con las velas cerradas; la distancia cambia con el precio en vivo.
- **Permanencia:** cuando una moneda deja de cumplir y tampoco tiene un movimiento inusual, permanece 120 segundos desde ese momento, con precio actualizado, marca «Ya no cumple» y cuenta regresiva. No genera alertas de filtro durante la salida, pero sigue evaluando la señal: «Estado» puede mostrar «Confirmada» en verde si se cumplen las condiciones técnicas. «Ya no cumple» se refiere únicamente al filtro. La confirmación puede perderse si cambia la evidencia; dos minutos no aseguran esperar al próximo cierre de una vela de 5 min. Volver a cumplir cancela la salida. Cambiar filtros, búsqueda o módulo reinicia la permanencia. Los pares retirados del mercado se eliminan inmediatamente.
- **Seguimiento:** ☆ mantiene la moneda visible y priorizada en el análisis del módulo activo, aunque no cumpla ningún filtro, incluidos estado, velocidad, dirección, búsqueda y Solo confirmadas. No caduca. Las estrellas son globales, aparecen en los cinco módulos del escáner y en las tablas que comparten estrellas, y sobreviven a la recarga. Se unen automáticamente las listas antiguas sin perder marcas. Quitar una estrella la quita en todos los módulos. Al quitar la estrella fuera de los filtros, la fila se retira inmediatamente. Los pares retirados de Binance se eliminan.
- **Ritmo · minuto cerrado:** la columna de la tabla usa la última vela de 1 minuto cerrada (`closedMinutePace`) y muestra rango y neto del minuto; se conserva hasta completar el siguiente. Escala descriptiva: rango <0,1% lento; <0,5% moderado; <1,5% rápido; ≥1,5% muy rápido. La dirección de 5 min compara apertura de la primera vela con cierre de la sexta y eficiencia = desplazamiento / recorrido cierre-cierre. No es una señal de compra. **Movimiento observado · últimos 60 s** es una lectura separada (`observedPace`) construida con precios recibidos, que alimenta las alertas de movimiento rápido y el detalle; no sustituye la columna de minuto cerrado.
- **Inusuales:** las ventanas y umbrales dependen del perfil declarado en `unusualCapabilities` (`src/utils/unusual.ts`): Escáner 1m (minuto cerrado), 5m, 15m, 30m y 1h; bStocks 5m, 15m, 30m y 1h con referencia de 24 h; Mi seguimiento usa 1m/5m/15m/30m/1h para bStocks y añade 2h para cripto; el panel global BTC/ETH/SOL usa 5m/15m/30m/1h con umbrales fijos. Las etiquetas, el detalle, las alertas y las exportaciones consumen la misma tabla; una ventana admitida sin historia suficiente queda como «Midiendo». La casilla «Avisar inusuales» controla sonido y notificación sin ocultar la columna. Se exige historial continuo, datos recientes, 10 s sostenidos y otra cotización; un episodio continuo no repite y se agrupa por moneda, con pausa de 5 min. No cambia el estado técnico a «Confirmada».
- **Activos excluidos:** monedas estables y divisas como U, USDC, USD1, RLUSD, FDUSD, EUR y USDT no se analizan como activo base en ningún módulo. Se mantiene USDT como moneda de cotización. La lista explícita está en `src/utils/assets.ts`; no es un filtro por similitud de nombre ni por baja volatilidad.
- **Tabla:** primeras columnas Nº (orden de llegada), ★, moneda y porcentajes de los períodos seleccionados en Mostrar columnas y después precio, fuerza técnica, estado y demás indicadores. No muestra períodos no seleccionados para la vista, aunque estén activos como filtros. Sin paginación ni desplazamiento interno: se usa el desplazamiento del navegador. Vista compacta oculta métricas; Ver métricas las recupera. La columna ★ permite ordenar las marcadas al principio o al final; cualquier otra columna ignora la marca al ordenar. Los valores que nunca se han calculado quedan al final en ambos sentidos; las últimas lecturas válidas siguen participando en la ordenación.
- **Orden estable:** «Orden de llegada» deja las nuevas al final (sin prioridad automática de estrellas), y es el valor inicial si no había una preferencia guardada. Elegir una columna ordena de inmediato. Con orden por métrica y sin interacción, la vista usa el orden vivo de la lista ordenada en cada actualización (puede refrescarse antes de los 10 s del temporizador; `liveOrder` en `useTableLayout`); con «Orden de llegada», las nuevas se añaden al final. Durante la interacción se conservan las posiciones y «Filas quietas» lo indica. Empates conservan la antigüedad de entrada. «Ordenar ahora» aplica los valores actuales. Mientras el puntero está dentro de la tabla, al navegar con teclado, durante un toque o con «Fijar filas», se detienen reordenaciones, inserciones y salidas; los precios, estados y alertas siguen actualizándose. Cambiar manualmente filtros, columna o estrellas aplica la nueva selección inmediatamente.
- **Velocidad, dirección y estado:** se filtran por separado y se combinan. Velocidad distingue lento, moderado, rápido, muy rápido y sin datos; dirección distingue subida, caída e ida y vuelta. Estado incluye todos los estados técnicos. «Ritmo» ordena por rango absoluto; «Neto 60 s» por cambio porcentual con signo. Sin datos queda al final al subir o bajar la ordenación; cero sí es un dato válido.
- **Permanencia de los filtros de vista:** una moneda sin estrella que deja de cumplir por cambios del mercado permanece 120 s con Ya no cumple. Cambiar manualmente cualquier filtro aplica la nueva selección inmediatamente, sin esa espera. Las estrellas siempre permanecen. Si vence el plazo mientras interactúas con la tabla, la salida espera a que termines; un cambio manual de filtro se aplica incluso entonces.
- **Actualización:** revisa la cobertura del escaneo y la antigüedad por fila. Precios y señales se actualizan a ritmos distintos. La primera revisión de un universo amplio puede tardar varios minutos. Volumen/búsqueda reducen ese universo.
- **Confirmaciones:** «Avisar confirmaciones» habilita un sonido propio y un aviso visible, respetando el silencio y la alarma del módulo. Si habilitaste notificaciones del navegador, también puede enviarlas. Solo avisa al observar una transición real que dura 10 s y tiene otra actualización de precio; no al descubrir una moneda que ya estaba confirmada. Incluye coincidencias activas, movimientos inusuales y monedas con estrella fuera del filtro ordinario; una fila que solo permanece por haber salido de ese universo no alerta. Los filtros de vista y fijar posiciones no cambian el universo de alertas. Pausa mínima de 5 min por moneda/criterio y sin repetir la misma vela confirmada. El historial unificado registra también caídas y subidas rápidas, mínimos, bStocks, seguimiento y Mercados abiertos, con módulo, motivos, precio al disparar y entrega por canal (Entregada, Silenciada, Sin permiso o Solo registro); permite filtrar por texto o motivo y pide confirmación con cantidad antes de limpiarlo. Se conserva aunque silencies los avisos. Cambiar de módulo cancela candidatos pendientes.
- **Movimiento rápido:** «Avisar movimiento rápido» usa un rango observado ≥0,5% en ≈60 s, sostenido 10 s con otra actualización. Incluye subidas, caídas y oscilaciones; el aviso muestra la dirección. Un episodio continuo no repite la alarma: necesita bajar de 0,35%, volver a acelerarse y respetar 5 min de pausa. Datos incompletos o vencidos no disparan avisos.
- **Tres motivos:** entrar al filtro, acercarse a mínimos o superar un porcentaje de caída no genera sonido ni notificación. Las alarmas automáticas corresponden a confirmación técnica, movimiento rápido o movimiento inusual, según las casillas activadas. Máximo un sonido cada 10 s entre todas las monedas; eventos adicionales quedan en el historial. Si varios motivos coinciden, se registra un solo evento por moneda y se prioriza el sonido de confirmación cuando está habilitado. Los botones de prueba siguen funcionando manualmente.
- **Alertas:** prueba el sonido para habilitar audio en el navegador y concede permisos solo si quieres notificaciones. El navegador o el iframe pueden limitar audio/notificaciones en segundo plano. No se ejecutan órdenes.

Consulta [la auditoría de cálculos, señales y limitaciones](docs/AUDITORIA.md). No hay una tasa de acierto validada ni garantía de recuperación de una moneda.

- **Último cálculo:** ritmo, neto, fuerza, estado, niveles, porcentajes y mínimos conservan la última lectura válida durante un fallo o recálculo. La marca «Último cálculo · actualizando» identifica esa situación; no significa que una confirmación antigua siga vigente. Las alarmas comprueban los datos originales y recientes, sin usar la memoria visual. Una nueva lectura válida sustituye a la anterior, incluida una señal invalidada o un valor cero.
- **Nº:** correlativo por módulo y sesión, estable al ordenar, cambiar filtros o reaparecer una moneda. Pulsa su encabezado para invertir el orden; Orden de llegada restaura el ascendente. Al recargar empieza una nueva numeración.
- **Oportunidades:** reúne subidas y caídas con entrada confirmada, movimiento inusual o buena fuerza técnica. Permite elegir los motivos y el umbral de fuerza. La fuerza no es una probabilidad de acierto.


## Subida sostenida

«Buscar subida sostenida» abre Oportunidades, selecciona únicamente ese motivo y aplica «En marcha · sin extendidas». No exige una subida previa de 5% o 15% ni que la variación de 24 h sea positiva. Respeta búsqueda y volumen; las estrellas siguen siendo excepción a todos los filtros. «Impulso» permite elegir temprano, en marcha o extendidas; la columna se ordena por un índice de avance neto y eficiencia, de 0 a 100; mantiene visible el porcentaje neto.

Se usan cotizaciones ya recibidas, sin solicitudes adicionales. Se conserva la última cotización por bloque de 10 segundos, como máximo 24 muestras por moneda. Requiere unos 3 minutos de observación inicial, al menos 16 muestras, cotización final de hasta 15 segundos y ningún hueco de más de 20 segundos. No cuenta cada tick como un voto independiente.

Los umbrales iniciales son heurísticos: subida neta de al menos 0,6%, avance neto / recorrido absoluto de al menos 65%, al menos 60% de intervalos positivos, retroceso máximo de hasta el menor de 0,6% o 35% de la subida, último minuto positivo y distancia al máximo de hasta 0,25%. Un salto aislado o una oscilación no basta. «Temprano» corresponde a menos de 1,5% en la ventana; «Sostenida», entre 1,5% y 3%; «Extendida», desde 3% o una variación disponible de 1 h de al menos 10%. Temprano describe la ventana observada, no prueba que el movimiento completo esté comenzando. La calidad del recorrido no es una probabilidad de rentabilidad.

La señal detecta movimiento observado; no predice qué moneda llegará a subir 15%. No cambia la confirmación de entrada ni añade un motivo de alarma: continúan únicamente los avisos de confirmación, movimiento rápido e inusual. Durante un hueco conserva la última lectura marcada como pendiente; una nueva lectura válida, incluso «Sin subida sostenida», la reemplaza. Los retrocesos y máximos son los observados entre muestras: pueden existir oscilaciones no capturadas entre cotizaciones.


## Períodos de filtro y de presentación

«Filtrar por» mantiene los criterios de Caídas/Subidas: una moneda coincide si pasa cualquiera de los períodos activos. «Mostrar columnas» tiene una selección independiente por módulo, persistida en localStorage, que admite incluso ninguna columna porcentual. Añadir u ocultar una columna no cambia coincidencias, estrellas, permanencia ni criterios de alarma. En Mínimos también se eligen por separado los meses para filtrar y para mostrar; Oportunidades mantiene sus filtros de motivos. La vista compacta sigue ocultando métricas.

Se incorporan 5 min, 4 días y 14 días. Los porcentajes comparan el último precio con el último cierre disponible anterior al inicio nominal del período, sin inventar bases. Resolución: 5 min para intradía y 1 h para días. Por ejemplo, el intervalo nominal de 5 min puede cubrir entre 5 y 10 min según el momento de consulta; no representa necesariamente la vela actual. Un par sin historia completa no recibe un porcentaje inventado. 4d y 14d reutilizan las 340 velas horarias que ya se consultan en Caídas/Subidas/Oportunidades. Mínimos solicita esas velas solo si se muestran 4d, 7d o 14d; se mantiene la caché compartida.

## Rebote y mínimo reciente

La columna «Rebote desde mínimo ≈15m» muestra `(precio / mínimo − 1) × 100`, precio del mínimo y antigüedad. Reutiliza las velas de 5 min y conserva mínimos observados por la conexión existente. Incluye la vela que cruza el inicio de la ventana: cobertura aproximada de 15–20 min, indicada en la ayuda. La antigüedad de un mínimo obtenido de una vela es un intervalo porque no se conoce el segundo de la operación. Para un mínimo observado en directo se usa la hora de recepción del precio. No se usa el mínimo de 24 h como sustituto. 100 → 90 → 94,5 da −5,5% neto y +5% de rebote. No genera una alarma ni confirma una compra por sí solo. Los datos ausentes conservan la última lectura visual con la marca de actualización pendiente.

## Contexto de caídas inusuales

Ahora se evalúan 5m, 15m, 30m y 1h. El piso de 5m es 2%, además del umbral habitual de esa moneda; los otros conservan 3%, 5% y 8%. Se mantienen datos recientes, historial continuo de referencia de 24 h, 10 s sostenidos, otra cotización, agrupación de ventanas e histéresis. La selección de columnas no desactiva ventanas de Inusual.

Cada caída inusual muestra el comportamiento de la hora inmediatamente anterior al inicio de su propia ventana: «Tras una subida» (avance ≥1% y recorrido con dirección definida), «Ruptura de lateral» (cambio absoluto ≤0,5%, rango ≤2%) o «Aceleración bajista» (caída previa ≥1% con dirección definida y velocidad actual ≥1,5 veces la previa). La dirección definida exige desplazamiento neto / recorrido ≥35%. Cuando no acelera se indica «Caída en tendencia bajista»; trayectorias ambiguas son «Contexto mixto» y los huecos son «Contexto pendiente». Se excluye el propio movimiento de la evaluación previa. Es una clasificación descriptiva, no una explicación causal ni una probabilidad de rebote.

El selector «Contexto de caída» filtra la vista por esas categorías y respeta las estrellas globales. El historial conserva el contexto que existía al disparar el aviso. Las categorías no añaden sonidos ni cambian la confirmación técnica.

Exclusiones adicionales solicitadas: BTTCUSDT, XUSDUSDT, BFUSDUSDT y KGSTUSDT. XUSD se incluyó una sola vez. Se excluyen antes del escaneo y también de estrellas antiguas. BTTC se excluye por preferencia del usuario, sin clasificarlo como moneda estable.


## Índices, mínimos e inusuales (septiembre de 2026)

- Rebote temprano bStocks: prioridad 0–100 y descripción. Las elegibles con cierre reciben 90–100; provisionales 80–90; pendientes hasta 69; extendidas 10; sin caída suficiente 5; datos no operables/recientes 0. La fuerza continúa mostrando sus cinco condiciones independientes. No son probabilidades.
- Ritmo: `redondear(100 × rango60s / (rango60s + 0,5))`, independiente de dirección. Inusual: misma escala con ratio/umbral y constante 1; 50 alcanza el umbral. Impulso: intensidad del avance positivo multiplicada por eficiencia. Se ordena por el número mostrado, nunca por el texto; empates conservan un desempate estable. Un valor alto de ritmo/inusual significa intensidad, no mejor compra.
- Distancias opcionales al mínimo: 30m, 1h, 2h, 4h, 8h, 12h, 24h, 2d, 4d, 7d. Se guardan las preferencias y se reutilizan velas existentes; Mínimos solicita las horarias al seleccionar días. Un hueco no inventa un mínimo: se conserva la última lectura con fecha. Son ventanas aproximadas alineadas a la resolución de las velas.
- La columna Inusual pasa junto a los porcentajes. Rebote desde mínimo ≈15m queda al final. El mínimo del rebote de bStocks indica la ventana seleccionada y la fecha de la vela del extremo del tramo.
- Panel global BTC/ETH/SOL: ±1,5% en 5m/15m/30m, ±2% en 1h, ambas direcciones. Solo consulta esos tres pares verificados, cada 45s, mediante el cliente público compartido. Permanece visible en todos los módulos; no reactiva análisis de módulos inactivos ni añade sonidos. No cambia los umbrales generales de criptomonedas.
- Orden automático por valores actuales; mientras se indica pausa por interacción se mantienen las posiciones, con precios en vivo. «Ordenar ahora» aplica la columna seleccionada inmediatamente. Estrellas conservan visibilidad sin agrupar al ordenar otra columna.


## Reportes históricos guardados en carpeta

En Mercados abiertos, Apertura abarca 11:30–18:59 y Premarket llega hasta 11:29, hora de Chile. En Rebotes se puede ingresar el horario manualmente o agregar y editar varios horarios con nombre. Los horarios se guardan en el navegador e incluyen inicio y término fijo o en vivo. La ventana usa la última ocurrencia de la hora inicial en Chile. Si el término es igual o anterior al inicio, corresponde al día siguiente.

«bStocks · resumen rápido por bloques» reúne los activos en un solo Markdown y muestra una fila por bloque. Se elige una cantidad de días o un rango de fechas y cada día se divide en bloques de una única duración seleccionada entre 1 y 24 horas, desde el comienzo del día en Chile. Usa velas de 1 minuto, reutiliza el historial entre ventanas y no descarga segundos ni agrega tablas de cada vela. Incluye OHLC, variaciones, volumen y primeras horas de los extremos con precisión de un minuto. Identifica datos faltantes y bloques parciales.

El resumen rápido conserva todos los símbolos juntos aunque se marque la separación por símbolo. Se divide al alcanzar 10 MiB de Markdown UTF-8, contando encabezados y sin cortar filas. Por ejemplo, 100 activos durante 30 días con bloques de 4 horas caben en un archivo. El botón «Seleccionar solo el resumen rápido» permite generar únicamente este formato.

Ejecutar con `npm run dev` o `npm start` (`http://localhost:3001`) o con `npm run preview` tras `npm run build` (`http://localhost:3003`). El plugin local de Vite genera el lote en una tarea de fondo y guarda archivos Markdown y `estado.json` en `reportes_historicos/actual/`, junto al código de la aplicación; ese servidor no existe al publicar `dist/` en un alojamiento estático. La interfaz muestra el estado por archivo y activo y permite descargar lo ya guardado sin esperar al resto.

La generación continúa al recargar o cerrar la pestaña mientras el servidor local siga abierto. Si se cierra o falla el servidor, los archivos terminados permanecen y las tareas pendientes se marcan como interrumpidas al volver. Los archivos `.parcial` corresponden a escrituras sin terminar y no se ofrecen para descargar. Cancelar conserva los archivos completos. Iniciar otro lote reemplaza la carpeta del lote anterior; cambiar filtros no la borra.

Todos los reportes históricos se dividen por tamaño real, hasta 10 MiB UTF-8 por archivo, sin límite fijo de días ni filas. Se conservan el orden de activos y las fechas ascendentes de cada activo, con nombres parte_000001.md, parte_000002.md, etc. Al continuar una tabla se repiten su encabezado y el activo. Cada parte completa se publica inmediatamente y se conserva al cancelar; la última puede ser más pequeña. Se procesan uno por uno, también los activos dentro de un archivo conjunto. Las velas de segundos se procesan y liberan por fecha dentro de cada activo; las de otros intervalos se reutilizan dentro de los límites de caché. Los archivos y el ZIP se descargan desde disco, con transmisión por partes. El ZIP incluye los archivos que estaban guardados al iniciar la descarga y admite hasta 4 GB. Una publicación estática sin este servidor no puede guardar en la carpeta de la aplicación.


## Cachés y consultas compartidas de bStocks

El catálogo oficial se comparte entre módulos, se conserva en el navegador y tiene una vigencia de una hora. Cambiar pestañas u horarios reutiliza el catálogo vigente. Las solicitudes simultáneas iguales comparten descarga; cancelar un consumidor solo cancela la descarga cuando ya no queda otro interesado.

Los precios usan una conexión compartida en vivo, un índice por símbolo y una consulta de respaldo cada 10 segundos, o una sincronización cada 20 segundos mientras llegan mensajes válidos. Las fechas originales de las cotizaciones se conservan: un dato antiguo no se convierte en reciente por salir de caché.

Los históricos se guardan por símbolo, intervalo y fecha de vela. Los rangos solapados reutilizan sus velas cerradas y solo solicitan huecos o velas en formación. Una vela observada abierta se vuelve a consultar después de cerrar. Rompe mínimos incorpora la nueva hora al avanzar sus ventanas. La caché es de memoria, compartida dentro del proceso, con límites de 400 series, 100.000 velas por serie y 500.000 velas en total; el catálogo sobrevive a una recarga y las velas cerradas también pueden recuperarse de IndexedDB.

Los rebotes con término fijo y cobertura completa dejan de consultar su historial al finalizar, hasta que comienza la siguiente sesión o cambia la configuración. Si falta cobertura o hay errores, continúan los reintentos. Las alertas y otros módulos activos mantienen sus propias necesidades de actualización.


## Persistencia y rendimiento

El navegador guarda automáticamente velas cerradas de 1m, 5m, 15m, 1h y 1d en IndexedDB, por activo, intervalo y tramo de fechas. Al volver a abrir la misma dirección de la aplicación, restaura los datos válidos y solicita lo faltante; las velas en formación se consultan de nuevo. Las velas de segundos permanecen únicamente en memoria. El límite local es de 300.000 velas; se descartan tramos antiguos al superar el límite. Retención: 30 días para 1m/5m, 90 días para 15m, 180 días para 1h y 1.100 días para 1d. El almacenamiento pertenece al navegador y al origen (incluido el puerto): otro navegador, otra dirección o borrar los datos del sitio requiere nuevas descargas. Si IndexedDB falla o está bloqueado, la aplicación continúa con caché de memoria.

El análisis de bStocks reutiliza resultados por activo cuando no cambian sus entradas y agrupa actualizaciones de datos; el reloj sigue invalidando resultados para respetar caducidades. Las consultas tienen prioridad en vivo, normal o reporte. Los reportes dejan al menos un puesto libre de los cuatro disponibles y las cotizaciones pasan delante de trabajos en espera. Esto organiza las solicitudes del mismo cliente; los reportes del servidor local se ejecutan en otro proceso y mantienen su concurrencia limitada.

El botón «Rendimiento» muestra solicitudes del último minuto, transferencias JSON REST sin comprimir, tiempos medios, cola, cachés, velas recuperadas/guardadas, cálculos reutilizados y errores. Sus contadores pertenecen a la pestaña actual; no incluyen el proceso de reportes del servidor ni transferencia WebSocket. El panel consulta sus métricas cada dos segundos mientras está abierto.


En Rebotes, «Caída máxima ≤» filtra por la columna «Máx caída %», desde el OPEN de la ventana elegida hasta su mínimo. Por ejemplo, −3 conserva caídas de −3% o más profundas, incluso si el precio ya rebotó. 0 desactiva este filtro. Se guarda al recargar, se aplica también a las estrellas y a sesiones anteriores de Rebotes, y se combina con los otros filtros. TODOS restablece también este umbral.

En «Ver sesión» de Rebotes puedes elegir «Sesión actual» o «Fecha específica» con un calendario. La fecha elegida es la de inicio en Chile y respeta las horas configuradas, incluso si el término cae al día siguiente. Las sesiones en curso se consultan hasta la última vela de minuto cerrada; «Actualizar» renueva la consulta.

En Custom-date, «Caída máxima ≤» se aplica por fecha y horario: −3 conserva días con un mínimo de −3% o menos desde su OPEN. Los días que no cumplen aparecen como NA, sin detalle, y quedan fuera de promedios, extremos y scores; las acciones sin ningún día coincidente se ocultan, incluidas las estrellas. 0 desactiva el filtro y recupera los datos sin nuevas consultas.

En Custom-date, «Desde mínimo ≥» exige una recuperación mínima desde el mínimo del horario hasta el último cierre observado de cada fecha. 2 conserva recuperaciones de al menos 2%; 0 lo desactiva. Se combina con «Caída máxima ≤» en la misma fecha y aplica el mismo tratamiento NA, exclusión de promedios y ocultación de acciones sin coincidencias, sin repetir consultas.

Los reportes históricos y los detalles de Velas grandes compactan automáticamente los intervalos consecutivos completos que mantienen exactamente el mismo precio en Open, High, Low y Close. Cada fila agrupada indica inicio, fin exclusivo y cantidad de intervalos originales; se suman volumen y cobertura. Los resúmenes por bloques y diarios aplican la misma regla a bloques o días completos; las horas repetidas de extremos se expresan como tramos de velas consecutivas. Un movimiento que vuelve al precio inicial conserva su fila y sus máximos/mínimos. No se agrupan huecos, datos incompletos, ventanas en curso ni referencias horarias aisladas sin cobertura intermedia. La división de 10 MiB se aplica al Markdown ya compactado.

Dentro de Velas grandes hay pestañas independientes «Subidas grandes» y «Caídas grandes». Caídas grandes busca velas cerradas con caída estrictamente mayor al umbral desde apertura hasta mínimo, y observa el rebote al cierre y durante 1–168 horas posteriores (24 inicialmente), con velas cerradas de 1 minuto. El período elegido limita las velas de caída; su seguimiento puede extenderse más allá. Recuperación completa = volvió a tocar la apertura, incluso si después cae de nuevo. Se muestran rebote desde el mínimo de la vela, porcentaje de la caída recuperado como máximo y al último cierre, primer retorno con precisión de 1m y mínimo observado desde el cierre. El HIGH de la vela de caída no se usa como rebote. Distingue rebote incompleto, sin rebote, observación en curso y datos incompletos; no afirma falta de recuperación con cobertura incompleta. Usa el mismo catálogo, exclusión de bStocks, filtros de universo y caché de históricos que Subidas grandes; agrupa ventanas de seguimiento solapadas. El .md respeta el filtro visible y se divide por 10 MiB, en ZIP si hay varias partes.
