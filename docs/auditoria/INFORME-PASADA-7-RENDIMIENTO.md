# Pasada 7 — Rendimiento y arranque

**Fecha:** 2026-12-09 · **Modo:** solo lectura salvo rebuild de `dist/` (ignorado por git, `.gitignore:2`). Sin arreglos (se proponen).
**Skills:** `benchmark` (Modo 1 peso de página, Modo 3 build/test feedback; CWV requiere navegador), `latency-critical-systems` (mapa del hot path, separar p50/p95, no afirmar ms de navegador desde microbench de Node).
**Referencias:** plan §4 Pasada 7; pasado 4 (T4-3 chart mockeado: el coste DOM por paso no es medible en Node).

---

## 1. Método y limitaciones

- Mediciones ejecutadas en este entorno Linux/Node: `npm run build` cronometrado, tamaños de `dist/assets` crudos y gzip, y microbenchmarks con `npx tsx` importando las funciones reales (`agregar`, `computeStats`, `simular`, `IndexedDbM1Store` sobre `fake-indexeddb`, ya devDependency del proyecto).
- **Sin navegador:** no se midieron Core Web Vitals (LCP/INP/CLS/TTFB), ni tiempo hasta chart interactivo, ni coste DOM por paso de replay. Son limitaciones declaradas, no pases. El arranque “hasta interactivo” queda sin medir en esta pasada.
- `fake-indexeddb` es un proxy en memoria: sus ms **no** son ms de IndexedDB real en móvil/navegador.
- Entorno compartido: los p95 muestran spikes de GC (1,1–1,5 s en dos corridas de 1M velas); se reporta p50 como cifra principal y se etiquetan los spikes.
- Cada hallazgo trae medición ejecutada o camino de código alcanzable con su cifra, según exige el plan (“sin medición no hay hallazgo de rendimiento”).

## 2. Las tres cifras del plan

### 2.1 Peso del bundle (medido, `dist/` fresco tras rebuild)

| Asset | Crudo | gzip |
|---|---:|---:|
| `dist/assets/index-BCvCVZHx.js` (entry principal) | 1.448,06 kB | 405,57 kB |
| `dist/assets/index-CJq9Ymbk.js` (chunk importado por el principal) | 579,88 kB | 166,92 kB |
| `dist/assets/indicator.worker-*.js` | 142,93 kB | 36,62 kB |
| `dist/assets/i18n-*.js` | 79,21 kB | 22,95 kB |
| `dist/assets/index-D2QUqyim.js` | 56,30 kB | 20,50 kB |
| CSS principal | 37,16 kB | — |
| **Total `dist/`** | **2.796.083 B (~2,80 MB)** | JS principal+2º = **572,5 kB gzip** |

El entry principal importa al chunk de 580 kB (`from"./index-CJq9Ymbk.js"` en el bundle). Sin `manualChunks` en `vite.config.ts` (solo `chunkSizeWarningLimit: 4096`, `sourcemap: false`, `minify: 'esbuild'`, `:55-57`): Rollup separa por imports dinámicos (workers, locales, settings), pero el grueso entrada+vendor va en dos chunks inseparables. No se encontró en los nombres de chunk evidencia de “una dependencia entra por un uso trivial”: el peso es el chart + app, no un helper. El segundo chunk de 580 kB no lleva marcadores legibles de librería en el bundle minificado (grep de nombres propios = 0), así que su composición exacta no se afirma más allá de “importado por el entry”.

### 2.2 Build y feedback (Modo 3, medido)

| Puerta | Tiempo |
|---|---:|
| `npm run build` total (`tsc --noEmit` + Vite) | **34.424 ms** |
| Solo Vite dentro del build | **15,36 s** (`✓ built in 15.36s`) |
| `npm run typecheck:tests` (`tsc -p tsconfig.test.json`) | **22.964 ms** |

Contexto de pasada 1 (no re-medido aquí): suite vitest 130,72 s / 85 archivos. El build de producción no es el cuello de arranque en runtime; sí es el coste fijo de cada verificación local/CI (en CI, según pasada 1 B7, ni siquiera corre).

### 2.3 Arranque hasta chart interactivo

**No medido** (sin navegador en esta pasada). Lo medible sin navegador es el proxy: ~572 kB gzip de JS principal+segundo chunk que el cliente debe descargar, parsear y evaluar antes de interactividad, más el coste de montar el widget. No se afirma ningún LCP/INP.

## 3. Microbenchmarks puros ejecutados (`tsx`, funciones reales)

Dataset determinista M1: **1.000.000 velas** continuas desde 2024-01-01 (hasta 2025-11-25), precios con PRNG LCG sembrado. `agregar`: warmup + 5 corridas (3 en `1m`/`1M`).

| Operación | p50 | p95 | min–max | Salida |
|---|---:|---:|---:|---|
| `agregar 1m` (1M velas) | 358,60 ms | 1.155,10 ms (spike GC) | 301–1.155 ms | 1.000.000 velas |
| `agregar 3m` | 233,00 ms | 254,67 ms | 229–255 ms | 333.334 |
| `agregar 5m` | 184,17 ms | 1.517,56 ms (spike GC) | 179–1.518 ms | 200.000 |
| `agregar 15m` | 235,91 ms | 237,34 ms | 235–237 ms | 66.667 |
| `agregar 1h` | 192,10 ms | 229,96 ms | 190–230 ms | 16.667 |
| `agregar 4h` | 190,35 ms | 192,04 ms | 189–192 ms | 4.167 |
| `agregar 1d` | 185,58 ms | 185,77 ms | 185–186 ms | 695 |
| `agregar 1w` | 172,35 ms | 190,66 ms | 171–191 ms | 100 |
| `agregar 1M` | 422,68 ms | 460,57 ms | 422–461 ms | 23 |
| `computeStats` 200.000 trades | **74,94 ms** | 97,16 ms | 73–97 ms | net 800.000, maxDD 29 |
| `simular` (`SCRIPT_EJEMPLO`, 2 reglas) sobre 200.000 M1 | **3.325,68 ms** | 3.594,28 ms | 3.139–3.594 ms | 34.713 trades, 0 descartadas |

Lectura: `agregar` es O(n) con constante baja y dominada por escanear la entrada (todas las TF rondan 170–260 ms salvo `1m` identidad y `1M` calendario con `Date.UTC` por vela). El coste no depende apenas de la TF destino: el trabajo es leer 1M velas. En producción esto se paga al pedir historia (`feed.ts:161` + `agregar` sobre lo recogido) y al cambiar de TF con resample local, no por paso de replay. `1M` es ~2,3× `1w` por construir `Date` por vela en la rama mensual.

## 4. Hot path `replayStep` (mapa evento → pintado)

Evento de la librería `chart.on('replayStep', …)` en `src/features/chart/orchestrator.ts:308-319`:

1. `data[p.barIndex]` (o la última vela) → `markPrice = bar.close` (`:313` en la lectura; frescura = cierre de la barra del cursor, no tick).
2. `bus.emit('precio:changed', …)` — consumidores pinto-en-vivo (P&L flotante/equity del dock y del diario según features).
3. `journal.actualizarExcursiones(bar)` (`journal/orchestrator.ts:729-740`): bucle sobre `openPositions` — **O(posiciones abiertas)** por paso, aritmética escalar por posición (MFE/MAE). Con pocas posiciones es trivial; es el único trabajo por paso que no se throttlea, y está acotado por el número de posiciones que el usuario mantiene abiertas.
4. `journal.renderLimitado()` (`journal/orchestrator.ts:245-252`): **corta por diseño** — si la sheet del diario no está abierta (`!dom.sheet.open`) sale sin pintar; si está abierta, como mucho repinta cada **400 ms** (`now - lastJournalPaint < 400`, `:249`). Cuando repinta, `render()` (`:227-242`) hace `store.listTrades()` (lectura IndexedDB del lote completo) + `renderDiario` + `renderCoach` con el mismo lote. Es decir: el repintado completo del diario durante replay está acotado a 2,5 veces/segundo **y solo con el diario abierto**; cerrado el diario, el coste por paso se reduce a los pasos 1–3.

Esto responde a la sospecha del plan (“¿repinta todo el diario?”): repinta, pero throttled a 400 ms y condicionado a la sheet abierta; el comentario en `:490` documenta la caché para no repetir la rejilla. El coste DOM unitario de ese repintado (con 200k trades, `computeStats` p50 = 75 ms en Node solo para el cálculo, sin DOM) no se midió en navegador; con el journal abierto y muchos trades, un repintado de 75 ms+ cada 400 ms es observable como jank en el hilo principal durante el play del replay. Es el único punto del hot path con coste por repintado no acotado por tamaño de datos (solo por frecuencia).

Consumidores del coach en el paso (`coach/pips.ts:212`, `coach/etiquetas.ts:77` vía eventos del chart, verificado en pasadas 4/6 por grep): reaccionan a dibujos/pips, no recomputan stats por paso. No se midió su coste DOM.

## 5. Persistencia: `IndexedDbM1Store` (proxy etiquetado)

`putBlock` (`src/data/sources/m1store.ts:236-251`) lee el bloque existente del mes, lo fusiona con `mergeMonth` (`:97`) y escribe el **bloque mensual completo** ya fusionado. `saveToStore` (`feed.ts:140`) llama `putBlock` una vez por mes tocado. Al pedir más historia de un mes ya guardado, se reescribe el mes entero crecido: amplificación de escritura lineal con el tamaño del bloque.

Medido con `fake-indexeddb` (proxy en memoria, **no** IDB real):

| Operación proxy | Tiempo |
|---|---:|
| `putBlock` 1 mes (43.200 M1) | 184,4 ms |
| `getBars` mes completo | 149,3 ms (43.200 velas) |
| `putBlock` reescritura 86.400 M1 | 393,4 ms |
| `putBlock` 12 meses × 43.200 | 2.295,6 ms total |

La señal transferible a IDB real no son los ms, sino la estructura: escritura de bloque completo por mes + merge en memoria, y el coste crece con el bloque reescrito. En el camino de scroll (`ensureCoverage` → `getBars` fusión → `saveToStore`) cada página nueva de un mes ya cacheado reescribe ese mes entero.

## 6. Hallazgos

### [P2] R7-1 · Bundle de arranque: 572,5 kB gzip en los dos chunks principales sin separación app/vendor

- Dónde: `dist/assets/index-*.js` 1.448,06 kB crudo / 405,57 kB gzip + `index-CJq9Ymbk.js` 579,88 kB / 166,92 kB gzip; `vite.config.ts:55-57` sin `manualChunks`.
- Qué rompe: ese es el mínimo que cualquier cliente descarga/parsea/evalúa antes de ser interactivo, en una app que distribuye por APK/WebView y PWA. No es un defecto de corrección: es coste fijo de arranque y de parseo en dispositivos modestos. No se midió el tiempo hasta interactivo (sin navegador), así que la severidad es por peso verificado, no por CWV afirmado.
- Evidencia: rebuild fresco medido (§2.1); el entry importa al segundo chunk, así que ambos son ruta crítica de primer paint.
- Por qué importa: orden de magnitud (más de medio MB gzip solo para empezar) en el único artefacto que llega a todos los usuarios; cualquier regresión de peso pasa inadvertida sin presupuesto en CI (que además no corre build completo por B7 de pasada 1).
- Arreglo propuesto: presupuesto de bundle en CI (fallo si JS inicial gzip > umbral, p. ej. actual +5%), `manualChunks` para separar vendor estable (chart) de app y permitir caché independiente en PWA/APK, y revisar imports de la librería de chart: el widget ya lazy-carga diálogos (`Widget*` chunks de 7–20 kB), pero el núcleo va entero en el entry.

### [P2] R7-2 · Repintado del diario en replay: `listTrades` completo hasta 2,5 veces/s con el diario abierto

- Dónde: `src/features/journal/orchestrator.ts:245-252` (throttle 400 ms), `:227-242` (`render` → `store.listTrades()` + `renderDiario` + `renderCoach`).
- Qué rompe: con la sheet del diario abierta durante un replay en play, cada 400 ms se relee el lote completo de trades de IndexedDB y se repinta rejilla+coach. El cálculo puro equivalente (`computeStats` 200k) ya cuesta p50 74,94 ms en Node sin DOM; el repintado real suma lectura IDB + DOM encima, en el hilo principal, mientras el replay sigue avanzando. Con el diario cerrado el coste desaparece (el throttle sale por `!dom.sheet.open`), así que el escenario es concreto: diario abierto + replay corriendo + muchos trades.
- Evidencia: código `:247-251` + medición `computeStats` 200.000 trades p50 74,94 ms (§3) como cota inferior del trabajo por repintado (sin contar IDB ni DOM). Sin afirmación de ms en navegador.
- Por qué importa: jank visible precisamente mientras el usuario mira el replay con el diario a la vista. La frecuencia está acotada (bien), el coste unitario no (crece con el historial).
- Arreglo propuesto: durante replay, repintar solo el resumen (stats) desde el lote ya en memoria en vez de `listTrades()` por repintado; o subir el throttle mientras `isReplayActive()` y forzar un repintado completo al pausar/cerrar una posición. Medir antes/después en navegador con dataset grande.

### [P3] R7-3 · Escritura de bloque mensual completo en cada `putBlock` (amplificación al hacer scroll)

- Dónde: `src/data/sources/m1store.ts:236-251` (`putBlock` = leer mes + `mergeMonth` + escribir mes entero); llamador `src/data/sources/feed.ts:140`.
- Qué rompe: pedir historia adicional de un mes ya cacheado reescribe ese mes completo (43.200+ velas) en vez de solo las velas nuevas. El proxy fake-idb muestra el escalado estructural: 86.400 velas reescritas ≈ 2,1× el tiempo de 43.200. En IDB real el coste por byte es distinto y no se afirma; la amplificación algorítmica (O(mes) por página nueva) sí es del código.
- Evidencia: lectura de `putBlock`/`mergeMonth` + proxy §5 etiquetado como no-real.
- Por qué importa: batería/IO en scroll de historia sobre datasets grandes; no bloquea la UI de forma síncrona (es async), pero compite con el loader.
- Arreglo propuesto: clave por sub-bloque (semana) o append de velas nuevas con índice por rango, si el scroll con datasets reales muestra coste; antes, medir en dispositivo. Prioridad baja hasta tener esa medición.

### [P3] R7-4 · `simular` síncrono sobre el dataset completo: 3,3 s bloqueando el hilo en Node

- Dónde: `src/script/simular.ts` (vía `src/features/script/orchestrator.ts:75,90`, medido en pasada 6: corre sobre `chart.barras()` completo).
- Qué rompe: aplicar un script con el dataset cargado ejecuta el backtest entero en el hilo principal sin chunking ni worker (el worker de parseo existe para CSV, no para simular). Medido: `SCRIPT_EJEMPLO` (2 reglas) sobre 200.000 M1 → p50 **3.325,68 ms**, 34.713 trades. Con 1M velas el coste escala linealmente (~16 s extrapolado, no medido: se afirma solo el orden por O(n·reglas) del bucle).
- Evidencia: microbench §3 con la función real y el script de ejemplo del contrato.
- Por qué importa: congelación visible de la UI al aplicar un script en datasets grandes; no es latencia de replay (camino separado), es acción discreta del usuario. Por eso P3 y no P2.
- Arreglo propuesto: mover `simular` a un Web Worker (patrón ya usado en `parse.worker.ts`) o trocear por tramos con yield y progreso cancelable. Medir en navegador antes de elegir.

## 7. Notas (sin severidad)

- `agregar` no es el cuello en los caminos normales: ~170–260 ms por millón de velas para cualquier TF (dominado por escanear la entrada). Su coste aparece al hacer scroll hasta pedir historia y al remapear; `1M` paga peaje de `Date.UTC` por vela (422 ms), optimizable cacheando el mes por día si alguna vez aparece en un perfil.
- `actualizarExcursiones` por paso es O(posiciones abiertas) con aritmética escalar: despreciable en uso normal, correcto por diseño.
- Spikes p95 de 1,1–1,5 s en `agregar 1m`/`5m` sobre 1M velas son de GC del proceso de bench (heap 166→350 MB acumulando salidas), no se atribuyen a la función.

## 8. Resumen

0 P1, 2 P2 (R7-1 bundle inicial 572,5 kB gzip sin presupuesto ni separación vendor/app; R7-2 repintado del diario en replay con `listTrades` completo hasta 2,5×/s si está abierto), 2 P3 (R7-3 reescritura de bloque mensual en `putBlock`, estructura con proxy etiquetado; R7-4 `simular` síncrono 3,3 s/200k velas en el hilo principal).

Cifras clave: build Vite 15,36 s (total npm 34,4 s), typecheck tests 23,0 s; `dist` 2,80 MB total; agregación p50 172–423 ms por 1M velas; `computeStats` 200k p50 74,94 ms; replay por paso = O(posiciones) + repintado throttled a 400 ms solo con el diario abierto. Arranque hasta interactivo, CWV y ms reales de IndexedDB/DOM **no medidos** (sin navegador): limitaciones declaradas. Sin arreglos aplicados. La verificación adversarial queda para la pasada 8.
