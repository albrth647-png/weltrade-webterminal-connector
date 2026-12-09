# Auditoría — Pasadas 2 y 3 (Nivel A)

**Fecha:** 2026-12-09
**Alcance:** mapa real de dependencias (pasada 2) y contratos/tipos (pasada 3) sobre
`journal`, `chart`, `coach`, `data`+`sources`, `auth`/`suscripcion`/entitlement y `dock`.
**Modo:** solo lectura. No se modificó código.
**Baseline:** `npm run check` en verde (0 violaciones de fronteras, typecheck limpio,
1.056 tests). Todos los hallazgos de abajo conviven con ese verde.

---

## A. Pasada 2 — Mapa real del sistema

Datos: 143 módulos, 241 aristas (`depcruise --output-type json`).

| Métrica | Resultado |
|---|---|
| Hubs (destino más importado) | `i18n/t.ts` (18), `data/db.ts` (10), `data/instruments.ts` (8), `platform/index.ts` (8), `shared/html.ts` (7) |
| Mayor fan-out | `app/orchestrator.ts` (17) — correcto: es el composition root |
| Ciclos | 0 |
| Violaciones de fronteras | 0 |

El grafo confirma la arquitectura declarada: los hubs son piezas puras de
infraestructura (i18n, db, instrumentos, plataforma), no features. `app/orchestrator.ts`
con 17 salidas es el único punto que conoce implementaciones, como se documenta.

### Hallazgos estructurales

**S1 · P3 · Barriles públicos muertos**
`src/auth/index.ts` no tiene un solo importador (`grep` sobre `src` y `tests`: cero).
`src/features/auth/view.ts:13-35` importa `../../auth/registro`, `../../auth/login`,
`../../auth/sesion` y `../../auth/servidor` directamente. El módulo declara una
superficie pública en `index.ts` que nadie usa: el consumidor está acoplado a 4 archivos
internos y cualquier refactor interno del core rompe la UI sin que el contrato avise.

**S2 · P3 · Módulos solo-prueba (muertos en la app)**
- `src/identidad/panel.ts`: 0 importadores en `src`; solo `tests/panel-atestacion.test.ts`.
- `src/referidos/auditoria.ts`: 0 importadores en `src`; solo `tests/referidos-auditoria.test.ts`.
- `src/referidos/reintentos.ts`: 0 importadores en `src`; solo `tests/referidos-reintentos.test.ts`.
- `src/script/tipos.ts`: 0 importadores (`src/script/*` no importa `./tipos`).

Están probados, y por eso la cobertura no los delata, pero no participan del producto.
`referidos/auditoria.ts` es el caso caro: valida la consistencia del libro de comisiones
y nunca se ejecuta en producción.

**S3 · P2 · Contradicciones README ↔ código (en módulos de Nivel A)**

| README afirma | El código hace | Evidencia |
|---|---|---|
| Root: "Hasta que se configure `VITE_KLINARIO_API`, el APK funciona con el almacenamiento local y **no consulta un servidor**" | En `PROD` usa un Worker **hardcodeado** (`klinario-saas.yurislay9.workers.dev`) aunque falte la variable; sin red ni caché → modo lectura | `features/suscripcion/api.ts:18-27` y `:186-190` |
| `script/README`: el acceso depende de `permisos().scriptVisible` | `scriptVisible` **no existe** en el tipo `Permisos` ni en el código | `shared/entitlement.ts:30-36`; `grep scriptVisible` → 0 resultados en `.ts` |
| `coach/README`: "la validación estadística exige **5** operaciones para concluir" | `MINIMO_OPERACIONES = 1`; el umbral de 5 es solo para `provisional` | `coach/coach.ts:41`, `:84-89` |
| `shared/README`: `computeStats` "vive en `journal/model.ts`" y a la vez aparece como dependencia de `shared` | Correcto el primero; el segundo párrafo se contradice con el primero | `shared/README.md` §Puntos de Integración (duplicado) |
| `features/auth/README`: `Permisos` tiene índice `[key: string]: boolean` | No lo tiene; añadir un permiso nuevo rompe el tipo | `shared/entitlement.ts:30-36` |

Estas no son erratas inocuas: las tres primeras describen garantías de seguridad o de
producto que el código no cumple, y la documentación es lo que un auditor futuro (o tú
en seis meses) va a creer.

---

## B. Pasada 3 — Contratos y tipos

### B1 · P2 — El gate de permisos ignora el entitlement por feature

`permisosDe()` reduce todo a dos estados: `lectura` o **todo abierto**.

```ts
// shared/entitlement.ts:56-63
export function permisosDe(derecho: Entitlement | null): Permisos {
  if (derecho === null || derecho.estado === 'lectura') { /* todo false */ }
  return { replay: true, descargar: true, exportar: true, coachVisible: true, lectura: false };
}
```

Pero el cliente remoto **sí** calcula permisos granulares:

```ts
// features/suscripcion/api.ts:115-124
puedeReplay: tiene('replay'),
puedeDescargar: tiene('export'),
puedeExportar: tiene('export'),
puedeImportar: tiene('import'),
coachVisible: tiene('coach'),
```

**Consecuencia concreta:** si el Worker devuelve un entitlement activo con
`features: []` (o sin `coach`), `desdeToken` deja los cinco booleanos en `false`, pero
`permisosDe` devuelve `coachVisible: true`. La app muestra y ejecuta coach, exportación,
descarga y replay. Toda revocación selectiva del servidor es decorativa; solo funciona
el apagado total (`estado: 'lectura'`). Ningún test lo detecta porque los tests de
`permisosDe` solo cubren `null` y `'lectura'`.

**Arreglo mínimo:** derivar `Permisos` de los booleanos del `Entitlement` (`replay:
derecho.puedeReplay`, etc.) y añadir un test con `estado: 'licencia'` + features vacías.

### B2 · P2 — `puedeDescargar` se calcula con la feature de exportación

```ts
// features/suscripcion/api.ts:120
puedeDescargar: tiene('export'),
```

Copia-pega: descargar datos de mercado y exportar el diario son acciones distintas y el
Worker emite `import`/`export`/`coach`/`replay`. Con el mapeo actual, quien tenga
`export` descarga históricos y quien tenga `import` no descarga nada. Combinado con B1
queda oculto hoy, pero se convierte en bug visible en cuanto se arregle B1.

### B3 · P2 — Primer arranque offline del APK queda bloqueado

`leerEntitlement()` solo devuelve `entitlementActivo()` en desarrollo. En producción:

- `BASE` cae al Worker hardcodeado si falta `VITE_KLINARIO_API`.
- Sin red → `leerCache()`; sin caché → `lecturaEntitlement()`.
- Con la caché de un token vencido → `lecturaEntitlement()`.

El README raíz vende lo contrario ("el replay y el diario siguen funcionando sin
conexión" / "no consulta un servidor"). Un usuario que instala el APK y lo abre sin red
la primera vez ve modo lectura, no la app. Evidencia: `api.ts:186-196` y `:166-184`.

**Decisión pendiente (no la tomo yo):** o el APK trae un entitlement de gracia firmado
para el primer arranque, o el README deja de prometer offline sin red.

### B4 · P2 — `pricePrecision: 2` y `type: 'forex'` hardcodeados en el gráfico

```ts
// features/chart/orchestrator.ts:102-108
const info: SymbolInfo = {
  symbol: record.symbol,
  description: record.symbol,
  type: 'forex',
  pricePrecision: 2,
  currency: spec.currency || 'USD',
  ...
};
widget.getChart().setSymbolInfo(info);
```

La ficha (`spec`) se calcula justo antes, pero no se usa para la precisión ni la clase.
Consecuencia: en un par JPY (tick 0,01) o en cripto con tick 0,00001, eje, etiquetas,
regla de pips y redondeo de precio se pintan con 2 decimales. No es cosmético: el
`tickSize` de la ficha y la precisión del gráfico discrepan, y las etiquetas de SL/TP
mienten sobre el precio real. Es reproducible con cualquier CSV de `USDJPY` o `BTCUSDT`.

**Arreglo:** derivar `pricePrecision` de `spec.tickSize` y `type` de `spec.assetClass`.

### B5 · P2 — `cargar()` desmonta el widget y después hace `await`

El comentario dice: *"A partir de aquí ya no hay nada falible: desmontar y crear es
síncrono"* (`chart/orchestrator.ts:91-92`). No es cierto: después de `desmontar()`
quedan tres awaits (`loadInstrument` antes, y luego `setTimeframe`, `instalarPipsMod`)
y `activar()`/`recargar()` no tienen guarda de concurrencia:

```ts
async function activar(symbol: string): Promise<boolean> {
  const record = await db.loadDataset(symbol);   // await 1
  ...
  if (!(await cargar(record))) { ... }           // await 2
  await db.setMeta('active', symbol);
  bus.emit('active:changed', { symbol });
}
```

Dos activaciones rápidas (doble clic en la biblioteca, o `instrument:changed` durante
una carga) intercalan dos `cargar`: la segunda `desmontar()` destruye el widget de la
primera, y los `await` pendientes de la primera escriben `barraPips`/`etiquetasPips` y
`markPrice` sobre el widget nuevo. Resultado posible: pips del activo A sobre el gráfico
del activo B, o `paper` huérfano emitiendo fills al diario.

**Arreglo:** token de generación (`let carga = 0; const mia = ++carga;` y abortar si
`mia !== carga` tras cada await), o una cola de un solo carril.

### B6 · P2 — `redondearLotes` puede arriesgar más de lo pedido, en silencio

```ts
// features/dock/riesgo.ts:44-48
export function redondearLotes(lotes: number, minimo = 0.01): number {
  if (!Number.isFinite(lotes) || lotes <= 0) return 0;
  const redondeado = Math.round(lotes * 100) / 100;
  return Math.max(minimo, redondeado);
}
```

El redondeo es al más cercano (puede subir o bajar), pero el `Math.max` **fuerza el
mínimo**. Si el riesgo pedido son 4 USD y el lote mínimo arriesga 10 USD, el panel
devuelve 0,01 lotes: arriesga 2,5× lo solicitado sin avisar. En un simulador es un
número mal; el panel lo presenta como "riesgo calculado". El README justifica "nunca
por debajo del mínimo", pero no advierte de que el mínimo puede exceder el riesgo.

**Decisión pendiente:** devolver `0` y avisar "el mínimo excede tu riesgo", o exponer el
riesgo real resultante junto al lote.

### B7 · P3 — Fugas de tipo: 9 en `src`, dos en rutas sensibles

| Dónde | Qué |
|---|---|
| `auth/servidor.ts:337`, `:372` | Doble cast de las opciones WebAuthn (`pubKey as unknown as PublicKeyCredentialCreationOptions`). Es el punto de seguridad más sensible del cliente y el tipo no verifica nada |
| `features/chart/captura.ts:40` | `registro as unknown as store.DrawingRecord`: el coach captura un dibujo con una forma y el store espera otra; el contrato se salta en vez de declararse |
| `platform/desktop-safestorage.ts:19-20` | `(window as any).desktopSecure` — frontera de plataforma, aceptable |
| `referidos/compartir.ts:25`, `shell/orchestrator.ts:151` | Acceso a `globalThis.Capacitor` con forma a mano — aceptable |
| `app/test-api.ts:51` | Solo test |

### B8 · P3 — Concentración de `!` (non-null) donde se indexan arrays

`coach/geometria.ts` 17, `script/simular.ts` 10, `coach/validar.ts` 10,
`script/indicadores.ts` 7, `data/sources/m1store.ts` 6, `data/sources/download.ts` 6.

No afirmo que crasheen: no verifiqué cada índice. Es una nota de riesgo, no un hallazgo:
son los módulos que reciben dibujos y CSV del usuario, y un `!` sobre un índice fuera de
rango es la forma típica de tumbar el panel del coach en producción. Requiere revisión
en la pasada 6.

### B9 · P3 — Gracia de 24 h en la expiración, no documentada

```ts
// features/suscripcion/api.ts:105
const activo = estado !== 'lectura' && seguro > Date.now() / 1000 - 86_400;
```

Un entitlement vencido sigue activo 24 h más. Es una decisión razonable (tolerancia de
relojes), pero nadie la documentó y el README dice que al vencer pasa a lectura.

### B10 · Verificado y correcto (para que no se re-audite)

- `event.positionId` **sí** coincide con `TradingPosition.id`: la librería emite
  `positionId: r.id` y `PaperExecutionAdapter` reporta `positions`, así que
  `journal.sincronizarPosiciones()` empareja y el riesgo/R no se pierden por diseño
  (si el adaptador dejara de emitir posiciones, R caería a `null` en silencio).
- `journal` usa un `tipoCambio(moneda)` local (no el `shared/pnl.tipoCambio(fxRate)`),
  que es lo correcto: devuelve `undefined` cuando falta la tasa y el diario lo cuenta
  en `sinCambio` en vez de fingir 1:1.
- El cast del `chart` en `cargar()` está protegido por `?? []` y límites de índice.

---

## C. Tabla resumen

| # | Banda | Módulo | Hallazgo |
|---|---|---|---|
| B1 | **P2** | entitlement | `permisosDe` ignora los flags granulares: revocación selectiva inoperante |
| B2 | **P2** | suscripción | `puedeDescargar` usa la feature `export` |
| B3 | **P2** | suscripción | Primer arranque offline en APK = modo lectura (contradice README) |
| B4 | **P2** | chart | `type: 'forex'` y `pricePrecision: 2` fijos: JPY/cripto mal formateados |
| B5 | **P2** | chart | `cargar/activar` sin guarda de concurrencia tras `desmontar()` |
| B6 | **P2** | dock | `redondearLotes` fuerza el mínimo y puede arriesgar más de lo pedido |
| S3 | **P2** | docs | 5 afirmaciones de README que el código no cumple |
| S1 | P3 | auth | Barril `src/auth/index.ts` muerto; consumidor acoplado a 4 internals |
| S2 | P3 | varios | 4 módulos solo-prueba, incluida la auditoría del libro de referidos |
| B7 | P3 | auth/chart | 9 casts de tipo; dos en rutas sensibles |
| B8 | P3 | coach/script | 17+10+10 `!` en módulos que procesan input del usuario |
| B9 | P3 | suscripción | 24 h de gracia no documentada |

**Sin P1.** No encontré un fallo que rompa hoy el camino normal del usuario con la
configuración actual (sin backend, dev). B1 y B3 sí lo serían al activar el modelo SaaS
en producción, y por eso van como P2 altos.

---

## D. Qué no cubre esta pasada

- No ejecuté el APK ni el puente MT5.
- No verifiqué la corrección matemática de P&L, drawdown y agregación: es la pasada 6.
- No revisé CSV/zip-bomb ni XSS: pasada 5.
- Rendimiento del replay: pasada 7.
