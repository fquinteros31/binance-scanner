# Revisión del escáner

## Cambios que afectan a la interpretación

- **Destino activo (K4).** El selector ofrece diez destinos: cinco módulos de escáner (Caídas, Subidas, Mínimos, Oportunidades y Ritmos), bStocks, Mi seguimiento, Velas grandes, Reportería histórica y Mercados abiertos (pantalla inicial, pestaña Rebotes). Solo el destino activo ejecuta análisis detallado; cambiar de módulo o destino aborta las peticiones directas a Binance, sus trabajos pendientes en el navegador y los temporizadores, y los resultados antiguos no se aplican al nuevo. Excepciones documentadas: resumen global BTC/ETH/SOL, monitores rápidos y rompe mínimos aplicables a la pantalla (siguen activos con el panel plegado), tareas de reportes ya iniciadas y, si se activara J01, la vigilancia de precios objetivo (no conectada en esta versión). No existe un backend de mercado ni un proceso de escaneo en servidor; el único endpoint local es el plugin de Vite `/api/historical-reports` para guardar reportes en `dev`/`start`/`preview`, ausente en una publicación estática de `dist/`.
- **Fuente única:** Binance Spot Global, pares USDT con `status=TRADING` y `isSpotTradingAllowed=true` en `exchangeInfo`. Se retiraron las mezclas con MEXC/KuCoin y las listas manuales de exclusión. Binance US no se representa con precios de Global.
- **Datos ausentes:** solo antes de la primera lectura válida se muestran como «—» o «Sin datos suficientes». Después se conserva la lectura anterior, marcada como pendiente de actualización. No se reconstruyen bases desde porcentajes viejos, ni se sustituyen errores por 0, 50 % o señales favorables.
- **24 horas:** el cambio usa el ticker actual, sin conservar el porcentaje anterior. Los precios REST atrasados no sobrescriben eventos más recientes.
- **Ventanas móviles:** `(precio actual / precio de referencia − 1) × 100`. La referencia es el último cierre disponible anterior al instante objetivo. Las ventanas intradía tienen resolución de 5 minutos; 7 y 14 días, de una hora. No son cotizaciones exactas al segundo. La referencia avanza en el cliente usando los cierres y sus tiempos, en lugar de quedar congelada entre consultas.
- **Porcentajes:** no se redondean para decidir coincidencias. Una distancia de 5,004 % no cumple un máximo de 5 %. Los valores muy pequeños conservan cifras significativas. Las columnas permiten ordenar y los datos ausentes quedan al final en ambos sentidos.
- **Alertas:** confirmación técnica, movimiento observado o inusual verificado, sostenidos 10 s con otra actualización de precio. Cada motivo tiene una pausa mínima de 5 min por moneda y criterio; los sonidos globales se separan al menos 10 s. La aparición de una coincidencia no avisa. Las filas que salen del filtro se retienen 2 min; las estrellas se mantienen en seguimiento. El historial unificado recibe también caídas/subidas rápidas, mínimos, bStocks, seguimiento y Mercados abiertos mediante el emisor central, con motivos, precio al disparar, estado de entrega (Entregada, Silenciada, Sin permiso o Solo registro) y deduplicación por origen/símbolo/episodio/tiempo.

## Mínimos

Se calculan sobre las velas diarias de **ese par en Binance**, desde las 00:00 UTC de la fecha equivalente de hace 3, 6 o 12 meses hasta el presente. Se ajustan correctamente los finales de mes y años bisiestos. Se incluye la vela diaria en formación para el mínimo observado, pero las señales técnicas usan exclusivamente velas cerradas.

Cada período necesita días consecutivos desde su fecha inicial hasta el día actual. Un par con historial corto puede cumplir 3 meses y carecer de datos de 6/12 meses. No se presenta el mínimo de su corta existencia como mínimo anual. Se muestran mínimo, fecha del día de la vela y distancia. La API diaria no permite conocer la hora exacta de ese mínimo.

`distancia = (precio / mínimo − 1) × 100`. El filtro coincide con **cualquiera** de los períodos elegidos. «En el mínimo» exige distancia cero, con tolerancia solo para error de coma flotante. Un nuevo mínimo observado actualiza el suelo y suspende una señal favorable hasta que haya nueva evidencia. El mínimo de 24 h mantiene registrados nuevos mínimos intradía mientras se refresca el historial.

## Fuerza técnica: no es probabilidad de acierto

Se retiraron las fórmulas que sumaban reglas arbitrarias y las mostraban como probabilidades entre 10 % y 94 %. No había una definición verificable de «acierto», plazo, costes, muestra de resultados ni calibración. Tampoco era correcto asumir que `100 − rebote` era la probabilidad de seguir cayendo: existe lateralización y otros resultados.

La evaluación actual es **heurística** y muestra puntuaciones independientes de fuerza y debilidad, razones y estado. Usa EMA20/50, RSI14 de Wilder, mínimos y cierres crecientes, volumen relativo y proporción de compras agresivas en **volumen cotizado**, a partir de las últimas tres velas cerradas. Exige al menos 55 velas recientes consecutivas. La sobreventa sola no confirma un giro; un precio que sigue rompiendo soporte invalida la lectura favorable anterior. El estado de Mínimos distingue contexto de 5 minutos y diario; su filtro de confirmación exige ambos.

Las ponderaciones son reglas de vigilancia, **no un modelo con rentabilidad demostrada**. No se realizó un backtest de rentabilidad ni se estima una tasa de éxito. Para obtener una probabilidad defendible habría que definir entradas/salidas y horizonte, modelar comisiones, spread y deslizamiento, incluir monedas retiradas para evitar sesgo de supervivencia, validar fuera de muestra y publicar tamaño de muestra, intervalos de incertidumbre y calibración. Sería incorrecto afirmar que las pruebas de software garantizan mejores inversiones. Un activo puede no recuperar sus mínimos anteriores.

## Actualización y recursos

- Una conexión WebSocket de tickers y respaldo REST cada 10 s. Solo se aceptan símbolos verificados y valores coherentes. Precios con más de 30 s no generan coincidencias ni alertas.
- Escaneo progresivo por lotes de seis pares, priorizados por volumen. Dos trabajadores por lote; máximo cuatro peticiones simultáneas al proveedor. Se muestran pares revisados y fallos. La tabla muestra todas las filas sin paginación. La ordenación por columnas se aplica a la lista completa, incluidas las filas en permanencia.
- Caché limitada: tickers 10 s, velas intradía 20 s, horarias 60 s, diarias 5 min y catálogo bStocks 1 h. Se respetan respuestas 429/418 y `Retry-After`, sin eludir la pausa mediante otros dominios.
- Un análisis con más de 3 min o que haya fallado deja de servir como señal. La antigüedad del precio y del análisis se muestra por separado. En universos amplios o redes lentas, la cobertura puede tardar varios minutos y las señales antiguas se conservarán visualmente con una marca de actualización pendiente, sin servir para alertas; reducir el universo con volumen/búsqueda acelera su revisión. No se promete una actualización simultánea de todos los pares.

## Invalidaciones, simulador y lectura técnica

La columna «Entrada a vigilar» usa resistencia de las 20 velas previas cerradas más 0,1 ATR de 5 min como nivel de ruptura. Si el precio pierde soporte, primero exige recuperar ese soporte más el mismo margen, sin llamarlo compra confirmada. La ruptura solo se marca confirmada si el último cierre de 5 min supera el nivel, la señal muestra recuperación, el volumen es ≥1,2 veces la media y las compras agresivas representan ≥55 %. El precio actual debe conservar el nivel, sin alejarse más de 1 ATR del disparador ni más de 3 ATR de EMA20. Mínimos exige además recuperación diaria. Estos márgenes son reglas heurísticas, no parámetros calibrados mediante rentabilidad histórica.

La alternativa inferior señala soporte, el mínimo completo seleccionado más cercano (si no se está rompiendo), o la resistencia recién superada para vigilar su retesteo. Exige observar rechazo bajista y recuperación en cierre; la app no afirma detectar automáticamente ese patrón ni permite que tocar ese nivel confirme una entrada. Las referencias no se incrementan con cada tick: cambian cuando cambia la estructura de velas analizada. Los porcentajes usan siempre el precio actual como denominador. Faltando datos recientes, no se ofrece una entrada activa. La retención fuera del filtro no suspende la evaluación técnica: un rebote puede confirmar precisamente al recuperar precio y salir del filtro de caída. La columna «Estado» puede pasar a «Confirmada» en verde y volver a espera si pierde los requisitos. No se generan alertas de filtro por esas filas. Los dos minutos de permanencia pueden agotarse antes del próximo cierre de 5 min; no se promete que toda fila alcance una confirmación antes de desaparecer. Los niveles mostrados son referencias, no precios de órdenes ajustadas al tickSize de Binance.

Las filas que dejan de coincidir permanecen 120 segundos desde la primera evaluación fuera del filtro. Las actualizaciones no prolongan el plazo. Las lecturas válidas nuevas sustituyen a las anteriores; ante un hueco se conserva la última lectura identificada como tal. Las alarmas siguen comprobando datos originales recientes. Los contadores de coincidencias usan únicamente coincidencias activas. No se generan nuevos avisos de filtro. Los tres motivos de alarma consideran coincidencias activas, movimientos inusuales y monedas marcadas con estrella, aun fuera del filtro; no las filas retenidas sin estrella. Reingresar cancela la salida; filtros/búsqueda/módulo nuevos descartan el estado previo y un par ausente del mercado verificado sale inmediatamente. La cuenta regresiva usa tiempo transcurrido real, aunque el navegador reduzca la frecuencia de temporizadores en segundo plano.

El catálogo de `exchangeInfo` excluye por activo base una lista explícita de monedas estables y divisas, antes de pedir sus velas. No excluye todos los símbolos que contienen U o USD, ni los pares cotizados en USDT. También excluye antiguas estables aunque hayan perdido su paridad; nuevos emisores requieren mantener la lista. [El emisor de U](https://www.u.tech/) identifica U como moneda estable respaldada por dólares.

La referencia técnica se coloca un ATR bajo el soporte reciente; en Mínimos usa el mínimo seleccionado más cercano y un ATR diario. No se limita artificialmente al 5 % para afirmar que sigue bajo un suelo que está mucho más lejos. Si faltan soporte/ATR o el nivel no es válido, no se inventa. La distancia puede ser demasiado grande para el riesgo que quieras asumir y no garantiza ejecución.

La simulación usa presupuesto total incluyendo coste de entrada, y descuenta coste de salida tanto en el objetivo como en el stop. El coste es editable y representa una hipótesis de comisión más deslizamiento, no la tarifa exacta de una cuenta. No envía órdenes ni solicita secretos de Binance. Los niveles Fibonacci son referencias del rango de 24 h, sin verificar el orden temporal de sus extremos. La pestaña «Lectura técnica» explica las reglas y el contexto diario del módulo activo; se calcula en el navegador, sin Gemini, claves o peticiones a una API propia.

## Comprobaciones

`npm test` cubre denominadores, cero legítimo, movimientos grandes, ausencia de datos, ventanas móviles, RSI, velas abiertas/huecos, nuevos mínimos, meses calendario, límites de filtros, caducidad, costes y cancelación/caché/pausa del proveedor. `npm run test:ui` ejecuta Playwright en `http://localhost:3000` con Vite y `SCANNER_UI_TEST=1` (sin el plugin de disco real); comprueba peticiones directas a Binance, ausencia de llamadas a un backend propio, módulos, filtros, respuestas tardías, fallos, presentación móvil y lectura técnica. `npm run dev`/`npm start` usan `http://localhost:3001` y `npm run preview` (tras `npm run build`) `http://localhost:3003`; publicar `dist/` en estático no incluye el servidor de reportes. Las pruebas no equivalen a validación predictiva ni a una publicación dentro de Google AI Studio.

También se abrió la compilación estática en Chrome con Binance real: el módulo de mínimos mostró BTC con los tres períodos completos, sin peticiones a `/api` locales, errores de red ni errores de página. Esta comprobación incluye la conexión desde el navegador, no solamente desde una herramienta de servidor.

## Referencias primarias

- [Binance: REST API, klines, tickers y límites](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md)
- [Binance: streams de mercado](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md)
- [Binance: endpoints públicos sin autenticación](https://github.com/binance/binance-spot-api-docs/blob/master/faqs/market_data_only.md)
- [Investor.gov: riesgos de inversiones en criptoactivos](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-alerts/crypto-asset-securities)

## Lectura compacta, seguimiento y ritmo

La vista compacta deriva su estado del mismo `entryPlan` que se usa para filtrar confirmadas y detectar transiciones. No se crea una segunda puntuación. Una pérdida de soporte o del nivel de ruptura previamente superado cambia a «Señal invalidada». Las condiciones pendientes muestran cierre, volumen relativo, compras agresivas, estructura y contexto diario. El contador de cierre usa límites UTC de 5 min; no asegura que el análisis esté descargado justo cuando llega a cero.

Las estrellas se guardan como una lista global en localStorage, con símbolos validados contra el catálogo recibido. Las listas antiguas de cada módulo se unen y se eliminan duplicados. Marcar o desmarcar afecta a los cuatro módulos; solo el activo analiza y alerta. El módulo activo incluye esos pares aunque ya no pasen búsqueda/volumen/umbral; se ordenan primero al solicitar análisis. Los módulos inactivos siguen sin análisis ni alertas. Las monedas marcadas conservan su fila y su última lectura válida, aunque no cumplan los filtros de vista. Solo si nunca hubo una lectura se indica que faltan datos. No se conserva un par retirado del catálogo. La lista y la tabla no tienen paginación.

El ritmo usa exclusivamente precios públicos ya recibidos por WebSocket o REST: no agrega peticiones. Guarda como máximo 180 observaciones por símbolo, dentro de 120 s. Requiere una base anterior a `ahora − 60 s` con desfase ≤10 s, último precio de hace ≤15 s y separaciones entre muestras ≤20 s. Por eso el intervalo real puede empezar hasta 10 s antes de la referencia y terminar hasta 15 s antes de ahora; la interfaz dice «≈60 s». Rango = `(máximo observado / mínimo observado − 1) × 100`; neto = `(último / primero − 1) × 100`. El rango usa las muestras recibidas, no todos los máximos/mínimos negociados en el exchange. El respaldo REST puede omitir oscilaciones entre consultas; no se inventan movimientos durante huecos.

Los niveles descriptivos de ritmo son <0,1%, <0,5%, <1,5% y ≥1,5% de rango. Un neto absoluto <0,02% se muestra lateral. Estos umbrales son reglas de presentación editables en `src/utils/pace.ts`, sin calibración predictiva. No se confunden volumen negociado, frecuencia de mensajes ni variación de 24 h con velocidad del último minuto.

El registro de confirmaciones observa primero un estado disponible sin confirmar y luego una confirmación sostenida 10 s con una actualización posterior de precio. Al cargar, cambiar de módulo o recuperar datos tras una interrupción, no dispara una alerta por una confirmación ya existente. Descarta candidatos ausentes o desactualizados. Exige 5 min entre avisos por símbolo/criterio y una vela cerrada más nueva que la última avisada. Los sonidos y notificaciones respetan las preferencias; guardar la observación en el historial no envía una orden. Estas pruebas validan el funcionamiento del aviso, no su rentabilidad.

## Política de alarmas y orden de estrellas

Se eliminó el generador de avisos por entrada al filtro y escalada de porcentajes: ya no puede llamar a audio, notificaciones ni insertar nuevas alarmas de ese tipo. Los registros antiguos permanecen identificados como «Filtro». El generador actual agrupa las tres causas permitidas en un evento por símbolo. La confirmación conserva sus requisitos de cambio de estado y vela cerrada; el movimiento rápido no exige una señal técnica favorable, porque puede corresponder a una caída u oscilación. Su aviso es azul y explica la dirección, sin cambiar el estado técnico de la fila.

Movimiento rápido exige un rango numérico completo ≥0,5%, último dato de hace ≤15 s, 10 s consecutivos y una actualización posterior. La medida ya exige un minuto observado sin huecos excesivos. Puede avisar de un movimiento que ya era rápido al completar la observación, pero nunca por la mera aparición de la fila sin esa evidencia. Después de avisar, no se rearma hasta que el rango baja de 0,35%; el paso de 0,49% a 0,51% no basta para repetir. La pausa mínima es de 5 min. Ausencia de datos o cambio de módulo cancela candidatos pendientes. Cada casilla controla los avisos de su motivo; el silencio y la alarma del módulo se respetan. Los eventos se registran aunque se silencien.

La columna ★ ordena marcadas primero o al final. Al ordenar cualquier otra columna no se agrupa por estrellas, aunque exista una preferencia antigua guardada. Los valores nunca calculados quedan al final globalmente. La ordenación no modifica el seguimiento, las señales ni los filtros.


## Módulo Oportunidades

Oportunidades usa el mismo escaneo directo del módulo activo y reúne una moneda si cumple cualquiera de las condiciones configurables: entrada confirmada, movimiento inusual o fuerza técnica mínima (70/100 por defecto). Para fuerza exige estado de recuperación, riesgo menor de 60, datos recientes y que la señal no esté invalidada; el control permite ajustar el mínimo. Conserva la dirección en porcentajes/ritmo y muestra el motivo de inclusión. No exige que el precio suba o baje: por eso combina ambos sentidos. El módulo no convierte fuerza o movimiento inusual en confirmación ni produce un sonido adicional por fuerza; las alarmas siguen limitadas a confirmación, movimiento rápido e inusual. Al cambiar a este módulo se cancelan las peticiones y candidatos pendientes de los demás.

## Movimiento inusual de 15 min, 30 min y 1 h

La petición existente de velas de 5 min obtiene 320 registros; no se agregan endpoints, conexiones ni análisis de módulos inactivos. Los indicadores técnicos conservan sus últimas 160 velas. Para cada período, se excluye la ventana candidata y se usan 24 h continuas anteriores de cierres, con rendimientos no solapados: 96, 48 y 24 muestras respectivamente. Se valida también continuidad hasta el último cierre. No se incorporan velas abiertas a la referencia.

Variación habitual = mediana del cambio porcentual absoluto. MAD = mediana de sus desviaciones absolutas. Umbral = máximo del piso (2% / 3% / 5% / 8%), tres veces la mediana y mediana + 4 × 1,4826 × MAD. El precio vivo se compara con la misma base de cierre usada para los porcentajes intradía. Es una regla robusta descriptiva, no un nivel de confianza estadístico, probabilidad de rebote ni parámetro validado por rentabilidad. La referencia se refresca junto al análisis; los cambios se recalculan con cada precio y reloj. Las ventanas son aproximadas con resolución de 5 min.

No se alerta con historial incompleto, huecos, análisis fallido o de más de 3 min, ni precio de más de 30 s. Se exige exceder el umbral durante 10 s y recibir otro precio. Las ventanas simultáneas se agrupan por símbolo; cinco minutos mínimos entre episodios por módulo y símbolo. Se rearma al bajar de 70% de todos los umbrales o cambiar de dirección; no basta oscilar alrededor de un umbral. La continuidad de estado se observa también fuera de las coincidencias normales para conservar esa histéresis. Un módulo nuevo cancela pendientes.

La columna distingue subida, caída o giro entre períodos. Los casos inusuales se añaden a la vigilancia aunque no cumplan el filtro ordinario del módulo, sin ignorar búsqueda/volumen salvo estrellas. Cuando dejan de cumplir ambas condiciones empieza la retención de 120 s. Los filtros de vista se combinan y no alteran alertas. Los controles de cada motivo, silencio y alarma del módulo siguen aplicándose. Detectar un movimiento inusual nunca confirma una compra por sí solo.


## Ordenación, estabilidad y permanencia de la vista

La validez del dato usado para ordenar se comprueba antes de la preferencia de estrellas y antes de aplicar ascendente/descendente. Un ritmo exige rango y neto finitos; la vista puede ordenar la última lectura válida durante un hueco, indicando su antigüedad. Las alarmas sí exigen muestras recientes. Cero no es ausencia. Estado usa un orden explícito (Confirmada, Esperar, Extendido, Invalidado); Sin datos queda al final en ambos sentidos. Velocidad usa rango absoluto y Neto 60 s usa porcentaje con signo. Los empates se resuelven por fecha de entrada y símbolo, sin depender del orden de llegada de paquetes WebSocket.

La selección de vista se aplica antes de la permanencia, corrigiendo la desaparición inmediata al perder una confirmación o un movimiento inusual. La fecha de salida solo empieza una vez por episodio; los datos se renuevan durante los 120 s. Solo los cambios manuales de criterios reinician la selección; ordenar, nuevos precios, reloj y posición del puntero no reinician la permanencia. Quitar una estrella fuera del universo continúa retirando la fila; las estrellas siempre son visibles y no tienen plazo de salida por filtros. Los filtros de vista no alteran el escaneo ni los avisos del módulo.

El diseño conserva una lista de símbolos para las posiciones, no una copia de cotizaciones o señales. Con una columna numérica seleccionada, reordena al cambiar los valores; Nº mantiene la llegada. Una columna/filtro explícito se aplica inmediatamente. El puntero, foco de teclado, toque o fijación manual impiden insertar, mover o retirar filas mientras se interactúa; los datos proceden siempre del mercado actual. Si una fila vence mientras está fija, se muestra salida pendiente hasta liberar las posiciones. Un símbolo retirado del catálogo verificado no se conserva. La respuesta REST ya no descarta el último ticker de un par todavía verificado solo porque el paquete nuevo omita su cotización o sea inválida; conserva su timestamp original y caduca normalmente.

Las pruebas incluyen datos ausentes con estrella en ambos sentidos, cero legítimo, todos los estados, dirección y velocidad independientes, filtros combinados, empate estable, nuevas filas, dos minutos tras perder confirmación y quietud bajo el puntero manteniendo precios vivos.

## Memoria visual y llegada

La memoria de presentación se separa por símbolo y módulo. Conserva ritmo y neto conjuntamente, fuerza, estado y niveles, porcentajes e historial completo durante errores o recálculos. No modifica fechas ni datos originales. «Último cálculo · actualizando» identifica los valores conservados. Al llegar datos válidos se reemplazan, incluidos ceros y estados desfavorables. Las confirmaciones, movimientos rápidos e inusuales que generan alertas se evalúan exclusivamente sobre datos originales recientes.

Nº es un correlativo por módulo y sesión, conservado al filtrar o reingresar. Cambiar filtros manualmente descarta inmediatamente las filas no coincidentes sin estrella; una pérdida por movimiento del mercado conserva 120 s. El puntero puede detener cambios automáticos de posición, pero no bloquea cambios manuales de criterios. La tabla usa el desplazamiento del documento, sin contenedor de desplazamiento propio, y muestra solo los porcentajes seleccionados junto a la moneda.


## Subida sostenida

«Buscar subida sostenida» abre Oportunidades, selecciona únicamente ese motivo y aplica «En marcha · sin extendidas». No exige una subida previa de 5% o 15% ni que la variación de 24 h sea positiva. Respeta búsqueda y volumen; las estrellas siguen siendo excepción a todos los filtros. «Impulso» permite elegir temprano, en marcha o extendidas; la columna es ordenable por subida neta de aproximadamente 3 minutos.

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
