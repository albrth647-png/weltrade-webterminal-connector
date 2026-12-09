# Pasada 4 — Pruebas: qué está probado y qué es peligroso que no

**Fecha:** 2026-12-09 · **Modo:** solo lectura. Sin arreglos (se proponen).
**Alcance:** rutas críticas de dinero, auth, mutación de datos e importación; sesgo look-ahead en replay y `script/simular`.
**Referencias:** `docs/auditoria/PLAN-AUDITORIA-PROFUNDA.md` §4 Pasada 4, §3 (severidad), §6 (formato); informes de pasadas 2-3 (B1 entitlement, B5 chart, B6 lotaje) y 5 (seguridad).

---

## 1. Método y limitaciones

- Inventario de la suite: `klinario-replay/package.json` y `klinario-replay/vitest.config.ts`; 85 archivos `tests/**/*.test.ts`.
- Greps de calidad sobre `tests/` + `src/`: `.skip/.only/.todo/xit/xtest/toMatchSnapshot`, asserts débiles (`toBeDefined/toBeTruthy/toBeFalsy/toBeNull/toBeUndefined/not.toThrow`), `vi.mock`, timers, `Math.random`, `Date.now`.
- Lectura completa (campo) de producción y tests críticos: `src/script/simular.ts`, `src/script/indicadores.ts`, `src/features/script/orchestrator.ts`, `src/features/chart/orchestrator.ts`, `src/shared/pnl.ts`, `src/features/dock/riesgo.ts`, `src/shared/entitlement.ts`, `src/data/aggregate.ts`, `src/coach/azar.ts`/`estado.ts`, y ~15 archivos de tests (dinero, auth, importador, csv, db, aggregate, corporate, coach-azar, xss-guard, sin-recargas, orquestadores).
- **Sin corrida fresca en esta pasada:** no se ejecutó `vitest` ni `--coverage`; las cifras de cobertura son las medidas en la pasada 1 (baseline verde: 85 archivos / 1.056 tests / 130,72 s; cobertura global 94,69% statements). Es una limitación declarada, no un pase.
- Cada hallazgo trae `archivo:línea`, fallo concreto y evidencia; sin las tres cosas es nota.

## 2. Configuración de la suite (evidencia)

`klinario-replay/vitest.config.ts:30-41` — umbral 85% en lines/statements/functions/branches, con globs `src/app/**` y `src/features/*/orchestrator.ts` también al 85%. `fileParallelism:false`, `testTimeout:10_000`, environment `node` (sin DOM real en tests).

Exclusiones de cobertura (`vitest.config.ts:43-73`), verificadas línea a línea:

- `src/main.ts` (:46) — composition root.
- `src/features/*/view.ts` (:49) — vistas con DOM; se delegan al E2E (declarado en comentario :47-49).
- `src/features/*/index.ts` — barrels.
- `src/features/sources/download.ts`, `src/features/sources/mt5.ts` — diálogos con DOM/puente MT5.
- `src/brand/hero3d.ts` — canvas real.
- `src/data/parse.worker.ts` (:62) — Web Worker, no ejecutable fuera del navegador.
- `src/data/sources/{binance,binance-zip,fxabsolute,fxabsolute-source,mt5}.ts` (:66-70) — adaptadores de red/binario.

**Lectura:** el 85% declarado no cubre esas rutas por diseño. No es un hallazgo por sí mismo; sí lo es cuando la exclusión deja sin red una ruta crítica (ver T4-3, T4-4).

## 3. Calidad general de los tests (sin hallazgo)

- **Cero tests saltados o exclusivos:** grep de `.skip/.todo/xit/xtest/.only` en `tests/`+`src/` = 0 resultados reales (solo falsos positivos: `p.quality.skipped` en `csv.test.ts:227`, `self.skipWaiting()` en `public/sw.js:34`, `IDBKeyRange.only` en `mt5store`…).
- **Cero snapshots:** `toMatchSnapshot` = 0. Nada de "aceptar el diff" ciego.
- **Asserts débiles casi nulos en críticos:** `pnl.test.ts` 0/27 expects débiles, `csv.test.ts` 0/75, `importador.test.ts` 0/27, `dock-riesgo.test.ts` 0/7, `corporate.test.ts` 0/17, `auth-registro-login.test.ts` 0/12, `auth-argon2.test.ts` 0/9, `orquestador-diario.test.ts` 0/61. Los tests de dinero afirman **valores exactos** (ver §5).
- **Timers reales aislados:** `vi.useFakeTimers` solo en `orquestador-chart.test.ts:499` y `coach-exportar.test.ts:106`; `tests/plataforma.test.ts:121-132` mide un presupuesto `<500ms`. No hay dependencia generalizada del reloj de pared en la suite.

## 4. Matriz ruta crítica × cobertura × calidad

Cifras de ramas por módulo: pasada 1 (no corrida fresca en esta pasada).

| Ruta crítica | Cobertura de ramas (p.1) | Calidad observada en campo | Estado |
|---|---|---|---|
| Dinero: `pnl`, `stats` (journal) | journal 84,8% | Fuerte: valores exactos (drawdown 70 desde máximo, conversión JPY, `profitFactor null` sin pérdidas, 200.000 trades sin desbordar pila, `fxRate` inválido→1, R null sin riesgo). 0 asserts débiles. | ✅ Probado |
| Dinero: `dock/riesgo` (lotaje) | dock 88,9% | 5 tests, valores exactos; **pero consagra el mínimo sin chequear sobre-riesgo** → T4-2. | ⚠ Probado con hueco |
| Script/`simular` (backtest) | script 81,3% | Fuerte: `next_open`, stop-antes-que-objetivo, dedupe `[1,3]`, vetos hora/rango, contexto cross-TF descartado, coste en R. Ver §6 look-ahead. | ✅ Probado |
| Importación: `csv` + `importador` | data 87,5% / data/sources 80,3% | `csv.test.ts` fuerte (32 tests/75 expects, 0 débiles). `importador.test.ts` mockea Worker y ajustes corporativos → T4-4. | ⚠ Parcial |
| Agregación temporalidades (`aggregate`) | data 87,5% | 10 tests (15m/4h/1m, alineación, hueco de sesión, orden). **`1w` y `1M` nunca ejercitados vía `agregar`** → T4-5. | ⚠ Hueco central |
| Auth local: Argon2/login/registro | (auth vía pasada 5) | Fuerte en lógica: registro+login 10 tests/12 expects 0 débiles; Argon2 7/9 0 débiles. | ✅ Probado (lógica) |
| Auth: biometría/recuperación | (idem) | 23 tests/64 expects, 2 débiles; mockea `src/platform` con mapa en memoria → no prueba Keychain/Keystore reales → T4-7 (nota). | ⚠ Lógica sí, plataforma no |
| Entitlement/`permisosDe` (gate dinero) | (shared) | Solo se prueba fail-closed (null/lectura) y activo; **no hay test del hueco B1** (flags granulares/`expiresAt` ignorados) → T4-1. | ❌ Hueco de regresión |
| Chart/replay (widget librería) | chart (orquestador) | Mock total de `@tradecanvas/chart` + `data/csv` + `data/db` → prueba el mock, no la librería ni B5 → T4-3. | ❌ Mock que se prueba a sí mismo |
| Coach determinismo | coach 86,1% | PRNG `mulberry32` + semilla SHA-256 + bootstrap; test estático prohíbe `Math.random(` en `src/coach`. `Date.now()` inyectable vía `ahora` → T4-6 (nota). | ✅ Probado (azar), ⚠ reloj por defecto |
| XSS en sumideros `innerHTML` | — | Guarda **estática** por fragmentos crudo/escapado de 17 sumideros; no runtime/DOM → T4-8 (nota). | ⚠ Estático, no runtime |
| Sin recargas (`location.reload`) | — | 1 solo test estático → T4-8 (nota). | ⚠ Estático |

## 5. Dinero: qué está realmente probado (valores exactos)

- `tests/pnl.test.ts` (9 tests): `computeTradePnl` con fxRate inválido→1, R `null` sin riesgo. 0/27 expects débiles.
- `tests/stats.test.ts`: drawdown desde máximo = 70 (no desde el primer valor), conversión JPY, `profitFactor` `null` sin pérdidas, 200.000 trades sin desbordar la pila. 3/25 débiles.
- `tests/script-simular.test.ts`: `entradaBar=1` (apertura siguiente), stop gana a objetivo en la misma vela, coste en R, dedupe `[1,3]`, vetos hora/rango, contexto cross-TF descartado (no simulado a ciegas). 1/43 débiles.
- `tests/corporate.test.ts` (7 tests, 0/17 débiles): split 2:1, dividendo resta, rollover suma, orden por fecha, precio ≤0 lanza. **Nota:** la lógica pura está probada; su integración en el importador está mockeada (T4-4).
- `tests/csv.test.ts` (32 tests, 75 expects, 0 débiles): parseo real ejercitado.

## 6. Look-ahead: replay y `simular` (veredicto con evidencia)

### 6.1 `src/script/simular.ts` — causal, sin look-ahead de señal

- Entrada en la apertura siguiente, declarada en el contrato: `src/script/simular.ts:172` `const entrada = bars[i + 1]?.open` (con guarda `inicio >= bars.length → continue` y `caducidad` inclusiva `iEnt..iEnt+caducidad`, `:6`). La señal se evalúa sobre la vela `i` cerrada (`entorno(bars, i, …)` con `prev_*`/`prev2_*`/`prev3_*`); la entrada usa la apertura de `i+1`, que es el precio al que se podría operar tras el cierre de `i`, no información futura de la señal.
- Resolución stop-antes-que-objetivo dentro de la vela (conservador), salida por caducidad al cierre de `fin`.
- `src/script/indicadores.ts` causal: EMA desde el primer cierre, SMA `NaN` hasta `periodo−1`, ATR Wilder `NaN` antes de `periodo−1`. Sin relleno retrospectivo.
- El contrato rechaza cualquier entrada que no sea `next_open`: `simular.ts:128-129` lanza si `regla.entrada !== 'next_open'`; test en `tests/script-contrato.test.ts:53-56`.

**Origen de las velas:** `src/features/script/orchestrator.ts:75` `const bars = dep().chart.barras();` y `:90` `simular(bars, script)`. Es decir, el simulador del script corre sobre el **dataset completo** cargado en el chart (`barras: () => bars` en `src/features/chart/orchestrator.ts:540`), no sobre el cursor del replay. Esto es un backtest sobre histórico completo por diseño (la cabecera de `simular.ts` replica la semántica de `mt5-adversario/motor-reglas/motor.mjs`), no una fuga de futuro dentro del replay en vivo: la señal de cada vela solo usa velas ≤ i y la entrada es `open[i+1]`. **Sin hallazgo de look-ahead en el motor.** La única salvedad es de uso: quien ejecute el script mientras hace replay ve operaciones calculadas sobre velas posteriores al cursor; el propio `dibujar()` pinta con `bars[trade.entradaBar]` (índices del dataset completo). Se registra como nota de producto, no como defecto del motor.

### 6.2 Replay del chart — avance por paso, sin seek encubierto

- `src/features/chart/orchestrator.ts:256-258`: `replaySeekToBar` queda bloqueado mientras `isReplayActive()` (el clic sobre una vela no desplaza el punto de replay); el scrubber manual usa `replaySeek` y sigue libre por diseño.
- `widget.replayFrom(start, false)` en `:492` arranca el replay desde el índice visible; el avance llega por el evento `replayStep`, que actualiza `markPrice = bar.close` de la barra actual y llama a `journal.actualizarExcursiones(bar)` — es decir, el diario y el coach consumen la vela actual del cursor, no futuras.
- Consumidoras de `replayStep` verificadas por grep: `src/coach/pips.ts:212`, `src/coach/etiquetas.ts:77`, `orchestrator.ts:308`. Todas reaccionan al paso del replay; ninguna lee el dataset completo por delante del cursor.

**Veredicto:** no se encontró look-ahead en replay ni en `simular`. El riesgo residual es de cobertura (T4-3: el comportamiento real de la librería nunca se ejercita en tests), no de fuga de futuro en el código propio.

## 7. Hallazgos

### [P2] T4-1 · Sin test de regresión para el hueco de `permisosDe` (B1 pasada 3)

- Dónde: `src/shared/entitlement.ts:56-61`; test que debería cubrirlo: `tests/servidor-suscripcion.test.ts:128-139`.
- Qué rompe: `permisosDe` ignora los flags granulares (`puedeReplay`, `puedeDescargar`, `puedeExportar`, `puedeImportar`, `coachVisible`) y `expiresAt` (definidos en `entitlement.ts:15-22`). Un derecho activo con `puedeReplay:false` o ya vencido recibe permisos completos (`replay/descargar/exportar/coachVisible: true`). Es el hallazgo B1 de la pasada 3, y la suite no tiene ningún test que falle si eso se mantiene: solo se prueban `permisosDe(null)`, `estado:'lectura'`, `entitlementActivo()` y `estado:'prueba'` (`servidor-suscripcion.test.ts:130-139`).
- Evidencia: lectura de `entitlement.ts:56-61` (devuelve todo true salvo null/lectura) + grep de `permisosDe` en `tests/` = único punto `:128-139`, sin caso con flags en false ni con `expiresAt` pasado.
- Por qué importa: es el gate de acceso a funciones de pago; si el backend empieza a emitir derechos parciales o caducados, la regresión sería silenciosa.
- Arreglo propuesto: test de caracterización primero — `permisosDe({...entitlementActivo(), puedeExportar:false}).exportar === false` y expirado → cerrado; después corregir `permisosDe` para respetar flags y `expiresAt`. No corregido en esta pasada (solo lectura).
- CWE/ASVS: CWE-269 (uso de privilegios mal asignados) / ASVS autorización.

### [P2] T4-2 · El test de lotaje consagra el mínimo sin chequear el sobre-riesgo (B6 pasada 3)

- Dónde: `src/features/dock/riesgo.ts:42-45` (`redondearLotes` = `Math.max(minimo, round(lotes*100)/100)`); test `tests/dock-riesgo.test.ts:21-23`.
- Qué rompe: con riesgo objetivo bajo y stop ancho, `lotesDesdeRiesgo` puede dar 0,004 y `redondearLotes` lo sube a 0,01: el dinero arriesgado real supera el objetivo (hasta ~2,5× en ese ejemplo). El test afirma exactamente ese comportamiento (`redondearLotes(0.004)` → `0.01`, `dock-riesgo.test.ts:21`) y ningún test comprueba `riesgoDesdeLotes(redondearLotes(x)) ≤ riesgoObjetivo`. Si mañana alguien "corrige" el redondeo hacia abajo, este test fallaría protestando contra el arreglo.
- Evidencia: `riesgo.ts:42-45` + `dock-riesgo.test.ts:19-24` (único caso de mínimo; sin aserción de riesgo resultante). Es B6 de la pasada 3 sin red de regresión.
- Por qué importa: dinero mal arriesgado por defecto silencioso en la ruta normal (riesgo pequeño + stop ancho = caso habitual, no borde).
- Arreglo propuesto: decidir la política (bloquear la orden bajo el mínimo vs. permitir con aviso) y fijarla con un test de riesgo resultante; mientras tanto, el test actual debe marcarse como caracterización de deuda, no como especificación.

### [P2] T4-3 · `orquestador-chart` prueba el mock, no la librería ni el replay real (B5 pasada 3)

- Dónde: `tests/orquestador-chart.test.ts:21,41,78` (`vi.mock('@tradecanvas/chart')`, `/widget`, `/widget/locales`), `:89` (`vi.mock('../src/data/csv')`), `:91` (`vi.mock('../src/data/db')`), `:98` (`data/sources`), `:114` (`coach/captura`).
- Qué rompe: al mockear la librería entera, el `replayFrom`/`replaySeek`/`replayStep` reales, el `setData` con resample y la concurrencia B5 de la pasada 3 nunca se ejercitan. Un cambio de semántica en `@tradecanvas/chart` (p. ej. qué hace `replaySeekToBar` bloqueado en `orchestrator.ts:256-258`) pasaría la suite en verde y rompería en el navegador. Los tests con `widget.disparar('replayStep', …)` (`:257,263,634`) prueban el doble de pruebas, no el chart.
- Evidencia: grep `vi.mock` en `tests/` (55 coincidencias; las del chart en `:21-114`) + lectura del doble en el propio test.
- Por qué importa: el chart/replay es la ruta central de uso; su comportamiento real queda fuera de la red justo donde la pasada 3 vio riesgo de concurrencia.
- Arreglo propuesto: un test de integración mínimo contra la librería real (build + entorno con DOM/canvas, o E2E existente) que ejercite `replayFrom`→`replayStep`→fill; mantener el mock solo para el orquestador. No perseguir el 100% del widget: un camino feliz y un seek bloqueado bastan.

### [P2] T4-4 · El importador mockea el Worker de parseo y los ajustes corporativos

- Dónde: `tests/importador.test.ts:9-16` (`WorkerFalso` asignado a `globalThis.Worker`), `:20-27` (`vi.mock('../src/data/corporate')` con `applyCorporateActions` como `vi.fn`), aserción `:166` (`toHaveBeenCalledTimes(1)`).
- Qué rompe: la ruta real importar→parsear en Worker→ajustar→persistir nunca corre junta en tests: el parseo lo hace un doble y `applyCorporateActions` es un mock que devuelve lo que el test le dice. Que el Worker real falle al serializar columnas, o que el ajuste corporativo se aplique dos veces o ninguna en el camino real, no lo detecta esta suite (la unidad pura `applyCorporateActions` sí está probada en `corporate.test.ts`, y el parseo puro en `csv.test.ts`; la **integración** no).
- Evidencia: `importador.test.ts:9-27,166` + `vitest.config.ts:62` (`parse.worker.ts` excluido de cobertura por no ejecutable fuera del navegador).
- Por qué importa: importación es mutación de datos del usuario; un fallo de integración corrompe el dataset sin que ningún test se entere.
- Arreglo propuesto: un test de integración que ejecute el parseo real (haciendo el Worker inyectable o usando el parseo en proceso cuando no hay Worker) y verifique el dataset persistido con ajustes aplicados una sola vez.

### [P2] T4-5 · `agregar` nunca se ejercita en `1w` ni `1M`, pese a ser promesa central

- Dónde: `src/data/aggregate.ts:45-62` (`inicioDeBucket`: rama mensual `:49-52`, rama semanal-lunes `:54-62`); `tests/aggregate.test.ts` completo (10 tests: `15m`, `4h`, `1m`, alineación, hueco de sesión, orden).
- Qué rompe: las dos ramas con más riesgo de borde —semana que empieza en lunes (con el desplazamiento `(día+4)%7` desde el jueves 1/1/1970) y mes calendario (28–31 días)— no tienen ningún test que llame a `agregar(…, '1w')` ni `agregar(…, '1M')`; grep en `tests/` de `agregar(.*'1w'`/`'1M'`/`inicioDeBucket` = 0 resultados. `minutosDe('1w')`/`minutosDe('1M')` sí se prueban (`aggregate.test.ts:16,21`), pero eso no ejercita el bucketing. Un off-by-one del lunes o un mes mal alineado pasaría en verde.
- Evidencia: lectura de `aggregate.test.ts` (el ancla `T0 = Date.UTC(2024,0,1)` es lunes, pero ningún caso pide `'1w'`/`'1M'`) + grep = 0. Es justo el caso que la pasada 6 debe verificar con tabla de casos límite; aquí consta como hueco de red.
- Por qué importa: el remuestreo a semanal/mensual es visibilidad central del gráfico (17 temporalidades); un bucket corrido mueve velas enteras sin error visible.
- Arreglo propuesto: 3 tests baratos — `agregar` a `'1w'` cruzando un domingo→lunes, a `'1M'` en febrero (28 días) y en un mes de 31, verificando `time` del bucket y OHLC. Propiedad: ningún `close` en la vela equivocada.

### [P3] T4-6 · El coach usa `Date.now()` por defecto en su API pública (determinismo dependiente del reloj)

- Dónde: `src/coach/estado.ts:226` (`elegirFoco(…, ahora = Date.now())`), `:257` (`aplicarFeedback`), `:282` (tercera función con el mismo defecto, según grep); `src/coach/captura.ts:87` (mismo patrón, memoria de campo).
- Qué rompe: la promesa documentada del coach es "misma entrada, misma salida" y se prohíbe `Math.random` por test estático; pero dos llamadas a `elegirFoco` con el mismo estado en instantes distintos pueden devolver focos distintos (por `ocultos`/`desde`). Los tests inyectan `ahora`, así que la suite no lo niega; el riesgo es que un consumidor futuro olvide inyectarlo y el consejo sea no reproducible sin que nada falle.
- Evidencia: grep `Date.now` en `src/coach/estado.ts` = `:226,257,282` con defecto `Date.now()` e inyección por parámetro `ahora` (ya usado correctamente en los tests de campo).
- Por qué importa: reproducibilidad del consejo (auditoría de "¿por qué me dijo esto?") y flakiness si algún test nuevo no inyecta reloj.
- Arreglo propuesto: hacer `ahora` obligatorio en la API (sin defecto) o mover el defecto al borde (captura/panel), dejando el núcleo puro; añadir un test de determinismo con `ahora` fijo llamado dos veces.

### [P3] T4-7 · Biometría/recuperación probadas contra un almacén en memoria, no contra la plataforma

- Dónde: `tests/auth-biometric-recuperacion.test.ts` (23 tests, 64 expects) con `vi.mock('../src/platform')` en `:25` (mapa en memoria); ídem patrón en `tests/servidor-suscripcion.test.ts:20`.
- Qué rompe: la lógica (flujos, errores, estados) está bien probada, pero nada ejercita Keychain/Keystore reales ni sus fallos (cancelación del usuario, no-hay-biometría, clave invalidada). Un cambio en `@aparajita/capacitor-secure-storage` o en la capa `platform` no lo detectaría la suite `node`.
- Evidencia: mock de `src/platform` en ambos archivos + `environment:'node'` en `vitest.config.ts` (sin navegador ni dispositivo).
- Por qué importa: es la ruta de recuperación de acceso; su fallo real solo aparece en dispositivo. En PROD esta superficie además es inalcanzable según la pasada 5 (`BASE` cae al worker desplegado), lo que baja la urgencia: por eso P3 y no P2.
- Arreglo propuesto: declarar el hueco como conocido y cubrirlo con prueba manual/device o E2E nativo en la pasada de seguridad 2; no intentar mockear más fino en `node`.

### [P3] T4-8 · Guardas de seguridad estáticas: solidez por fragmentos, no por comportamiento

- Dónde: `tests/xss-guard.test.ts` (17 sumideros fijados por fragmento crudo/escapado, 2 tests, 3 expects sobre el texto fuente) y `tests/sin-recargas.test.ts` (1 test estático sobre `location.reload`).
- Qué rompe: la guarda falla si cambia el texto exacto de una plantilla (falso positivo por refactor inocuo) y **no** falla si un sumidero nuevo interpola un dato sin escapar de una forma distinta a las 17 fijadas, ni si `escapeHtml` se aplica pero el contexto es atributo sin comillas. Es una red útil contra regresiones conocidas (pasada 5 la verificó como negativa de XSS actual), pero no demuestra ausencia de XSS: demuestra presencia de 17 fragmentos conocidos.
- Evidencia: lectura de `xss-guard.test.ts` (lista `SUMIDEROS` con `crudo`/`escapado` literales) y conteo (123 líneas, 2 tests); `sin-recargas.test.ts` = 30 líneas, 1 test.
- Por qué importa: falsa sensación de cierre total del XSS si se lee el "guard" como prueba. Alcance real correcto: regresión de sumideros conocidos.
- Arreglo propuesto: mantener la guarda, pero añadir un test runtime con DOM (happy-dom/jsdom) que pinte un símbolo con `<img onerror>` y verifique que llega como texto; y un lint/grep de CI sobre todo `innerHTML` nuevo sin `escape*` en la misma línea.

## 8. Notas (sin severidad)

- **Reloj inyectable bien usado en tests:** `coach` recibe `ahora` por parámetro en la suite (`estado.ts:128-129` y ss.); el defecto `Date.now()` es de API, no de los tests (T4-6).
- **Timers:** fuera de los dos `vi.useFakeTimers` citados (§3), no se halló dependencia de timers reales en rutas críticas.
- **Script sobre dataset completo:** el script de backtest corre sobre todas las velas cargadas aunque haya replay en curso (`script/orchestrator.ts:75,90`); es coherente con su semántica de backtest, pero conviene que la UI no lo presente como "operando en vivo sobre el replay". Sin evidencia de look-ahead en el motor (§6.1).
- **`db.test.ts` (15 tests) fuerte en mutación:** persistencia de datasets probada contra la capa real de datos en memoria del test; la concurrencia chart/DB queda en T4-3.
- **Cobertura de ramas débil por módulo (pasada 1):** `brand` 70%, `data/sources` 80,3%, `features/script` 81,3% — por debajo del umbral global en ramas pese a cumplir líneas. Coincide con T4-4/T4-5 (sources excluidos o mockeados; script con ramas de indicadores poco ejercitadas en bordes).

## 9. Tests de caracterización primero (orden sugerido)

1. **T4-1** `permisosDe` con flags en false y `expiresAt` pasado (caracteriza B1 antes de corregirlo).
2. **T4-5** `agregar` a `1w` (cruce domingo→lunes) y a `1M` (febrero y mes de 31).
3. **T4-2** riesgo resultante tras `redondearLotes` (fija la política de mínimos antes de tocarla).
4. **T4-4** integración importador con parseo real (una aplicación de ajustes corporativos, ni cero ni dos).
5. **T4-3** un camino real de chart: cargar → `replayFrom` → `replayStep` → fill, contra la librería (E2E ya existente o test con DOM).

## 10. Resumen

0 P1, 5 P2 (T4-1…T4-5), 3 P3 (T4-6…T4-8). Sin look-ahead en `simular` ni en replay (§6). La suite es de calidad alta donde afirma valores (dinero, csv, corporativos puros, auth lógica); sus huecos son de **integración** (chart real, Worker+ajustes, plataforma) y dos promesas centrales sin ejercitar (`1w`/`1M`, flags de entitlement), más un test que consagra el sobre-riesgo mínimo. Ningún arreglo aplicado (solo lectura).

**Limitación:** sin corrida fresca de `vitest`/cobertura en esta pasada; las cifras de ramas son las de la pasada 1. La verificación adversarial de severidades queda para la pasada 8.
