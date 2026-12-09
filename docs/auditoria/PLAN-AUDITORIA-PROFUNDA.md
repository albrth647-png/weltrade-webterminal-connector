# Auditoría profunda — Klinario Replay

**Estado:** plan aprobado, pasada 1 ejecutada (baseline medido).
**Fecha:** 2026-12-09
**Modo:** solo lectura + evidencia. No se corrige nada durante la auditoría salvo P1 con autorización expresa.

---

## 1. Objetivo

Determinar, con evidencia reproducible, dónde el sistema **puede fallar de forma
concreta** (dinero, datos del usuario, acceso, arranque, datos de mercado) y dónde
la estructura **impide o encarece el cambio**. No es una revisión de estilo.

Cada hallazgo debe traer las tres cosas: **dónde** (`archivo:línea`), **qué rompe**
(un fallo concreto, no un olor), y **evidencia** (salida de comando, camino
alcanzable o diff). Sin las tres, es una *nota*, no un hallazgo, y se registra
aparte.

---

## 2. Alcance

Se audita por **riesgo**, no por tamaño. Los módulos "principales" se eligen por
lo que pueden romper.

### Nivel A — riesgo alto (auditoría profunda, línea a línea en rutas críticas)

| Módulo | Por qué | Líneas |
|---|---|---|
| `src/features/journal/` (orchestrator 1040) | P&L, capital, equity, exportación; el dinero del usuario | ~1.700 |
| `src/features/chart/` | Dueño del widget, replay, órdenes, fills | ~1.000 |
| `src/coach/` | 4.347 líneas de lógica determinista que el usuario ve como consejo | 4.347 |
| `src/data/` + `src/data/sources/` | CSV, IndexedDB, instrumentos, descargas, agregación | 3.359 |
| `src/auth/` + `src/features/auth/` + `src/features/suscripcion/` + `src/shared/entitlement.ts` | Credenciales, sesión, fail-closed, derecho de uso | ~2.100 |
| `src/features/dock/` (riesgo.ts, view.ts 813) | Cálculo de lote/riesgo: un error aquí es dinero mal arriesgado | ~1.150 |

### Nivel B — riesgo medio (auditoría estructural + contratos)

`src/app/` (ports, bus, estado), `src/features/shell/`, `src/features/sources/`,
`src/features/library/`, `src/script/`, `src/referidos/`, `src/features/referidos/`.

### Nivel C — riesgo bajo (barrido automatizado)

`src/brand/`, `src/pwa/`, `src/i18n/`, `src/platform/`, `src/identidad/`,
`src/shared/`.

### Fuera de esta pasada

`mt5-bridge/` (servidor local, credenciales en texto plano declaradas) y
`klinario-saas/` (Worker + D1). Se auditan en una **segunda pasada de seguridad**
con sus propios criterios; aquí solo se anota su superficie de contacto.

---

## 3. Regla de severidad

| Banda | Criterio | Plazo |
|---|---|---|
| **P1** | Rompe en el camino normal del usuario, o pérdida/filtración de datos, o bypass de acceso, o dinero mal calculado | inmediato |
| **P2** | Riesgo de corrección/abuso/coste que exige una decisión, no pánico | con dueño y fecha |
| **P3** | Código muerto, deriva, higiene, cobertura, deuda | barrido por lotes |

Referencias: OWASP ASVS L2 para seguridad, OWASP Top 10 (2025) para clasificar,
CWE para nombrar la debilidad. Para arquitectura: modularidad, acoplamiento,
localidad del cambio (no "más limpio", sino *qué* se gana).

---

## 4. Las 8 pasadas (método + skills)

### Pasada 1 — Baseline reproducible ✅ ejecutada

**Método:** congelar el commit, restaurar de lockfile, ejecutar las puertas que el
repo ya declara, y compararlas con lo que corre CI. Una puerta que existe local
pero no en CI es un hallazgo en sí mismo.

**Comandos:**
`npx depcruise src --config .dependency-cruiser.cjs` · `npx tsc --noEmit` ·
`npx vitest run` · `npx vitest run --coverage` · `npm audit` · `npm ls`

**Skills:** `verification-loop` (las seis fases: build, tipos, lint, tests,
grep de seguridad, revisión del diff), `terminal-ops` (evidencia exacta de lo
ejecutado).

**Salida:** tabla de puertas con estado, cobertura por módulo y limitaciones.

---

### Pasada 2 — Mapa real del sistema (no el de los README)

**Método:** construir el grafo de dependencias con datos, no con la documentación:
143 módulos, 241 dependencias ya medidas. Identificar *hubs* (más importados),
*huérfanos*, *hotspots* (churn × complejidad) y contrastar el grafo con lo que los
README afirman. Trazar 3 recorridos de usuario extremo a extremo:
importar CSV → chart → colocar orden → fill → diario; y login → entitlement →
gate; y borrar dataset → estado vacío.

**Skills:** `codebase-onboarding` (mapa de arquitectura, entry points,
convenciones), `change-impact` (radio de impacto por módulo).

**Salida:** mapa de módulos con fan-in/fan-out, hubs, y las **contradicciones**
entre README y código (los README dicen "la fuente de verdad es el código").

---

### Pasada 3 — Contratos y tipos (TypeScript)

**Método:** releer `src/app/ports.ts` contra el código real: ¿cada `Api` se cumple?
¿hay `as`, `any`, `!`, `@ts-ignore` o casts que silencien invariantes? ¿los tipos
de dinero (`number` vs `bigint`) son consistentes? ¿`EstadoApp.derecho === null`
se trata como fail-closed en *todos* los consumidores?

**Grep dirigido:** `as any`, `as unknown as`, `@ts-`, `!\.`, `JSON.parse(`,
`Number(` sobre datos externos.

**Skills:** `typescript-advanced-types` (genéricos, uniones discriminadas,
narrowing), `typescript-patterns` (strict, fronteras de módulo, higiene de tipos).

**Salida:** invariantes declaradas vs. invariantes garantizadas, con `archivo:línea`.

---

### Pasada 4 — Pruebas: qué está probado y qué es peligroso que no ✅ ejecutada

**Salida:** `docs/auditoria/INFORME-PASADA-4-PRUEBAS.md` (0 P1, 5 P2, 3 P3; sin look-ahead en `simular`/replay).

**Método:** no perseguir un porcentaje. Mapear **rutas críticas** (dinero, auth,
mutación de datos, importación) y comprobar cuál tiene cobertura trivial o nula.
Revisar calidad: tests que no afirman nada, mocks que prueban el mock, dependencia
del orden, timers reales. Medir cobertura de **ramas** (no de líneas) por módulo.

Datos ya obtenidos (líneas / ramas):

| Módulo | líneas | ramas |
|---|---|---|
| `src/brand` | 100% | **70,0%** |
| `src/data/sources` | 98,38% | **80,3%** |
| `src/features/script` | 100% | **81,3%** |
| `src/features/library` | 94,0% | **84,6%** |
| `src/features/journal` | 98,16% | **84,8%** |
| `src/features/dock` | 97,72% | 88,9% |
| `src/coach` | 98,67% | 86,1% |
| `src/data` | 93,9% | 87,5% |

**Skills:** `test-collaboration` (inventario de pruebas, TEST-IDs, huecos por
riesgo), `backtesting-frameworks` (sesgo de look-ahead/supervivencia en el motor
de replay y en `script/simular.ts`).

**Salida:** matriz ruta crítica × cobertura × calidad, y lista de "tests de
caracterización primero" para módulos con churn alto y poca red.

---

### Pasada 5 — Seguridad y acceso (riesgo dirigido) ✅ ejecutada

**Salida:** `docs/auditoria/INFORME-PASADA-5-SEGURIDAD.md` (0 P1, 5 P2, 7 P3).

**Método:** OWASP recomienda revisar profundo solo lo sensible: autenticación,
sesión, autorización, criptografía, parseo de entrada, subida de archivos. Aquí:
`src/auth/*` (Argon2, mnemónica, secure storage), `src/platform/*`, entitlement y
Ed25519, CSV/`.csv.gz` (parseo de archivo del usuario → posible zip-bomb o
prototype pollution), `escapeHtml` en todos los `innerHTML`, y el par
`ATLOS webhook` en la segunda pasada.

**Verificaciones concretas:** que `derecho === null` cierre todo; que ningún gate
se evalúe una sola vez al montar; que el token no se registre en logs; que la
frase de recuperación no quede en `localStorage`; que un CSV malformado no
escriba fuera de rango; que `qualityNote`/`escapeHtml` cubran todos los puntos de
interpolación.

**Skills:** `security-review` (checklist de auth, entrada, secretos, endpoints),
`security-bounty-hunter` (solo para la pasada 2 de `klinario-saas/` y
`mt5-bridge/`: alcanzables remotamente).

**Salida:** hallazgos con CWE, ruta de ataque y evidencia; separar "teórico" de
"alcanzable desde la app".

---

### Pasada 6 — Corrección del dominio (dinero y datos de mercado) ✅ ejecutada

**Salida:** `docs/auditoria/INFORME-PASADA-6-DOMINIO.md` (0 P1, 3 P2, 2 P3; fórmulas ejecutadas con `tsx`, tabla esperado/real).

**Método:** verificar la matemática contra casos límite, no contra la lectura:
`computeTradePnl` (único conversor), `riesgoPorLote`/`lotesDesdeRiesgo`
(contrato 100k, redondeo, mínimo), `computeStats` (equity, drawdown, profit
factor, R con `fxRate` inválido), agregación de temporalidades (semanas desde
lunes, meses 28–31, `1M` = 43.200 min), `applyCorporateActions` (split, dividendo,
rollover: ¿signo y dirección correctos?), y `coach/` (determinismo: misma entrada,
misma salida; sin `Math.random` ni reloj).

**Método de apoyo:** property-based / tabla de casos límite, y contraste con
`tools/verificar.py`.

**Skills:** `risk-metrics-calculation` (VaR/drawdown/Sharpe para validar que las
métricas del diario significan lo que dicen), `python-testing-patterns` o
`python-testing` solo si se escriben verificadores; `documentation-lookup` para
confirmar la semántica de `@tradecanvas/chart` (`replayFrom`, `replaySeek`,
`toggleReplay`) contra su documentación real.

**Salida:** tabla de fórmulas con caso límite, resultado esperado y resultado real.

---

### Pasada 7 — Rendimiento y arranque ✅ ejecutada

**Salida:** `docs/auditoria/INFORME-PASADA-7-RENDIMIENTO.md` (0 P1, 2 P2, 2 P3; bundle/build/agregación medidos ejecutando, CWV sin navegador = limitación).

**Método:** medir antes de opinar. Tres números: tiempo de arranque hasta chart
interactivo, coste por paso de replay con el dataset máximo soportado, y peso del
bundle (qué dependencia entra por un uso trivial). Revisar `replayStep` en caliente
(¿repinta todo el diario? el throttle de 400 ms sugiere que sí), agregación de M1 a
17 temporalidades (memoria), y `IndexedDbM1Store` (escrituras por mes).

**Skills:** `benchmark` (baseline medido y comparación antes/después),
`latency-critical-systems` (p50/p95 del paso de replay y frescura del precio).
Evitar `vercel-optimize`: no aplica, no hay despliegue Vercel.

**Salida:** cifras, no impresiones. Sin medición no hay hallazgo de rendimiento.

---

### Pasada 8 — Verificación adversarial y cierre ✅ ejecutada

**Salida:** `docs/auditoria/INFORME-2026-12-09-PASADA-8.md` (0 P1, 17 P2 únicos, 23 P3 — ver informe §3 para el conteo exacto; B5 y T4-5 bajan a P3; baseline fresca: 6 archivos/58 tests, exit 0) + `REGRESSION.md` en la raíz del repo.

**Método:** cada hallazgo P1/P2 se somete a dos revisores independientes con la
misma rúbrica (¿es reproducible? ¿la evidencia sostiene la severidad? ¿el arreglo
propuesto rompe otra cosa?). Los que no pasan bajan de banda o se descartan.

**Skills:** `santa-method` (dos revisores + bucle de convergencia), `module-regression`
(ledger `REGRESSION.md` con el comando de aceptación de cada módulo afectado),
`writing-guidelines` (informe legible, sin relleno).

**Salida:** informe final `docs/auditoria/INFORME-<fecha>.md` + ledger de regresión.

---

## 5. Hallazgos de la Pasada 1 (baseline)

| # | Puerta | Resultado | Banda |
|---|---|---|---|
| B1 | `depcruise` (fronteras + ciclos) | ✅ 0 violaciones, 143 módulos, 241 deps | — |
| B2 | `tsc --noEmit` | ✅ sin errores | — |
| B3 | `vitest run` | ✅ 85 archivos / 1.056 tests / 130,7 s | — |
| B4 | Cobertura global | 94,69% statements; ramas más débiles: `brand` 70%, `data/sources` 80,3%, `features/script` 81,3% | P3 |
| B5 | `npm audit` prod | ✅ 0 vulnerabilidades en dependencias de producción | — |
| B6 | `npm audit` total | 1 crítica + 1 alta + 1 baja, **todas transitivas de `@capacitor/cli`** (`cross-spawn` 7.0.6, `tar` 7.5.23, `minimatch` 11.0.9) | P3 (solo toolchain de build, no viaja en el APK; verificar si CI las ejecuta sobre input no confiable) |
| B7 | Puertas local vs. CI | **Brecha real**: `npm run check` = build + `typecheck:tests` + `test:coverage` + `fronteras`. El único workflow (`.github/workflows/apk.yml`) corre solo `npm ci` + `npm run build` + Capacitor. Tests, cobertura, fronteras y tipos de tests **no** se ejecutan en CI: una regresión puede llegar a `main` con el APK en verde | **P2** |
| B8 | Suite | 85 workers aislados, ~885 ms de arranque cada uno; `isolate:false` ahorraría ~74 s | P3 |

**Limitación registrada:** esta pasada no ejecuta el APK ni el puente MT5, y no
levanta `klinario-saas/`. Los hallazgos de runtime nativo quedan fuera hasta la
pasada 2 de seguridad.

---

## 6. Formato de hallazgo

```
### [P?] Título corto
- Dónde: archivo:línea
- Qué rompe: fallo concreto en un escenario concreto
- Evidencia: comando + salida, o camino de código alcanzable
- Por qué importa: impacto en dinero/datos/acceso/arranque
- Arreglo propuesto: cambio mínimo; qué prueba lo cubre
- CWE/ASVS: si aplica
```

## 7. Orden de ejecución

1. ✅ Pasada 2 y 3 sobre Nivel A → mapa + contratos (sin tocar código).
2. ✅ Pasada 6 (dominio) sobre `journal`, `dock`, `coach`, `data` → 0 P1, 3 P2, 2 P3 (D6-1…D6-5).
2b. ✅ Pasada 4 (pruebas) sobre rutas críticas → 0 P1, 5 P2, 3 P3 (T4-1…T4-8).
3. ✅ Pasada 5 sobre `auth` + entitlement + CSV → 0 P1, 5 P2, 7 P3.
4. ✅ Pasada 7 sobre `chart`/replay → 0 P1, 2 P2, 2 P3 (R7-1…R7-4).
5. ✅ Pasada 8: verificación adversarial y cierre → `INFORME-2026-12-09-PASADA-8.md` + `REGRESSION.md` (0 P1, 17 P2 únicos, 23 P3).
6. Nivel B y C en barrido por lotes.
