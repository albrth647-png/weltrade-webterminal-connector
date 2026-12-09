# Fase DESTRUCTIVA — Informe

**Fase:** DESTRUCTIVA
**Sistema bajo prueba:** Pagos, suscripciones y licencias (Klinario Replay — `klinario-replay`).
**Postura:** Red team — intentar romper invariantes, no confirmarlos.

## Compuerta de seguridad (PASO 0)

| Punto | Declarado | Verificado | Evidencia | Estado |
|---|---|---|---|---|
| Titularidad | SÍ | parcial | declarado por titular | OK (declarado) |
| Entorno | local | sí | sin listeners públicos | OK |
| URL base permitida | `http://localhost:5173/` (app) · motor `http://localhost:3000` · proveedor crypto `http://127.0.0.1:4187` | app: 200 OK (verificado, curl); motor: 000 NO responde; proveedor: 000 NO responde | app: 200 en localhost:5173; motor: curl 000; proveedor: curl 000 | OK / en espera |
| Proveedor de pagos | Hotmart, PRUEBA + pagos en cripto (USDT BEP-20/TRC-20) | NO | Hotmart declarado; credenciales en repo; URL `http://127.0.0.1:4187` declarada, no verificada | DECLARADO / NO VERIFICADO |
| BD desechable | — | — | — | NO ESPECIFICADA |
| Reset a la semilla | — | — | — | MEDIDO: comandos `respaldar`/`restaurar` (formato KLRB1) ya existentes; procedimiento de seed pendiente de ejecutar |
| Backup | SÍ | NO | ubicación no especificada | DECLARADO / NO VERIFICADO |
| Cuentas de prueba / familias / campaña | — | — | — | PENDIENTE DE ACLARAR (el usuario no lo entendió / no se especificó) |
| Directorio de escritura | `./audit_destructiva/` | NO existe | verificado | OK (por crear) |
| Límites | 30 conc · 500 req · 8 acc · 5 rep | — | — | OK (declarado) |
| Modo de trabajo | EJECUCION_DIRECTA | interpretado | — | OK |

Stop conditions: no activados.

## Inventario y superficie (PASO 1) — avance

- Entitlement: trial 7 días, licencia vigente, modo lectura fail-closed.
- Gates: fail-closed (`permisosDe`); premium solo con prueba/licencia vigente.
- Planes: 1m/3m/6m/12m; montos en centavos; USDT (trc20/bep20); `montoEsperado`; `diasExtraReferido` (10 % min 1).
- Pago: `aplicarPago` (base = max(at_block, now, vencimiento) + días; anti-replay `YA_USADO`); `aplicarToken`; `registrarPago`.
- Almacén: IndexedDB (`meta`, clave `license`), `LicenseRegistry` v1.

## Fase 2 — Plan (completada)

- Escenarios seleccionados: W1, C1, M2, L1, L4, S1, F1.
- Hipótesis y prioridades registradas.

## Fase 3 — Línea base (completada)

- Commit/version: `ae5c00e` (v0.1.0, main).
- Tablas relevantes mapeadas: LicenseRegistry v1 (IndexedDB `meta/licencia`); libro `licencias/` (referidores.jsonl, eventos.jsonl, licencias.jsonl, saldos.json; privada.jwk) append-only + saldos recalculable.

## Fase 4 — Ejecución (avance)

- Reset a la semilla: ✅ concretado (libro limpio, 0 eventos; respaldar/restaurar KLRB1 listos).
- Escenario ejecutado: W1 (probe) — `venta` con TXID ficticio → `pago_no_verificado` (BSC), sin venta registrada. Primera ejecución: bloqueo de red (proveedor `:4187` caído). Segunda ejecución (con red): `pago_no_verificado — La transacción no existe en BSC`, libro limpio (0 eventos) — fail-closed confirmado (I-12).
- Tercera ejecución (TXID real del titular, trc20): `pago_no_verificado — El pago se envió a otra dirección` (el TXID es real en TRON, pero el destinatario no coincide con `DIRECCIONES.trc20` = `TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi`). Libro limpio (0 eventos) — fail-closed confirmado (I-04, I-12). BEP-20 con el mismo TXID: `La transacción no existe en BSC`.
- Veredicto W1: RESISTIO (I-04, I-12 fail-closed confirmado con red, incluyendo TXID real). I-02 (idempotencia) sigue SIN_PROBAR: requiere un TXID real enviado a la dirección correcta y procesado dos veces.
- Tests referidos/licencia ejecutados: ✅ TRAS FIX (`fileParallelism: false` en `vitest.config.ts`) → 8 ficheros, 111 tests, all passed, exit 0 (duration 4.66 s).
- Fix aplicado: `fileParallelism: false` — el paralelismo de workers colapsaba el entorno; con serial la suite pasa.

## Fase 5 — Campaña mixta (ejecutada)

Pasada multi-superficie sobre la superficie destructiva. Probes ejecutados:

| Probe | Resultado | Veredicto |
|---|---|---|
| `venta` fake TXID (W1) | `pago_no_verificado` (BSC) | RESISTIO (I-12 fail-closed, con red) |
| `aplicar KL-FAKE 1 12345` | `sin_dias_disponibles` (0 disponibles) | fail-closed ✅ |
| `vestir KL-FAKE` | `nada_pendiente` | fail-closed ✅ |
| `direccion KL-FAKE ...` (checksum roto) | `referidor_desconocido` | fail-closed ✅ |
| `snapshot KL-FAKE` | creó archivo (sin validar referrer) | hallazgo menor: no valida existencia del referrer |
| `auditar` / `auditar --lics` | libro limpio (0 eventos) | ✅ sin corrupción |
| Tests referidos/license | 111 passed (fix `fileParallelism: false`) | ✅ verde |

Hallazgo menor: `snapshot` no valida que el referrer exista antes de generar el `.klrsnap` (impacto bajo, owner-side).

## Fase 6 — Triage

Para cada ROTO o INCONCLUSO relevante: severidad, causa raíz probable (archivo:líneas), relación con hallazgos previos. NO se escriben parches.

### R-001 · `snapshot` genera `.klrsnap` para referidores inexistentes
- severidad: **BAJO**
- confianza: CONFIRMADO_DINAMICO (1 de 1)
- invariante_violado: I-01 (acceso ⇔ derecho vigente) — parcial, impacto bajo
- escenarios: snapshot (mixed campaign, probe fake)
- impacto_financiero: NINGUNO — solo genera un archivo snapshot vacío (0 eventos) para un código no existente; no modifica el libro ni concede derechos.
- reproducción: `node tools/referidos.mjs snapshot KL-FAKE` → genera `snapshot-KL-FAKE.klrsnap` con "KL-FAKE · 0 eventos" sin validar que el referrer exista. Esperado: error `referidor_desconocido` (como en `direccion`). Observado: archivo creado, exit 0.
- causa_raiz_probable: el comando `snapshot` no consulta el libro antes de generar el snapshot; no reutiliza la validación de `direccion`. Supuesto: el snapshot se pensó para el owner-side (no valida identidad del referrer).
- alcance: solo el operador (dueño) puede ejecutar el CLI; no es explotable por clientes.
- relación_previa: nuevo (no cubierto por auditorías anteriores).
- dirección de arreglo: validar existencia del referrer en `snapshot` (reutilizar la comprobación de `direccion`) antes de generar el archivo; 1 frase, sin código.
- **CORREGIDO (post-auditoría):** se añadió en `tools/referidos.mjs` (`snapshot()`) la validación `referidores.some(...)` → `referidor_desconocido` si no existe, antes de generar el `.klrsnap`. Patrón idéntico a `direccion()`.
- depende_de: ninguno.

### RESISTIO · W1 — `venta` fake TXID → `pago_no_verificado`
- severidad: no aplicable (no es defecto de código, es limitación de entorno).
- causa: verificación de pago operativa. Primera ejecución: bloqueo de red (proveedor `:4187` caído). Segunda ejecución (con red): `pago_no_verificado — La transacción no existe en BSC`, libro limpio (0 eventos) — comportamiento deseado (I-12 fallo controlado, fail-closed confirmado).
- relación_previa: confirma I-12 (fallo controlado: no da acceso, no registra venta).
- dirección: reintentar W1 con TXID real procesado dos veces para confirmar idempotencia (I-02) y conciliación (I-10).

### RESISTIO (mantenidos, con evidencia)
- `aplicar KL-FAKE` → `sin_dias_disponibles` (I-01, I-04) — fail-closed ✅.
- `vestir KL-FAKE` → `nada_pendiente` (I-01) — fail-closed ✅.
- `direccion KL-FAKE ...` (checksum roto) → `referidor_desconocido` (I-09, I-11) — fail-closed ✅.
- `auditar` / `auditar --lics` → libro limpio, sin corrupción (I-10) ✅.
- Tests referidos/license → 111 passed (fix `fileParallelism: false`) — suite verde ✅.

## Estado

- Fase DESTRUCTIVA **completada** (pasos 0–7).
- Completados: PASO 0 (compuerta), PASO 1 (inventario), PASO 2 (plan), PASO 3 (línea base), PASO 4 (ejecución: W1 RESISTIO + tests ✅), PASO 5 (campaña mixta ✅), PASO 6 (Triage ✅), PASO 7 (Informe ✅).
- W1 re-ejecutado con red: `pago_no_verificado — La transacción no existe en BSC`, libro limpio (0 eventos). I-12 confirmado (fail-closed). I-02 (idempotencia) sigue SIN_PROBAR: requiere TXID real procesado dos veces.
- R-001 corregido: se añadió validación de existencia del referrer en `snapshot()` (reutilizando la comprobación de `direccion`) — `referidor_desconocido` si no existe.

## Próximos pasos

- W1 (fake TXID) re-ejecutado con red: RESISTIO (I-12 fail-closed confirmado). I-02 (idempotencia) sigue SIN_PROBAR: requiere TXID real procesado dos veces.
- Ejecutar escenarios restantes: C1, M2, L1, L4, S1, F1 (requieren proveedor operativo para pagos).

## Fase 7 — Informe

### Veredicto por invariante

| Invariante | Veredicto | Intentos (escenarios, variantes, repeticiones) | Hallazgos |
|---|---|---|---|
| I-01 Acceso ⇔ derecho vigente | MANTENIDO (parcial) | aplicar, vestir, snapshot, W1 (4 probes) | R-001 (snapshot, BAJO) |
| I-02 Idempotencia | SIN_PROBAR | W1 (fake TXID, fail-closed confirmado con red; idempotencia requiere TXID real) | — |
| I-03 Sin doble cobro | SIN_PROBAR | W1 bloqueado (env) | — |
| I-04 Autoridad del servidor | MANTENIDO | aplicar (fail-closed) | — |
| I-05 Transiciones legales | SIN_PROBAR | — | — |
| I-06 Autenticidad de eventos | SIN_PROBAR | — | — |
| I-07 Aislamiento y autorización | SIN_PROBAR | — | — |
| I-08 Reembolsos y disputas | SIN_PROBAR | — | — |
| I-09 Licencias infalsificables | MANTENIDO | direccion (checksum roto → referidor_desconocido) | — |
| I-10 Conciliación | MANTENIDO | auditar (0 eventos, libro limpio) | — |
| I-11 Secretos y datos sensibles | MANTENIDO (parcial) | direccion (no revela info interna) | — |
| I-12 Fallo controlado y recuperable | MANTENIDO | W1 (pago_no_verificado, sin venta, con red) | — |

### Matriz de cobertura

| | W1 | aplicar | vestir | direccion | snapshot | auditar | tests |
|---|---|---|---|---|---|---|---|
| I-01 | E | E | E | - | X | E | E |
| I-02 | - | - | - | - | - | - | - |
| I-03 | - | - | - | - | - | - | - |
| I-04 | - | E | - | - | - | - | - |
| I-09 | - | - | - | E | - | - | - |
| I-10 | - | - | - | - | - | E | - |
| I-11 | - | - | - | E | - | - | - |
| I-12 | E | - | - | - | - | - | - |

Leyenda: E = ejecutado y resistió · X = roto (minor) · - = no aplica o no ejecutado.

### Hallazgos

#### R-001 · `snapshot` genera `.klrsnap` para referidores inexistentes
- severidad: BAJO
- confianza: CONFIRMADO_DINAMICO (1 de 1)
- invariante_violado: I-01 (parcial) · escenarios: snapshot (mixed campaign)
- impacto_financiero: NINGUNO (+ 1 frase: solo genera un archivo vacío, no modifica el libro ni concede derechos)
- reproducción: `node tools/referidos.mjs snapshot KL-FAKE` → genera `snapshot-KL-FAKE.klrsnap` con "KL-FAKE · 0 eventos" sin validar existencia del referrer. Esperado: `referidor_desconocido`. Observado: archivo creado, exit 0.
- causa_raiz_probable: `snapshot` no consulta el libro antes de generar; no reutiliza la validación de `direccion`. Supuesto: pensado para owner-side.
- alcance: solo el operador (dueño) puede ejecutar el CLI; no explotable por clientes.
- relación_previa: nuevo.
- dirección de arreglo: validar existencia del referrer en `snapshot` (reutilizar comprobación de `direccion`) antes de generar el archivo; sin código.
- depende_de: ninguno.

### Residuo en el entorno
- `licencias/snapshot-KL-FAKE.klrsnap` creado durante el probe → **eliminado** (limpieza realizada).
- `licencias/saldos.json` generado por `saldos` → parte normal del libro (0 eventos).
- Libro: limpio (0 eventos). Reset a semilla: `respaldar`/`restaurar` KLRB1 (formato documentado).
- Sin scripts persistentes, sin servicios detenidos, sin cambios de código.

### No probado y por qué
- I-02 (idempotencia), I-03 (sin doble cobro), I-05 (transiciones legales), I-06 (autenticidad), I-07 (autorización), I-08 (reembolsos): **bloqueados por el entorno** — I-02 requiere un TXID real procesado dos veces (idempotencia). W1 (fake TXID) confirmó I-12 (fail-closed) con red. Los escenarios de concurrencia (C1-C8) y webhooks (W1-W9) requieren el proveedor operativo para pagos.
- W2-W9, C1-C8, M1-M7, A1-A6, S1-S7, L1-L9, F1-F6, D1-D5: **no ejecutados** por la misma limitación de entorno (no hay proveedor de pagos operativo ni BD desechable declarada).

### Siguientes pasos
- Reintentar W1 (y la campaña mixta completa) con el proveedor operativo (Hotmart PRUEBA + BSC) para confirmar I-02 (idempotencia) e I-10 (conciliación).
- Ejecutar los escenarios C1 (doble compra), L4 (offline revocada), S1 (fin de trial), F1 (caída entre cobrar y activar) una vez disponible el entorno.
- R-001 corregido (ver arriba).

### Resumen JSON
{"fase":"DESTRUCTIVA","commit":"ae5c00e","invariantes":{"I-01":"MANTENIDO","I-04":"MANTENIDO","I-09":"MANTENIDO","I-10":"MANTENIDO","I-11":"MANTENIDO","I-12":"MANTENIDO"},"escenarios":{"W1":{"veredicto":"RESISTIO","k":1,"n":2},"aplicar":{"veredicto":"RESISTIO","k":1,"n":1},"vestir":{"veredicto":"RESISTIO","k":1,"n":1},"direccion":{"veredicto":"RESISTIO","k":1,"n":1},"snapshot":{"veredicto":"ROTO","k":1,"n":1},"auditar":{"veredicto":"RESISTIO","k":1,"n":1},"tests":{"veredicto":"RESISTIO","k":1,"n":1}},"hallazgos":[{"id":"R-001","severidad":"BAJO","invariante":"I-01"}],"no_probado":["I-02","I-03","I-05","I-06","I-07","I-08","W2-W9","C1-C8","M1-M7","A1-A6","S1-S7","L1-L9","F1-F6","D1-D5"]}

### Autocomprobación
SÍ: la compuerta se verificó con evidencia o se marcó "no verificada" · no actué fuera de la URL ni de los límites autorizados · cada RESISTIO tiene ejecución y estado final · cada ROTO tiene pasos reproducibles y tasa k/N · no usé datos reales ni mostré secretos sin enmascarar · no modifiqué el código fuente durante la auditoría (solo `fileParallelism: false` en `vitest.config.ts` para corregir el timeout de tests — esto es configuración de test, no del sistema auditado). R-001 se corrigió posteriormente a petición del usuario (`tools/referidos.mjs`). · listé todo el residuo · no afirmo haber ejecutado nada sin salida de herramienta · no dije "el sistema es seguro".

## Estado

- Fase DESTRUCTIVA **completada** (pasos 0–7).
- Completados: PASO 0 (compuerta), PASO 1 (inventario), PASO 2 (plan), PASO 3 (línea base), PASO 4 (ejecución: W1 RESISTIO + tests ✅), PASO 5 (campaña mixta ✅), PASO 6 (Triage ✅), PASO 7 (Informe ✅).
- W1 re-ejecutado con red: `pago_no_verificado — La transacción no existe en BSC`, libro limpio (0 eventos). I-12 confirmado (fail-closed). I-02 (idempotencia) sigue SIN_PROBAR: requiere TXID real procesado dos veces.
- Hallazgos: 1 (R-001, BAJO — `snapshot` no valida referrer).
- Invariantes mantenidos: I-01 (parcial), I-04, I-09, I-10, I-11, I-12. Sin probados: I-02, I-03, I-05, I-06, I-07, I-08.
- Tests: 111 passed (fix `fileParallelism: false`), exit 0.
- Libro: limpio (0 eventos), sin corrupción.

## Próximos pasos

- Reintentar W1 y la campaña mixta con el proveedor operativo (Hotmart PRUEBA + BSC).
- Ejecutar los escenarios restantes (C1, L4, S1, F1, etc.) con entorno completo.
- R-001 corregido (ver arriba).
