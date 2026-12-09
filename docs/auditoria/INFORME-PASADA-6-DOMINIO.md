# Pasada 6 — Corrección del dominio: dinero y datos de mercado

**Fecha:** 2026-12-09 · **Modo:** solo lectura. Sin arreglos (se proponen).
**Skills:** `risk-metrics-calculation` (drawdown desde máximo, profit factor, R), `python-testing-patterns` (tabla de casos límite / AAA; `tools/verificar.py` contrasta P&L en navegador), `documentation-lookup` (semántica de replay contra los `.d.ts` instalados de `@tradecanvas/chart`, no contra memoria).
**Referencias:** plan §4 Pasada 6; pasadas 4 (T4-2 lotaje, T4-5 agregación, T4-6 reloj coach) y 2-3 (B6).

---

## 1. Método y limitaciones

- Cada fórmula se ejecutó con el código real mediante scripts temporales (`npx tsx` sobre los `.ts` del proyecto): esperado calculado a mano vs real devuelto. Salidas literales en §3.
- No se modificó código del proyecto. Los scripts de verificación quedaron en `/tmp` y no forman parte del repo.
- Semántica de librería: leídos los tipos instalados (`node_modules/@tradecanvas/chart/dist/Chart.d.ts`, `widget/ChartWidget.d.ts`); no hay doc web consultada porque la fuente primaria disponible y versionada es esa.
- Cada hallazgo trae `archivo:línea`, fallo concreto y evidencia ejecutada.

## 2. Tabla de fórmulas: esperado vs real (ejecutado)

| Fórmula | Caso límite ejecutado | Esperado | Real | Veredicto |
|---|---|---|---|---|
| `computeTradePnl` (`pnl.ts:42`) | pnl 100, fees 5, risk 50, fx 0.9 | net 90, fees 4.5, risk 45, R 2 | 90 / 4.5 / 45 / 2 | ✅ |
| `tipoCambio` (`pnl.ts:38`) | fx 0, −2, NaN, ∞ | 1 en los cuatro | 1 | ✅ |
| `computeTradePnl` | pnl −40, risk 80, fx 2 | net −80, R −0.5 | −80 / −0.5 | ✅ |
| `computeTradePnl` | risk −10 y risk 0 | R `null` | `null` | ✅ |
| `computeTradePnl` | pnl NaN | net 0, R 0 | 0 / 0 | ✅ |
| `riesgoPorLote` (`riesgo.ts:22`) | EURUSD 1.6→1.598, contrato 100k | 200 | 200.00000000000017 | ✅ |
| `lotesDesdeRiesgo` (`riesgo.ts:29`) | riesgo $10, stop 20 pips | 0.05 | 0.049999… | ✅ |
| `riesgoDesdeLotes` (`riesgo.ts` vía `riesgoDesdeLotes`) | 0.05 lotes | 10 | 10.000000000000009 | ✅ |
| `riesgoPorLote` | USDJPY 150→149.8, conv 1/150 | 133,333 | 133,33333333332578 | ✅ |
| `redondearLotes` (`riesgo.ts:42-45`) | 0.004 con mínimo 0.01 | 0.01 (mínimo) | 0.01, pero riesgo real 25 vs buscado 10 (**+150%**) | ⚠️ → D6-2 |
| `riesgoPorLote`/`lotesDesdeRiesgo` | stop = entry | 0 / 0 | 0 / 0 | ✅ |
| `computeStats` drawdown (`model.ts:57-61`) | +100, −30, +10, −50 | 70 (desde máximo) | 70 | ✅ |
| `computeStats` drawdown | −100, −50 sin ganancias previas | 150 (peak inicial 0) | 150 | ✅ (ver nota) |
| `profitFactor` (`model.ts:95`) | solo ganancias | `null` | `null` | ✅ |
| `computeStats` JPY | +10000/−5000 a 0.0067, capital 1000 | net 33.5, dd 33.5, equity 1033.5 | idéntico | ✅ |
| `winRate` | 1 win, 1 loss, 1 cero | 33,33% | 33,33 | ✅ |
| `rAverage` (`model.ts:97`) | pnl 5, risk 10, fx 0.5 | R 0.5 (invariante fx) | 0.5 | ✅ |
| `inicioDeBucket 1w` (`aggregate.ts:54`) | domingo 2024-01-07 23:00 UTC | lunes 2024-01-01 | 2024-01-01 | ✅ |
| `inicioDeBucket 1w` | lunes 2024-01-08 | lunes 2024-01-08 | 2024-01-08 | ✅ |
| `inicioDeBucket 1M` (`aggregate.ts:49-51`) | 2024-02-15 y 2024-02-29 | 2024-02-01 | 2024-02-01 | ✅ |
| `agregar 1w` | vela dom (close 103) + lun (open 104) | 2 velas, cierre dom en semana previa | 2, close 103 / open 104 | ✅ |
| `agregar 1M` | ene/feb/mar con 31-ene 23:00 | 3 velas ene/feb/mar | 3, buckets 01-01/02-01/03-01 | ✅ |
| `inicioDeBucket 2w` (`aggregate.ts:62`) | lunes 2024-01-08 y 01-15 | lunes (2024-01-01 u 08 según época) | **jueves 2024-01-04** en ambos | ❌ → D6-1 |
| `inicioDeBucket 3M/6M` (`aggregate.ts:49-51`) | 2024-02-15 en `3M`; 2024-05-20 en `3M` | 2024-01-01 y 2024-04-01 (trimestre) | **2024-02-01 y 2024-05-01** (mes actual, ignora n) | ❌ → D6-1 |
| `minutosDe('1M')` (`aggregate.ts:40`) | `1M` | null (mes sin minutos fijos) | null | ✅ por diseño; consumo ⚠️ → D6-3 |
| `applyCorporateActions` split (`corporate.ts:21`) | split 2:1 en t+1.5d | previas ÷2, volumen ×2, posterior intacta | 50 / ×2 / 100 intacta | ✅ |
| dividendo (`corporate.ts:27`) | −5 | resta 5 a previas | open 95 | ✅ |
| rollover (`corporate.ts:32`) | +3 | suma 3 a previas | 103 | ✅ |
| orden por fecha (`corporate.ts:12`) | dividendo t+2.5 llegado antes que split t+1.5 | primero split, luego dividendo → 45 | 45 | ✅ |
| dividendo 200 > precio (`corporate.ts:51`) | — | error | error “cero o negativos” | ✅ |
| split ratio 0 (`corporate.ts:21,51`) | ratio 0 | error (÷0 → ∞, guarda finitos) | error | ✅ |
| reverse split 0.5 | ratio 0.5 | previas ×2 | 200 | ✅ |
| inmutabilidad | ¿muta el `parsed` de entrada? | — | **muta in-place** (`orig.columns.open[0]` 100→50, misma ref) | ⚠️ → D6-4 |
| coach azar | `mulberry32(42)` ×2, bootstrap misma semilla | idénticos | idénticos | ✅ |
| coach foco con `ahora` inyectado | dos llamadas mismo `ahora` | idéntico foco | idéntico (`desde`=ahora inyectado) | ✅ |
| coach con `ahora` distinto | +999999999 ms | `desde` distinto | distinto | Esperado; defecto `Date.now()` → T4-6/D6-5 |

**Veredicto de fondo:** el dinero (`pnl`, `stats`, `riesgo` salvo mínimo, `corporate` signo/dirección/orden) es correcto contra casos límite ejecutados. Los fallos reales están en agregación multibucket (`Nw`, `NM` con n>1) y en el consumo de minutos para `1M`, ambos en la capa `data`, no en el núcleo de dinero.

## 3. Hallazgos

### [P2] D6-1 · Buckets `2w` caen en jueves y `3M`/`6M` ignoran el multiplicador

- Dónde: `src/data/aggregate.ts:49-62` (`inicioDeBucket`).
- Qué rompe: rama semanal `n>1` (`:62`, `Math.floor(semanas / p.n) * p.n * 7 * 86_400_000`) produce inicios en jueves (2024-01-04 para la semana del 01-08); rama mensual (`:49-51`) devuelve siempre el día 1 del mes actual sin aplicar `p.n`, así que `agregar(…, '3M')` devuelve velas mensuales y `3M` mayo→2024-05-01 en vez de 2024-04-01. Cualquier consumidor que pida `Nw` (n>1) o `NM` (n>1) obtiene series corruptas en silencio.
- Evidencia: ejecución `inicioDeBucket`: `2w` lun 01-08 → `2024-01-04 dow=4`; `2w` lun 01-15 → `2024-01-04`; `3M` 2024-02-15 → `2024-02-01`; `3M` 2024-05-20 → `2024-05-01`. Los casos `1w`/`1M` sí son correctos (tabla §2). Alcanzabilidad hoy: `ALL_TIMEFRAMES`/`TF_MINUTES` (`src/shared/timeframe.ts:25,29`) solo ofrecen `1w` y `1M`; no hay literal `2w`/`3M` en `src/` (grep = 0, salvo falso positivo SVG). Es capacidad rota latente en una función pública pura: el primer uso futuro (o un `tf` restaurado/persistido) la hace visible. Por eso **P2 y no P1**: exige decisión (corregir o rechazar n>1 explícitamente), no es el camino normal actual.
- Por qué importa: agregación es promesa central de temporalidades; un bucket corrido mueve velas enteras sin error visible (misma clase que T4-5, ahora con evidencia ejecutada de que `1w`/`1M` están bien y `n>1` no).
- Arreglo propuesto: para `w`: anclar la época al lunes de referencia (p. ej. restar el lunes antes de dividir por n); para `M`: `mesFloored = floor(month / n) * n`. Y decidir el contrato: o se soporta `Nw`/`NM`, o `partes()` los rechaza. Tests: domingo→lunes en `2w`, febrero en `3M`, mayo→abril.

### [P2] D6-2 · Sobre-riesgo por mínimo de lotaje: +150% ejecutado (confirma T4-2/B6 con cifra)

- Dónde: `src/features/dock/riesgo.ts:42-45`.
- Qué rompe: riesgo buscado $10 con stop de 250 pips (contrato 100k → $2.500/lote): lotes crudos 0,004 → `redondearLotes` → 0,01 → riesgo real $25. El usuario arriesga 2,5× lo que pidió, sin aviso en el cálculo. La pasada 4 ya lo marcó como hueco de test (T4-2); esta pasada lo cuantifica ejecutando.
- Evidencia: `INFO | buscado=10 crudos=0.004 redondeados=0.01 realArriesgado=25.00 sobreRiesgo%=150.0`. El resto de `riesgo.ts` es correcto (tabla §2): contrato 100k forex en `contratoPorLote:17`, conversión JPY verificada, stop nulo → 0.
- Por qué importa: dinero mal arriesgado en el caso habitual (riesgo pequeño + stop ancho), no en un borde exótico. La política actual (“nunca por debajo del mínimo”) prioriza poder operar sobre respetar el riesgo declarado.
- Arreglo propuesto: decidir política y fijarla con test de riesgo resultante: (a) bloquear/avisar si `riesgoDesdeLotes(redondeados) > objetivo`, o (b) menor mínimo configurable por activo. Mientras tanto, `riesgoDesdeLotes` ya permite mostrar “riesgo real $25” junto al objetivo en la vista del dock. Consumidor: `src/features/dock/view.ts:340`.

### [P2] D6-3 · En `1M`, el history loader pide minutos de `1d`: sirve ~1/30 de la historia necesaria

- Dónde: `src/data/sources/feed.ts:161` (`const minutos = minutosDe(tf) ?? 1440;`) junto a `src/data/aggregate.ts:40` (`minutosDe('1M') = null`) y `src/shared/timeframe.ts:25` (`'1M': 43_200` en `TF_MINUTES`).
- Qué rompe: con el gráfico en `1M`, `minutosDe('1M')` es null → el loader usa 1440 minutos (1 día) como “minutos necesarios por vela pedida”, luego `agregar(validas, '1M')` bucketea mensual. Para servir `limit` velas mensuales harían falta ~`limit × 43.200` velas M1; se piden `limit × 1440`. Resultado: al hacer scroll atrás en mensual, llega del orden de 30× menos historia de la pedida (las velas devueltas son mensuales correctas, pero faltan meses: el gráfico deja de pedir antes de lo pedido).
- Evidencia: lectura de `feed.ts:161` + ejecución `minutosDe('1M')=null`, `minutosDe('1w')=10080` correcto, y `TF_MINUTES['1M']=43_200` (43200 = 30 días, aproximación declarada en el plan §6 “`1M` = 43.200 min”). En `1w` el camino es correcto (10080 reales). Nadie más consume el 43_200: grep = solo la declaración y un `12h 43200` en `csv.ts:111` (segundos, no minutos).
- Por qué importa: dato de mercado incompleto en el borde visible (historia mensual cortada) solo en la ruta de descarga/scroll, no en datos importados. El usuario lo percibe como “no hay más historia”, no como error.
- Arreglo propuesto: en `feed.ts`, para `1M` pedir por días del mes visible (variable) o usar 43_200 como cota de petición sin usarla para bucketear (el bucket mensual ya es correcto en `aggregate`). Añadir test del loader en `1M` contando minutos pedidos.

### [P3] D6-4 · `applyCorporateActions` muta su entrada in-place

- Dónde: `src/data/corporate.ts:12-51` (opera sobre `parsed.columns` y devuelve `{...parsed, columns}` con la misma referencia de columnas).
- Qué rompe: el `Parsed` original del llamador queda ajustado tras la llamada. Hoy el único llamador (`src/features/sources/import.ts:71`) asigna el resultado sobre su variable local recién parseada, así que no hay daño observado; pero la función se presenta como transformación y un segundo llamador que reutilice el `parsed` con otra acción aplicaría ajustes dos veces sin notarlo.
- Evidencia: ejecución: tras aplicar split 2:1, `orig.columns.open[0]=50`, `sameRef=true`.
- Por qué importa: integridad de datos por aliasing silencioso; riesgo futuro, severidad baja hoy por el único uso actual.
- Arreglo propuesto: clonar las columnas (`Float64Array.from`) antes de ajustar, o documentar la mutación en la cabecera. Test: entrada intacta tras aplicar.

### [P3] D6-5 · Coach: determinista con reloj inyectado, `Date.now()` por defecto en la API (cierra T4-6 con ejecución)

- Dónde: `src/coach/estado.ts:226,257,282,304,308`; borde `src/coach/captura.ts:87` (`opciones.ahora ?? (() => Date.now())`).
- Qué rompe: nada mientras el llamador inyecte `ahora` — verificado ejecutando: dos `elegirFoco` con el mismo `ahora` dan foco idéntico; con `ahora` distinto cambian `desde` y la ocultación. El riesgo residual es el defecto: un consumidor que omita `ahora` obtiene comportamiento dependiente del reloj real sin que ningún test lo note (la suite inyecta). Sin `Math.random` real en `src/coach` (grep: solo comentarios y la prohibición en `azar.ts`); azar reproducible verificado ejecutando `mulberry32`/semilla/bootstrap.
- Evidencia: ejecución §2 + grep `Date.now` con líneas exactas arriba.
- Por qué importa: reproducibilidad del consejo y flakiness latente; baja porque el uso actual inyecta en captura vía opciones.
- Arreglo propuesto: hacer `ahora` obligatorio en el núcleo y dejar el defecto solo en `captura.ts` (borde), como ya ocurre en `captura.ts:87`.

## 4. Semántica de replay de `@tradecanvas/chart` (contrastada con tipos instalados)

Skill `documentation-lookup` aplicada contra la fuente primaria local versionada: `node_modules/@tradecanvas/chart/dist/Chart.d.ts` y `widget/ChartWidget.d.ts`.

- `widget.replayFrom(index, play?)`: abre replay si no está abierto y arranca en la barra indicada, pausado salvo `play` (`ChartWidget.d.ts`, comentario sobre `replayFrom`). El host llama `widget.replayFrom(start, false)` — arranque pausado, coherente.
- `toggleReplay()`: abre/cierra el replay con su scrubber (lo que hace el botón de la toolbar). El host lo usa para salir del replay cuando ya está activo — coherente.
- `chart.replaySeekToBar(barIndex)`: “salta el replay al final de la barra indicada (un clic sobre ella)”. El host lo bloquea durante replay activo (`orchestrator.ts:256-258`) precisamente para que un clic no desplace el punto — coherente con la semántica de la librería.
- `chart.replaySeek(index)` y `replaySeekToTime(time)`: saltos del scrubber; la librería garantiza que una paper account operando en replay recibe los pasos hacia adelante y nada tras un salto atrás hasta repasar ese tiempo (`feedReplaySteps`: “forward only… nothing after a seek back”). El host deja libre `replaySeek` para el scrubber manual — coherente: el scrubber retroceder el cursor sin filtrar fills futuros.
- `isReplayActive()`: “si una sesión de replay está abierta (play o pausa)”. El host lo consulta para bloquear/anchor — coherente.

**Veredicto:** el uso que hace Klinario de la API de replay coincide con la semántica declarada en los tipos. Sin hallazgo de dominio aquí; la cobertura de ese comportamiento real sigue siendo el hueco T4-3 (pasada 4), no un defecto de uso.

Nota de métricas (skill `risk-metrics-calculation`): `computeStats` no calcula Sharpe/VaR/CVaR — calcula drawdown desde máximo (correcto: `model.ts:60-61`, y el peak inicial 0 hace que una serie solo perdedora mida su caída desde 0, que es la definición estándar de max drawdown sin capital previo), profit factor con `null` sin pérdidas (evita ∞), winRate sobre total incluyendo ceros, y R medio solo sobre operaciones con riesgo. Ninguna de esas definiciones es incorrecta; simplemente no hay métricas ajustadas por riesgo más allá de R y drawdown. Si se quieren, es feature, no corrección.

`tools/verificar.py` (contraste E2E en navegador del plan): existe y comprueba P&L en `:198` comparando `(exit-entry)*quantity` con el `pnl` guardado; no se ejecutó en esta pasada (requiere navegador/importación real) — limitación declarada.

## 5. Resumen

0 P1, 3 P2 (D6-1 buckets `Nw`/`NM` rotos latentes, D6-2 sobre-riesgo +150% por mínimo, D6-3 minutos `1M` en el loader), 2 P3 (D6-4 mutación in-place en corporativos, D6-5 `Date.now()` por defecto en coach). El núcleo de dinero verificado ejecutando contra casos límite es correcto: `computeTradePnl` (conversión única, R invariante a fx, fx inválido→1), `computeStats` (drawdown 70, JPY, profitFactor null), `riesgoPorLote`/`lotesDesdeRiesgo` (contrato 100k, JPY), `applyCorporateActions` (signo de split/dividendo/rollover y orden por fecha correctos, guardas contra precios ≤0), agregación `1w`/`1M` y determinismo del azar del coach.

**Limitaciones:** sin ejecutar `tools/verificar.py` (E2E navegador) ni la suite `vitest` completa en esta pasada; la verificación ejecutada cubre funciones puras vía `tsx`. Sin arreglos aplicados (solo lectura + propuestas). La verificación adversarial de severidades queda para la pasada 8.
