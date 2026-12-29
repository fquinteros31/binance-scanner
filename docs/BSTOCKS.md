# bStocks: recuperación temprana después de caídas

El módulo mantiene visibles todos los activos del catálogo, con estrellas compartidas. Los cinco módulos del escáner conservan sus filtros, fórmulas y presencia de bStocks. Solo analiza el módulo activo; la conexión de precios es compartida. No hay paginación ni scroll interno. Las columnas ordenan automáticamente por sus valores visibles; el puntero pausa las posiciones y se indica esa pausa. Las estrellas conservan visibilidad, pero solo tienen prioridad al ordenar ★.

## Qué mirar

1. **Rebote temprano:** distingue caída activa, espera de giro, recuperación temprana, cierre de rebote y movimiento extendido. Muestra si la caída previa fue rápida, constante o un retroceso y la distancia desde el mínimo.
2. **Estado:** «Entrada temprana · provisional» detecta recuperación observada antes del cierre; «Rebote confirmado 5m» añade confirmación de una vela cerrada. Ambos requieren condiciones actuales de liquidez, precio, avance y riesgo. Ninguno garantiza una subida.
3. **Plan de rebote:** entrada a vigilar, invalidación y objetivo de referencia. **B/R neto** incluye la comisión por lado indicada. Si es negativo, los costes superan la ganancia hasta ese objetivo; no se oculta el valor.
4. **Fuerza técnica, ritmo, neto 60s, impulso 3 min e inusuales:** muestran calidad y velocidad por separado. Una caída inusual no equivale a oportunidad de compra. «Priorizar rebotes» lleva los candidatos al principio sin ocultar ninguna moneda.

La tendencia horaria y el VWAP son contexto. No se exige EMA20h > EMA50h para reconocer una recuperación temprana. Los inusuales de bStocks se calculan en 5m, 15m, 30m y 1h frente a una referencia de 24 h en velas cerradas de 5m, con piso de 2 % y umbral estadístico; no calcula 1m ni 2h/4h. Mi seguimiento declara sus propias ventanas según el perfil (1m/5m/15m/30m/1h en bStocks y añade 2h en cripto), y las etiquetas y alertas usan la misma tabla `unusualCapabilities`.

**Mostrar timeframes** permite elegir 5m, 15m, 30m, 1h, 2h, 4h, 8h, 12h, 24h, 4d, 7d, 14d, desde máximo24h y desde mínimo24h. La selección afecta solo las columnas, colocadas al lado de la moneda. No filtra los activos ni detiene sus cálculos. Los porcentajes son aproximados, con resolución de 5m; los períodos de días usan resolución de 1h.

## Reglas del rebote

- Se compara la caída máximo→mínimo en ventanas 15m, 30m, 1h, 4h, 8h, 12h, 24h, 2d, 4d y 7d, con historial continuo. Se elige la mayor caída dividida por (1 + 3 × distancia actual al mínimo), y la ventana más corta en empate. El máximo siempre procede de una vela anterior al mínimo; los extremos de una misma vela no permiten deducir su orden. Así se reconoce una caída sostenida aunque la última hora sea lateral. Se conservan también mínimos observados entre cotizaciones durante 15min, para detectar una caída y recuperación antes de la próxima consulta de velas. Caída suficiente: al menos 0,6% y 1,5 ATR5m. La clasificación rápida usa pico a mínimo en hasta 15min; constante usa al menos 60% de cierres descendentes en el tramo anterior.
- Entrada: mínimo + mayor entre 0,2% del mínimo y 0,25 ATR5m. Invalidación: mínimo - mayor entre 0,1 ATR y dos ticks. Objetivo orientativo: recuperar el 50% de la caída observada. Los precios respetan el tick verificado de Binance.
- El precio debe alcanzar entrada y avanzar en un minuto observado al menos máx(0,05%,0,1 ATR%). Se exige spread ≤0,30%, B/R neto ≥1,2, datos recientes y sesión regular de EE. UU. La primera medición necesita un minuto continuo.
- Se considera extendido si recuperó más de la mitad de la caída o su distancia al mínimo supera mín(2%, máx(0,6%,1,5 ATR%)).
- La confirmación 5m requiere cierre alcista posterior al mínimo, cierre mayor que el anterior, mínimo no inferior al anterior y compras agresoras ≥55%. La vela en curso puede detectar un mínimo pero nunca confirmar el giro.
- Fuerza de rebote: 20 puntos por caída suficiente, recuperación de entrada, avance observado, cierre confirmado y spread adecuado. Es una heurística, no probabilidad ni rentabilidad demostrada con backtesting.

Para una operación rápida, conviene definir la pérdida máxima antes de entrar y no bajar la invalidación de una posición abierta para acompañar nuevos mínimos. «Salir de inmediato» depende de la liquidez: un stop y el precio mostrado no garantizan ejecución al mismo precio. El módulo solo calcula referencias; no envía órdenes.

## Un único informe general para el LLM

**Descargar actual .md** genera un solo archivo con todos los activos y muestra la última recepción junto al botón. Es una copia de los datos recibidos, no una nueva consulta; cada precio, libro y serie conserva su fecha. Incluye timeframes, distancias a mínimos, indicadores numéricos, volúmenes, OHLC, catálogo y multiplicador. No contiene fuerzas, prioridades, estados de oportunidad, instrucciones al LLM ni planes de entrada/stop/objetivo. Espera a completar la primera carga y tres minutos de observación si deseas incluir también el impulso observado completo.

Las velas exportadas son una muestra compacta por activo (36 de 5m, 8 de 15m, 24 horarias y 14 diarias), para contener el tamaño del informe general. Los indicadores usan el historial completo recibido, hasta 360/1000/340/120 velas respectivamente. No se exportan cotizaciones bursátiles externas ni noticias inventadas. El LLM recibe mediciones sin la valoración del escáner; puede contrastarlas con fuentes externas.

El precio es del token en USDT, no de la acción. El multiplicador requiere revisar las condiciones del emisor antes de comparar ambos precios. El gráfico pequeño representa cierres 5m; el enlace a Binance abre las velas completas. Las series diarias usan días UTC, sin ajuste independiente por eventos corporativos.

## Fuentes y funcionamiento

- [Catálogo público bStocks](https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/market/token/rwa/stock/detail/list/ai?type=3), cruzado con `exchangeInfo` Spot. Hay una copia fechada para restricciones del navegador; el sufijo B por sí solo no identifica un bStock.
- [Producto bStocks](https://www.binance.com/en/academy/articles/what-are-bstocks-a-guide-to-tokenized-stocks-on-binance).
- [Calendario NYSE](https://www.nyse.com/trade/hours-calendars), verificado el 14-09-2026, con feriados y cierres anticipados de 2026–2028. `America/New_York` resuelve el horario de verano. No detecta suspensiones individuales ni cierres extraordinarios.

React/Vite directo desde el navegador, sin backend propio ni claves. Dos trabajadores de análisis, caché de velas y máximo global de cuatro consultas simultáneas. El libro se consulta cada 10s; los activos renuevan análisis desde 60s entre consultas y cada ciclo espera 30s al terminar. Se conservan los últimos valores al fallar una renovación, pero datos antiguos no habilitan una entrada. Los avisos de bStocks y Mi seguimiento (movimiento inusual/debilidad y caídas o subidas rápidas) pasan por el emisor central, respetan silencio global, sonido y notificaciones, y quedan en el historial unificado con su estado de entrega. El precio objetivo manual (J01) no está conectado en esta versión.


## Índices, mínimos e inusuales (septiembre de 2026)

- Rebote temprano bStocks: prioridad 0–100 y descripción. Las elegibles con cierre reciben 90–100; provisionales 80–90; pendientes hasta 69; extendidas 10; sin caída suficiente 5; datos no operables/recientes 0. La fuerza continúa mostrando sus cinco condiciones independientes. No son probabilidades.
- Ritmo: `redondear(100 × rango60s / (rango60s + 0,5))`, independiente de dirección. Inusual: misma escala con ratio/umbral y constante 1; 50 alcanza el umbral. Impulso: intensidad del avance positivo multiplicada por eficiencia. Se ordena por el número mostrado, nunca por el texto; empates conservan un desempate estable. Un valor alto de ritmo/inusual significa intensidad, no mejor compra.
- Distancias opcionales al mínimo: 30m, 1h, 2h, 4h, 8h, 12h, 24h, 2d, 4d, 7d. Se guardan las preferencias y se reutilizan velas existentes; Mínimos solicita las horarias al seleccionar días. Un hueco no inventa un mínimo: se conserva la última lectura con fecha. Son ventanas aproximadas alineadas a la resolución de las velas.
- La columna Inusual pasa junto a los porcentajes. Rebote desde mínimo ≈15m queda al final. El mínimo del rebote de bStocks indica la ventana seleccionada y la fecha de la vela del extremo del tramo.
- Panel global BTC/ETH/SOL: ±1,5% en 5m/15m/30m, ±2% en 1h, ambas direcciones. Solo consulta esos tres pares verificados, cada 45s, mediante el cliente público compartido. Permanece visible en todos los módulos; no reactiva análisis de módulos inactivos ni añade sonidos. No cambia los umbrales generales de criptomonedas.
- Orden automático por valores actuales; mientras se indica pausa por interacción se mantienen las posiciones, con precios en vivo. «Ordenar ahora» aplica la columna seleccionada inmediatamente. Estrellas conservan visibilidad sin agrupar al ordenar otra columna.
