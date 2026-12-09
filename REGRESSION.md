# REGRESSION.md — Ledger de regresión (Klinario Replay)

> Skill `module-regression`. Cada módulo con hallazgos P1/P2/P3 de la auditoría
> profunda (pasadas 1–8, `docs/auditoria/`) trae su comando de aceptación
> ejecutable. La evidencia es el **exit code**, no el texto de salida.
> Regla de propagación: al tocar un módulo, correr su comando **y** el de todo
> consumidor descendente listado en su fila. Todos los comandos se ejecutan
> desde `klinario-replay/`.

**Baseline fresca (pasada 8, 2026-12-09):**
`npx vitest run tests/pnl.test.ts tests/stats.test.ts tests/script-simular.test.ts tests/aggregate.test.ts tests/corporate.test.ts tests/dock-riesgo.test.ts`
→ 6 archivos, 58 tests, **exit 0**.

---

## Módulos con hallazgos y sus comandos de aceptación

| Módulo | Hallazgos | Comando de aceptación (desde `klinario-replay/`) | Consumidores descendentes a re-verificar |
|---|---|---|---|
| `src/shared/entitlement.ts` (+ `src/features/suscripcion/api.ts`) | B1, B2, B3, S5-4, S5-5, S5-6, B9, S3 | `npx vitest run tests/servidor-suscripcion.test.ts tests/suscripcion*.test.ts` + `npx tsc --noEmit` | `src/features/auth/view.ts` (logout), `src/features/chart/orchestrator.ts` (`permisos().coachVisible`/`replay`), `src/features/shell/orchestrator.ts`, gates de descarga/biblioteca/script |
| `src/features/dock/riesgo.ts` (+ vista del dock) | B6/T4-2/D6-2 | `npx vitest run tests/dock-riesgo.test.ts` (tras el arreglo: debe incluir aserción de riesgo resultante ≤ objetivo o aviso explícito) | `src/features/dock/view.ts` (panel de operaciones) |
| `src/data/aggregate.ts` | D6-1, T4-5 | `npx vitest run tests/aggregate.test.ts` (tras el arreglo: casos `1w` domingo→lunes, `1M` febrero y mes de 31; si se soporta `Nw`/`NM`, también `2w`/`3M`) | `src/data/sources/feed.ts` (history loader), chart (resample) |
| `src/data/sources/feed.ts` | D6-3 | `npx vitest run tests/aggregate.test.ts` + test del loader en `1M` contando minutos pedidos (a crear con el arreglo) | `src/features/chart/orchestrator.ts` (`setHistoryLoader`) |
| `src/data/corporate.ts` | D6-4 (P3) | `npx vitest run tests/corporate.test.ts` | `src/features/sources/import.ts:71` (único llamador) |
| `src/features/chart/orchestrator.ts` | B4, B5(P3), T4-3 | `npx vitest run tests/orquestador-chart.test.ts` + `npx tsc --noEmit` — **limitación:** mock total de la librería; la aceptación real exige además el test de integración nuevo (cargar→`replayFrom`→`replayStep`→fill) o E2E con navegador | `src/features/journal/` (fills, excursiones), `src/coach/` (pips/etiquetas/captura), `src/features/script/orchestrator.ts` (`chart.barras()`) |
| `src/data/sources/mt5.ts` + `src/data/parse.worker.ts` + `src/features/sources/import.ts` | S5-1, S5-2, T4-4 | `npx vitest run tests/importador.test.ts tests/csv.test.ts` (tras el arreglo de S5-2: `.csv.gz` de ceros → error legible sin cuelgue; tras S5-1: recargar → clave MT5 ausente de `localStorage`) | `src/features/sources/` (UI de importación), CSP en `index.html` (S5-10) |
| `src/platform/web-crypto.ts` | S5-3 | `npx vitest run tests/plataforma.test.ts` (tras S5-3(a): escribir por HTTPS tras haber escrito por HTTP → respaldo en claro borrado; verificar a mano en el escenario sin contexto seguro) | `src/auth/servidor.ts` (tokens), todo consumidor de `secureStorage` |
| `src/auth/servidor.ts` + `src/features/auth/` | S5-4, S5-7, S5-8, S5-9, S5-11 | `npx vitest run tests/auth-*.test.ts tests/servidor-suscripcion.test.ts` (tras S5-4: cerrar sesión → `permisos().replay === false` sin recargar) | `src/features/suscripcion/api.ts` (tokens), `src/auth/index.ts` (S1, muerto) |
| `src/coach/` | T4-6/D6-5, B8-parcial | `npx vitest run tests/coach*.test.ts` + grep: `grep -rn "Date.now" src/coach/estado.ts` debe quedar solo en el borde (`captura.ts`) tras el arreglo | `src/features/journal/orchestrator.ts` (`renderCoach`), panel del coach |
| `src/features/journal/` | R7-2, S5-12 | `npx vitest run tests/orquestador-diario.test.ts tests/stats.test.ts tests/pnl.test.ts` — **limitación:** aceptación de rendimiento de R7-2 exige medición en navegador (diario abierto + replay + dataset grande); en Node solo se verifica corrección | `src/script/simular.ts` (sin cambio de contrato), exportación PDF del coach |
| `src/script/simular.ts` | R7-4 (P3); verificado sin look-ahead | `npx vitest run tests/script-simular.test.ts` | `src/features/script/orchestrator.ts:75,90` |
| Raíz (build/CI) | B7(p.1), R7-1, B8(p.1) | `npm run check` (build + `typecheck:tests` + `test:coverage` + `fronteras`) — en CI debe correr lo mismo tras el arreglo de B7; presupuesto de bundle: JS inicial gzip ≤ baseline de pasada 7 (571,6 kB: 405.060 + 166.534 B) +5% | `.github/workflows/apk.yml` |
| Código muerto | S1, S2, S5-7, S5-9 | `npx tsc --noEmit` + `npx depcruise src --config .dependency-cruiser.cjs` (0 violaciones) + suite completa verde tras borrar `auth/index.ts` (si S1), `referidos/{auditoria,reintentos}.ts`, `identidad/panel.ts` (si S2), `auth/sesion.ts`/`biometric.ts`/`recuperacion.ts` (si se retiran S5-7/S5-8/S5-11) | tests que importan esos módulos (`panel-atestacion`, `referidos-auditoria`, `referidos-reintentos`): borrar o reescribir junto con el módulo |

---

## Reglas de uso del ledger

1. **Antes de tocar un módulo:** correr su comando, anotar el exit code. Si ya es ≠ 0, parar: el fallo no es tuyo.
2. **Después de tocarlo:** correr su comando y el de cada consumidor descendente de su fila. Exit ≠ 0 en cualquiera = regresión introducida; no se cierra el cambio.
3. **Comandos nuevos nacen con el arreglo**, no después: T4-1 (entitlement), T4-3 (chart real), T4-4 (importador real), test de riesgo resultante (B6), test de loader `1M` (D6-3), presupuesto de bundle (R7-1). Cada uno se añade a la fila de esta tabla en el mismo PR que el arreglo.
4. **Lo no ejecutable en Node se declara, no se simula:** R7-2 (navegador), T4-7 (dispositivo), B3 (APK), S5-3(b) (contexto seguro real). Su aceptación es manual/E2E y se anota aquí cuando se haga; hasta entonces la fila queda con la limitación escrita.
5. **Suite completa:** `npx vitest run` (85 archivos/1.056 tests en pasada 1; ~131 s). La corrida acotada del baseline no la sustituye para cierres grandes; se usa para iterar.

## Historial

| Fecha | Entrada | Exit codes |
|---|---|---|
| 2026-12-09 | Pasada 8: inventario + re-verificación fresca (B1, B6, D6-1, D6-3 ejecutados con `tsx`; resto por camino de código en disco) + baseline acotada | `tsx` verif.: 0 · vitest acotado (6 arch./58 tests): **0** |

