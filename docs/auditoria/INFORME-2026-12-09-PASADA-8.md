# Auditoría profunda — Informe final (Pasada 8: verificación adversarial y cierre)

**Fecha:** 2026-12-09 · **Proyecto:** `klinario-replay/` · **Modo:** solo lectura salvo este informe, `REGRESSION.md` y la actualización del plan. Sin código de producción modificado, sin commits.
**Skills:** `santa-method` (doble revisión B/C, Patrón B sin subagentes: revisión secuencial aislada con la misma rúbrica), `module-regression` (ledger de regresión con exit codes como evidencia), `writing-guidelines` (prosa revisada contra las guidelines frescas: activa → pasiva solo si necesaria, sin relleno).
**Plan:** `docs/auditoria/PLAN-AUDITORIA-PROFUNDA.md`. Cada hallazgo P1/P2 de las pasadas 1–7 se somete a dos preguntas: (B) ¿es reproducible hoy y la evidencia sostiene la severidad? (C) ¿el arreglo propuesto rompe otra cosa / qué rompe arreglarlo?

---

## 1. Resumen ejecutivo

- **0 P1 en toda la auditoría.** Ningún fallo rompe hoy el camino normal del usuario con la configuración actual.
- **P2 únicos (defectos distintos) tras fusionar duplicados entre pasadas: 17.** (Las pasadas 1–7 nombran 23 entradas P2; 4 son la misma raíz que otra pasada ya reportó, y 2 más bajan a P3 en esta pasada. Ver §3 para el conteo exacto.)
- **P3: 22 entradas nominales (21 únicas), revisadas por inventario y re-verificación documental; no se someten a doble revisión (el plan reserva la rúbrica a P1/P2). Tras esta pasada quedan 23 P3 únicos vigentes** (21 + B5 y T4-5 reclasificados).
- Tras la re-verificación adversarial de esta pasada: **B5 (chart, concurrencia) baja P2→P3** (existe guarda `sigueVivo` para el único await post-desmonte real, `setTimeframe` va en try/catch y los awaits falibles van antes de `desmontar()`; el riesgo residual es de cobertura —T4-3—, no de defecto demostrado) y **S2 se corrige** (`script/tipos.ts` sí tiene importadores; los otros tres módulos siguen muertos). Ningún P2 se descarta: todos los demás se reproducen en disco o ejecutando en esta pasada.
- **Baseline del ledger (corrida fresca esta pasada):** `npx vitest run tests/pnl.test.ts tests/stats.test.ts tests/script-simular.test.ts tests/aggregate.test.ts tests/corporate.test.ts tests/dock-riesgo.test.ts` → **6 archivos, 58 tests, exit 0** (~7 s). Es la baseline ejecutable de `REGRESSION.md`.

Tres defectos merecen decisión antes que cualquier otro arreglo, porque arreglar uno destapa el siguiente:

1. **`permisosDe` ignora flags y expiración (B1)** — la revocación selectiva del servidor no surte efecto. Arreglarlo destapa **B2** (`puedeDescargar` usa `export`).
2. **Sobre-riesgo por mínimo de lotaje (B6/T4-2/D6-2)** — +150% ejecutado ($10 buscado → $25 real con stop de 250 pips). Es dinero mal arriesgado en el caso habitual, silencioso.
3. **Entrada de contraseña MT5 en claro (S5-1)** — credenciales de bróker reales persistidas en `localStorage` y enviadas a una URL editable sin validar.

---

## 2. Veredictos por hallazgo P2 (doble revisión B/C)

### Grupo entitlement / suscripción

| # | Hallazgo | B: ¿reproducible / severidad? | C: ¿el arreglo rompe otra cosa? | Veredicto |
|---|---|---|---|---|
| **B1** | `permisosDe` devuelve todo `true` salvo `null`/`lectura`; ignora `puede*` y `expiresAt` (`src/shared/entitlement.ts:56-61`). Ejecutado esta pasada: `permisosDe({...activo, todos flags false})` → todo `true`; `permisosDe({...activo, expiresAt:2000})` → todo `true`. | Sí, ejecutado. P2 correcto: es un bypass de acceso, pero hoy el Worker no emite derechos parciales conocidos y el enforcement es cliente (disuasión, no barrera). No P1 porque no hay camino normal que lo explote sin backend emitiendo parciales. | Arreglarlo es el arreglo de mayor radio: `permisos().*` se consume en chart (`coachVisible`, `replay`), shell, library, script y dock. Debe ir junto con **B2** (destapa el mapeo `export`) y con un test de caracterización previo (T4-1). Sin ese test, un `false` mal mapeado cierra funciones legítimas en silencio. | **Mantener P2.** Fix ordenado: test primero (flags false + expirado), luego `permisosDe` derivado de los booleanos, luego B2. |
| **B2** | `puedeDescargar: tiene('export')` (`src/features/suscripcion/api.ts:107`). Confirmado en disco esta pasada (líneas 106–108). | Sí, en código. Hoy queda enmascarado por B1; al arreglar B1 se vuelve bug visible (descarga atada a exportar; `import` no descarga nada). | El arreglo es de una línea, pero **depende de B1**: tocarlo antes no cambia nada observable. Riesgo: si el Worker no emite una feature `download` distinta, el arreglo correcto puede ser renombrar la feature emitida, no solo el mapeo cliente. Verificar contra `klinario-saas/` (fuera de alcance) antes de fijar el mapeo. | **Mantener P2**, condicionado a B1 y a confirmar el catálogo de features del Worker. |
| **B3** | Primer arranque offline del APK → modo lectura, contra lo que promete el README raíz. Confirmado: `BASE` cae al Worker hardcodeado en PROD (`api.ts:20-27` aprox.), sin red → `leerCache()`, sin caché → `lecturaEntitlement()` (`api.ts:166-188`). | Sí, por lectura de camino alcanzable (no ejecutable sin APK/dispositivo). P2 correcto como contradicción producto/seguridad: fail-closed es seguro pero rompe la promesa offline. | Dos salidas excluyentes: (a) gracia firmada para primer arranque, o (b) corregir el README. (a) toca el modelo de confianza (un token de gracia falsificable en cliente es inútil); (b) es gratis pero cambia la propuesta. Es **decisión de producto**, no de código. | **Mantener P2** como decisión pendiente, no como bug a "arreglar" sin dueño. |
| **S3** | 5 afirmaciones de README que el código no cumple (offline sin servidor, `scriptVisible`, coach "5 operaciones", `shared/README` duplicado, `Permisos` con índice). Re-verificadas esta pasada: `scriptVisible` = 0 en `.ts` (solo el README, `src/script/README.md:153`); `MINIMO_OPERACIONES = 1` en `src/coach/coach.ts:41` (y `inferir.ts:37`; el 5 vive solo en `intencion.ts:19` como `PROVISIONAL`); `Permisos` sin índice (`entitlement.ts:30-36`). | Sí, las tres primeras describen garantías que el código no da. | Ningún riesgo técnico: corregir docs. El riesgo real es el inverso: quien arregle B1/B3 debe actualizar estos textos a la vez o la contradicción se repone. | **Mantener P2** (docs engañosas en garantías de seguridad/producto). Fix barato, hacer con B1/B3. |
| **S5-4** | "Cerrar sesión" conserva tokens y no refresca el derecho (`src/auth/servidor.ts:57-59` `cerrarSesionSuave` solo marca `auth:sesion_cerrada`; `src/features/auth/view.ts:67-70` y `:616` lo invocan; `borrarTokens` `:44-52` no toca el caché de entitlement). Confirmado en disco esta pasada. | Sí, por camino de código. Tras cerrar sesión, permisos siguen abiertos en la sesión actual y la caché sigue siendo válida al reabrir. P2 correcto: cesión de acceso en dispositivo compartido, no robo remoto. | El arreglo (logout real que revoque refresh + borrar `klinario_entitlement_cache` + `refrescar()`) puede **romper el re-login sin código** que `cerrarSesionSuave` protege a propósito (comentario en `servidor.ts:53-56`: revocar el refresh obligaría a pedir código al reentrar). Decisión: ¿"cerrar sesión" es cerrar la cuenta en el dispositivo o solo ocultar el panel? Debe separarse en dos acciones ("cerrar sesión" vs "cerrar y olvidar") o el arreglo sorprende al usuario legítimo. | **Mantener P2**, con la salvedad de diseño anotada. Probar: cerrar sesión → `permisos().replay === false` sin recargar. |
| **S5-5** | La expiración no se evalúa durante la sesión (`permisosDe` ignora `expiresAt`; sin `setInterval` periódico — confirmado: único `setInterval` en features es el cooldown OTP, `view.ts:315`). | Sí. Fuga de licencia por dejar la pestaña abierta; por el camino normal, no por ataque. | Se fusiona con **B1**: si `permisosDe` respeta `expiresAt`, la mitad del arreglo (evaluar al usar cada gate) ya está. Un temporizador al vencimiento es opcional si cada gate reevalúa. Arreglar S5-5 sin B1 no cierra nada. | **Mantener P2, fusionado en el fix de B1** (un solo cambio + un solo test cubren B1+T4-1+S5-5). |
| **S5-6** *(rebajado a nota en pasada 5)* | `expiresAt`/`estado` desde el cuerpo HTTP por encima del JWT (`api.ts:87-88`, confirmado en disco esta pasada). | Reproducido en código, pero exige editar `localStorage` y un token sin `exp`. La pasada 5 ya lo dejó P3: **se mantiene P3**, no P2. Se lista aquí solo porque comparte arreglo con B1 (derivar solo del JWT verificado). | Incluirlo en el fix de B1 es gratis; hacerlo por separado no vale el churn. | **P3 confirmado.** En el mismo PR que B1. |

### Grupo dinero / datos de mercado

| # | Hallazgo | B | C | Veredicto |
|---|---|---|---|---|
| **B6 / T4-2 / D6-2** | `redondearLotes` fuerza el mínimo 0,01 y puede arriesgar más de lo pedido (`src/features/dock/riesgo.ts:42-45`). **Ejecutado esta pasada:** buscado $10, stop 250 pips (contrato 100k) → crudos 0,004 → redondeados 0,01 → riesgo real $25 (+150%). Tres pasadas, una raíz. | Sí, ejecutado dos veces (pasadas 6 y 8). Es el P2 de dinero más sólido: caso habitual (riesgo pequeño + stop ancho), silencioso, y el test actual `tests/dock-riesgo.test.ts:21` consagra el comportamiento (lo afirma como especificación). | El arreglo exige **decidir política**: (a) bloquear/avisar si el mínimo excede el objetivo, o (b) mostrar el riesgo real resultante junto al lote. (a) puede bloquear operaciones legítimas en activos con mínimo alto; sin aviso ((b) sola) el usuario sigue arriesgando de más pero informado. Consumidor: `src/features/dock/view.ts` (panel). El test que consagra el mínimo hay que reescribirlo como caracterización de deuda antes de tocar el código, o protestará contra el arreglo. | **Mantener P2 fusionado** (una raíz, un fix, un test). No P1: es simulador y el exceso es visible en el panel si se mira; pero "visible si se mira" no es aviso. |
| **D6-1** | Buckets `2w` caen en jueves y `3M`/`6M` ignoran el multiplicador (`src/data/aggregate.ts:49-62`). **Ejecutado esta pasada:** `inicioDeBucket(2024-01-08,'2w')` → 2024-01-04 (jueves); `inicioDeBucket(2024-05-20,'3M')` → 2024-05-01 (debería ser 2024-04-01); `1w` domingo → 2024-01-01 correcto. | Sí, ejecutado. Latente hoy: la UI solo ofrece `1w`/`1M` (`src/shared/timeframe.ts:24-25,45-46`) y no hay literales `'2w'`/`'3M'` en `src/` (grep = 0 esta pasada). P2 y no P1 por inalcanzable en el camino normal; pero es capacidad pública rota: el primer uso futuro (o un `tf` persistido/restaurado — `chart/orchestrator.ts` restaura `tfGuardada` "aunque la barra no la ofrezca", `:159-167`) la vuelve visible. | Dos arreglos válidos y excluyentes en lo contractual: corregir el anclaje (semana: anclar al lunes antes de dividir por n; mes: `floor(month/n)*n`) **o** rechazar `n>1` en `partes()`. Corregir sin decidir el contrato deja la puerta abierta a `4w`/`12M` igual de rotos en el borde. Recomendado: corregir + test de domingo→lunes en `2w`, febrero en `3M`, mayo→abril. | **Mantener P2.** |
| **D6-3** | En `1M`, el history loader pide minutos de `1d` (~1/30 de la historia necesaria): `minutosDe('1M') = null` → `feed.ts:161` usa `?? 1440`. Confirmado en disco esta pasada (`feed.ts:161`, `aggregate.ts:40`, `timeframe.ts:25` con 43_200 sin consumidor). | Sí, por camino de código + ejecución de `minutosDe`. Impacto acotado: historia mensual cortada solo en descarga/scroll; las velas devueltas son correctas, faltan meses. P2 correcto (dato incompleto en borde visible, sin error). | Usar 43_200 como cota de petición sin usarla para bucketear (el bucket mensual ya es correcto). Riesgo menor: pedir 30× más velas M1 al entrar en `1M` puede golpear límites del feed; hay que acotar por días del mes visible, no por constante. Test: loader en `1M` contando minutos pedidos. | **Mantener P2.** |
| **B4** | `type: 'forex'` y `pricePrecision: 2` hardcodeados (`src/features/chart/orchestrator.ts:102-108`). Confirmado en disco esta pasada (`:105-106`; la ficha `spec` se calcula en `:88-92` y no se usa para precisión ni clase). | Sí, en código. Reproducible con cualquier CSV JPY/cripto: eje y etiquetas con 2 decimales discrepan del `tickSize` de la ficha. Impacto: precio mal formateado (correctitud visual/de lectura), no dinero mal calculado. P2 correcto, en la frontera alta de P3. | Arreglo barato y localizado (derivar de `spec.tickSize`/`spec.assetClass`), pero **toca lo más frágil del repo**: el chart no tiene test de integración real (T4-3). Un cambio aquí sin red puede romper el formateo en forex, que es el caso normal actual. Exige como mínimo la verificación manual/E2E de un par JPY y uno de cripto. | **Mantener P2**, con verificación E2E obligatoria en el arreglo. |

### Grupo chart / replay

| # | Hallazgo | B | C | Veredicto |
|---|---|---|---|---|
| **B5** | `cargar()` desmonta el widget y después hace `await`; sin guarda de concurrencia (`chart/orchestrator.ts:82,378`). La pasada 3 afirmó que el comentario "ya no hay nada falible" (:91-92) es falso por los awaits posteriores. **Re-verificado en disco esta pasada:** los awaits falibles (`loadInstrument`, `saveInstrument`, `getMeta`) van **antes** de `desmontar()` (`:86-95`); tras desmontar quedan `setTimeframe` (envuelto en try/catch, `:164`) e `instalarPipsMod`, y este último **sí tiene guarda**: `sigueVivo` compara `widget === actual` (`:174-176`). `activar()` no tiene token de generación, es cierto, pero el daño concreto que la pasada 3 temía («pips del activo A sobre el gráfico B») está precisamente cubierto por `sigueVivo`; el resto de awaits post-desmonte escribe sobre variables de módulo (`bars`, `markPrice`) que una segunda carga sobrescribe, sin crash evidente. | **No sostenido como P2.** La evidencia de esta pasada contradice la premisa central ("nada falible tras desmontar" es falso → peligro). Lo que queda es riesgo de concurrencia teórico sin manifestación concreta demostrada, en una ruta sin test real (T4-3). | El arreglo (token de generación) es barato en riesgo, pero sin un caso que lo reproduzca sería defensa preventiva. Sí merece hacerse junto con T4-3 (test de integración), no como fix aislado urgente. | **Baja a P3.** Fusionado con T4-3 como "cobertura de concurrencia del chart". El revisor B encuentra la evidencia insuficiente para P2; el revisor C no encuentra daño del arreglo, pero sin reproducción no hay P2. |
| **T4-3** | `orquestador-chart.test.ts` mockea la librería entera (`:21,41,78` `@tradecanvas/chart`, `:89` csv, `:91` db, `:98` sources, `:114` captura) — confirmado en disco esta pasada. | Sí. El comportamiento real de `replayFrom`/`replaySeek`/`replayStep` y la concurrencia B5 nunca se ejercitan; un cambio de semántica de la librería pasaría en verde. | Arreglo = un test de integración mínimo contra la librería real (build + DOM/canvas o E2E existente): cargar → `replayFrom` → `replayStep` → fill, y un seek bloqueado. No perseguir el 100% del widget. Coste: entorno con DOM en CI (hoy `environment:'node'`). Es el arreglo habilitador de B4/B5. | **Mantener P2.** Es el hueco de red con más radio: chart/replay es la ruta central de uso. |

### Grupo seguridad de almacenamiento / entrada

| # | Hallazgo | B | C | Veredicto |
|---|---|---|---|---|
| **S5-1** | Contraseña del bróker MT5 en claro en `localStorage` (`src/data/sources/mt5.ts:51,66,77`) y enviada a `bridgeUrl` editable sin validar (`:146`). Confirmado en disco esta pasada. | Sí, en código. Impacto: credenciales de cuenta real de trading; cualquier script del origen o copia del perfil las lee; un `bridgeUrl` cambiado exfiltra al siguiente `connect()`. CSP permite cualquier `*.workers.dev` (`index.html:38`, confirmado), así que el navegador no lo contiene. P2 correcto (no P1: requiere acceso al perfil o acción del usuario para cambiar la URL; no es explotación remota directa). | Mover `login`/`password` a `secureStorage` (claves `mt5:*`) tiene daño colateral bajo. Validar `bridgeUrl` (localhost o aviso si cambia) puede romper puentes legítimos en LAN con IP dinámica: avisar antes que bloquear. El botón "olvidar credenciales" debe correr también en logout — acoplado a S5-4: si S5-4 se decide como "ocultar panel", hay que decidir si las credenciales MT5 sobreviven o no. | **Mantener P2.** Es el P2 de seguridad con impacto más directo. Prueba: configurar → recargar → la clave no aparece en `localStorage`. |
| **S5-2** | Importación CSV sin tope de tamaño ni `worker.onerror`; `toText` descomprime todo en memoria (`src/data/parse.worker.ts:5-14`). Confirmado esta pasada: sin `file.size`, sin `onerror` en `import.ts`; relación de compresión 1030:1 medida en pasada 5. | Sí, por ausencia verificada + medición de compresión. El fallo (worker OOM → promesa que nunca resuelve → UI colgada) es estructural: no se provocó el OOM real (limitación declarada), pero no hacen falta GB para colgar: un `.csv.gz` de pocos MB basta. | Rechazar `file.size > N` y abortar el stream al superar N descomprimidos es de bajo riesgo. Riesgo: datasets legítimos grandes (históricos M1 de años) — el tope debe ser holgado (p. ej. 100 MB descomp.) y el error legible, no un rechazo silencioso. `worker.onerror` que rechace los jobs pendientes es inofensivo. | **Mantener P2.** DoS local trivial con pérdida de trabajo en curso. |
| **S5-3** | El respaldo de `secureStorage` guarda tokens en base64 y no se limpia en el camino de éxito (`src/platform/web-crypto.ts:43-47,117-146,182`). Confirmado esta pasada: éxito cifrado (`:125-139`) sin `borrarRespaldo`; `borrar` sí lo llama (`:182`). | Sí, en código. En HTTP sin contexto seguro todo va en claro a `localStorage`; la copia en claro sobrevive a una escritura cifrada posterior. Agravante ya anotado en pasada 5: la clave AES se deriva de `userAgent + origin` con salt cero (reversible por cualquiera que conozca ambos datos). P2 correcto. | Arreglo en dos partes con distinto riesgo: (a) `borrarRespaldo` también en el éxito — inofensivo, hacerlo ya; (b) sin contexto seguro, no persistir tokens (memoria + login) — **rompe la PWA por IP de red en LAN**, que es un despliegue real del producto. (b) exige decisión de producto, no solo código. La derivación de clave desde `userAgent` es deuda criptográfica conocida: no arreglar a medias. | **Mantener P2**, desdoblado: (a) inmediato e inofensivo; (b) decisión de producto. |

### Grupo CI / tests / rendimiento

| # | Hallazgo | B | C | Veredicto |
|---|---|---|---|---|
| **B7** (pasada 1) | `npm run check` local = build + typecheck tests + cobertura + fronteras; CI (`.github/workflows/apk.yml`) corre solo `npm ci` + `build` + Capacitor. **Confirmado en disco esta pasada:** el workflow no contiene ningún paso de test/tipo/frontera. | Sí, verificado leyendo el YAML. Una regresión llega a `main` con el APK en verde. P2 correcto. | Añadir `npm run check` (o sus puertas) a CI tiene coste: build 34 s + suite 131 s por push. En un workflow `workflow_dispatch` + paths, es asumible. Riesgo: CI roja por flakes de la suite larga (`fileParallelism:false`, 885 ms de arranque × 85 workers, B8-P3 de pasada 1) — puede incentivar ignorar CI. Empezar por `typecheck:tests` + `fronteras` (rápidas) y luego cobertura. | **Mantener P2.** Es barato y desbloquea los demás arreglos (sin CI, ningún fix de esta lista tiene red). |
| **T4-1** | Sin test de regresión para B1 (duplicado de B1/S5-5 visto desde tests). | Sí: `tests/servidor-suscripcion.test.ts:128-139` solo cubre `null`/`lectura`/`prueba`. | Fusionado en el fix de B1: el test va **antes** que el código (caracterización), así el arreglo no puede regresionar en silencio. | **Mantener P2, fusionado con B1** (misma raíz; no se cuenta dos veces). |
| **T4-4** | El importador mockea Worker y ajustes corporativos (`tests/importador.test.ts:9-27,166`, confirmado en disco esta pasada). La ruta real importar→parsear→ajustar→persistir nunca corre junta. | Sí. Misma clase que T4-3 en otra ruta de mutación de datos. P2 correcto. | Test de integración con parseo real (Worker inyectable o parseo en proceso sin Worker) verificando el dataset persistido con ajustes aplicados exactamente una vez. Riesgo bajo; coste moderado (requiere hacer el Worker inyectable). | **Mantener P2.** |
| **T4-5** | `agregar` nunca se ejercita en `1w`/`1M` vía la función (solo `minutosDe`). Cerrado en lo sustancial por la pasada 6, que ejecutó `1w`/`1M` y los encontró correctos (y encontró rotos `2w`/`3M`, D6-1). | Parcialmente superado: el riesgo que T4-5 señalaba (off-by-one del lunes, mes mal alineado) **no se reprodujo ejecutando**. Queda el hueco de red permanente (nadie protege `1w`/`1M` de una regresión futura). | Tres tests baratos (`1w` domingo→lunes, `1M` febrero 28 días, `1M` mes de 31). Sin riesgo. Pero como hallazgo de severidad, baja: el comportamiento hoy es correcto. | **Baja a P3** (hueco de red sin defecto actual). Los tests se recomiendan igual, en el mismo PR que D6-1. |
| **R7-1** | Bundle inicial 572,5 kB gzip en dos chunks sin `manualChunks` ni presupuesto. Re-medido en disco esta pasada: `index-BCvCVZHx.js` 405.060 B gzip, `index-CJq9Ymbk.js` 166.534 B gzip (total 571.594 B); `vite.config.ts:55` solo `chunkSizeWarningLimit: 4096`, sin `manualChunks` (confirmado). | Sí, medido. No es defecto de corrección: es coste fijo de arranque/parseo en APK/WebView y PWA. Sin CWV medidos (sin navegador), la severidad descansa en el peso verificado, declarado así en pasada 7. | `manualChunks` para separar vendor estable (chart) de app mejora caché, pero un presupuesto en CI (fallo si JS inicial gzip > actual +5%) es lo que evita regresiones; sin B7 (CI con puertas) el presupuesto no vigila nada. Orden: B7 primero, presupuesto después. | **Mantener P2.** |
| **R7-2** | Repintado del diario en replay: `listTrades()` completo hasta 2,5×/s con el diario abierto (`journal/orchestrator.ts:227-252`). Confirmado en disco esta pasada: throttle 400 ms (`:249`) y salida temprana si `!dom.sheet.open` (`:247`); `render()` relee el lote completo. `computeStats` 200k trades p50 74,94 ms (pasada 7, Node, sin DOM). | Sí, por código + medición ajena acotada. Escenario concreto (diario abierto + replay + muchos trades); con el diario cerrado el coste desaparece. Sin medición en navegador, no se afirma jank en ms: se afirma trabajo por repintado no acotado por tamaño (solo por frecuencia). | Arreglo: durante replay, repintar solo el resumen desde el lote en memoria, o subir el throttle si `isReplayActive()` y repintar completo al pausar. Riesgo bajo (es presentación, no datos). Medir antes/después en navegador con dataset grande. | **Mantener P2.** |

---

## 3. Consolidación: de 24 entradas P2 a 16 defectos únicos

| Raíz | Entradas que la nombran | Defecto único |
|---|---|---|
| `permisosDe` ignora flags/expiración | B1 (p.3), T4-1 (p.4), S5-5 (p.5) | 1 |
| Mapeo `puedeDescargar` | B2 (p.3) | 1 |
| Primer arranque offline / promesa README | B3 (p.3), S3-parcial (p.3) | 1 (+ S3 docs) |
| Contradicciones README↔código | S3 (p.3) | 1 |
| Sobre-riesgo mínimo de lote | B6 (p.3), T4-2 (p.4), D6-2 (p.6) | 1 |
| Buckets `Nw`/`NM` rotos | D6-1 (p.6) | 1 |
| Minutos `1M` en loader | D6-3 (p.6) | 1 |
| `pricePrecision` fijo | B4 (p.3) | 1 |
| Concurrencia `cargar` | B5 (p.3) → **P3** | 1 (P3) |
| Chart real sin test | T4-3 (p.4) | 1 |
| Grano `1w`/`1M` sin test | T4-5 (p.4) → **P3** | 1 (P3) |
| Password MT5 en claro | S5-1 (p.5) | 1 |
| Zip-bomb / sin tope de importación | S5-2 (p.5) | 1 |
| Respaldo seguro en claro | S5-3 (p.5) | 1 |
| Logout que no cierra el derecho | S5-4 (p.5) | 1 |
| CI sin puertas | B7 (p.1) | 1 |
| Importador mockea Worker/corporate | T4-4 (p.4) | 1 |
| Bundle sin presupuesto | R7-1 (p.7) | 1 |
| Repintado diario en replay | R7-2 (p.7) | 1 |

**Conteo exacto.** Entradas P2 nominales por pasada: p.1 = 1 (B7), pp.2-3 = 7 (B1–B6, S3), p.4 = 5 (T4-1…T4-5), p.5 = 5 (S5-1…S5-5), p.6 = 3 (D6-1…D6-3), p.7 = 2 (R7-1, R7-2). Total = **23**. Duplicados entre pasadas: el grupo B1 (B1+T4-1+S5-5 → 1, ahorra 2) y el grupo B6 (B6+T4-2+D6-2 → 1, ahorra 2): 23 − 4 = **19 defectos únicos**. De ellos, B5 y T4-5 bajan a P3 en esta pasada: 19 − 2 = **17 P2 únicos vigentes** (B1-grupo, B2, B3, S3, B6-grupo, D6-1, D6-3, B4, T4-3, T4-4, S5-1, S5-2, S5-3, S5-4, B7, R7-1, R7-2). B3 y S3 se cuentan aparte porque son arreglos distintos (código de arranque vs texto de README), aunque comparten la decisión de producto.

### P3 revisados (inventario + re-verificación documental; sin doble rúbrica)

| # | Hallazgo | Estado tras pasada 8 |
|---|---|---|
| S1 | Barril `src/auth/index.ts` muerto | Confirmado: 0 importadores en `src/` (esta pasada; el `auth` que aparece es `features/auth`). P3. |
| S2 | Módulos solo-prueba | **Corregido:** `src/script/tipos.ts` SÍ está importado (`features/script/view.ts:12`, `orchestrator.ts:14` — tipos, pero importado). Siguen muertos: `identidad/panel.ts`, `referidos/auditoria.ts`, `referidos/reintentos.ts` (0 importadores reales; las coincidencias son comentarios o nombres homónimos: `platform/retry.ts` no es `referidos/reintentos`). P3. |
| B7(p.3) | 9 casts de tipo, 2 sensibles | Sin cambio. P3. |
| B8(p.3) | Concentración de `!` | Sin cambio (nota de riesgo; la pasada 6 no encontró roturas atribuibles). P3. |
| B9(p.3) | Gracia 24 h no documentada | Confirmado en disco (`api.ts` `seguro > Date.now()/1000 - 86_400`). P3; documentar con S3. |
| S5-6 | Caché con datos no firmados por encima del JWT | Confirmado (`api.ts:87-88`). P3; va en el PR de B1. |
| S5-7 | `verificarSesion()` sin firma | Confirmado: definición `sesion.ts:28`, reexport huérfano `auth/index.ts:7`, 0 llamadas. P3 (código muerto; borrar con S1/S2). |
| S5-8 | Clave biométrica en base64 | Sin cambio desde pasada 5. P3. |
| S5-9 | `limpiarDatosAuth` no borra tokens SaaS | Sin cambio. P3. |
| S5-10 | CSP `https://*.workers.dev` | Confirmado (`index.html:38`). P3; quitar comodín es gratis y refuerza S5-1. |
| S5-11 | Frase de recuperación irrecuperable | Sin cambio. P3 (inalcanzable en PROD). |
| S5-12 | `statCard` sin escape | Confirmado (`journal/view.ts:22`). P3 latente. |
| T4-6/D6-5 | Coach `Date.now()` por defecto | Confirmado (`estado.ts:226,257,282,304,308`; `captura.ts:87`). P3. Un solo hallazgo (dos pasadas). |
| T4-7 | Biometría probada contra almacén en memoria | Sin cambio. P3. |
| T4-8 | Guardas XSS estáticas por fragmentos | Sin cambio. P3. |
| D6-4 | `applyCorporateActions` muta in-place | Sin cambio (ejecutado en pasada 6; único llamador `import.ts:71`). P3. |
| R7-3 | `putBlock` reescribe bloque mensual | Sin cambio. P3. |
| R7-4 | `simular` síncrono 3,3 s/200k | Sin cambio. P3. |
| B4(p.1) | Ramas débiles: `brand` 70%, `data/sources` 80,3% | Sin cambio (cifras pasada 1, no re-medidas). P3. |
| B6(p.1) | `npm audit`: 1 crítica + 1 alta + 1 baja (transitivas `@capacitor/cli`) | Sin cambio; toolchain de build. P3. |
| B8(p.1) | Suite: ~885 ms×85 workers; `isolate:false` ahorraría ~74 s | Sin cambio. P3. Re-verificado indirectamente: la corrida acotada de esta pasada reporta `~807ms startup each`. |
| **B5** | Concurrencia `cargar` | **Baja P2→P3** (ver §2). |
| **T4-5** | `1w`/`1M` sin test vía `agregar` | **Baja P2→P3** (comportamiento correcto ejecutado; queda el hueco de red). |

**P3 vigentes: 23 únicos** (22 nominales en pp.1–7 —p.1: 3 (B4, B6, B8); pp.2-3: 5 (S1, S2, B7, B8, B9); p.4: 3 (T4-6, T4-7, T4-8); p.5: 7 (S5-6…S5-12); p.6: 2 (D6-4, D6-5); p.7: 2 (R7-3, R7-4)— menos 1 duplicado T4-6/D6-5 = 21, más B5 y T4-5 reclasificados = **23**; S2 corregido en su detalle pero sigue P3).

---

## 4. Negativos verificados (para que no se re-auditen)

Sin cambio desde las pasadas 4–6, re-confirmados donde se cita código en esta pasada:

- **Sin look-ahead** en `simular` (señal causal, entrada `next_open`) ni en replay (avance por `replayStep`, seek por clic bloqueado en replay activo).
- **Sin XSS explotable hoy** en los 35 sinks de `innerHTML` (pasada 5, revisión completa); `statCard` (S5-12) es la única excepción latente.
- **Sin prototype pollution**, sin tokens en logs, JWT de entitlement verificado con EdDSA y clave embebida.
- **Dinero nuclear correcto ejecutando:** `computeTradePnl`, `computeStats` (drawdown desde máximo), `riesgoPorLote`/`lotesDesdeRiesgo` (contrato 100k, JPY), `applyCorporateActions` (signo/orden), agregación `1w`/`1M`, determinismo del azar del coach.
- **Semántica de replay del host coincide** con los `.d.ts` instalados de `@tradecanvas/chart` (pasada 6, contra tipos, no contra memoria).

---

## 5. Limitaciones de esta pasada (honestas)

1. **Patrón B de `santa-method`, no dos revisores independientes de verdad.** Sin subagentes en este entorno, la doble revisión fue secuencial y aislada por mí mismo con rúbrica explícita (B: reproducibilidad/severidad; C: daño colateral del arreglo). La declaración de independencia entre B y C es parcial: mismo autor, dos pasadas, evidencia distinta por pasada. Si se quieren dos revisores humanos, el procedimiento es repetible desde este informe (las tablas §2 traen la evidencia invocable por cada uno).
2. **Sin navegador:** CWV, arranque hasta interactivo, coste DOM del repintado (R7-2) y ms reales de IndexedDB quedan sin medir. Las cifras de pasada 7 son de Node/`fake-indexeddb`, etiquetadas allá y aquí.
3. **Sin APK ni dispositivo:** B3, S5-3(b) y T4-7 no son ejecutables aquí; se verificaron por camino de código.
4. **Sin `klinario-saas/` levantado:** el catálogo real de features que emite el Worker (¿existe `download`? ¿emite siempre `exp`?) no se verificó; afecta a B2 y S5-6. Es la segunda pasada de seguridad, fuera del alcance de esta.
5. **Suite completa no re-corrida:** baseline del ledger = corrida acotada fresca (6 archivos/58 tests, exit 0). La cifra de suite completa (85 archivos/1.056 tests) es de la pasada 1, no re-medida.
6. Este informe no se ha pasado por una herramienta de estilo automática; se aplicó la guía de escritura a mano (frases cortas, sin relleno). Si se quiere verificación mecánica de prosa, es un paso aparte.

---

## 6. Orden de arreglos sugerido (con el porqué)

1. **B7 (CI con puertas mínimas)** — `typecheck:tests` + `fronteras` primero (rápidas), suite después. Sin esto, ningún arreglo de abajo tiene red permanente.
2. **B1 + T4-1 + S5-5 + S5-6 (un PR)** — test de caracterización primero (flags false, expirado), luego `permisosDe` derivado de booleanos y solo del JWT verificado. Destapa B2: incluir la confirmación de features del Worker en el mismo cambio.
3. **B2** — junto con lo anterior (una línea + decisión de catálogo).
4. **B6/T4-2/D6-2** — decidir política (bloquear vs avisar) y reescribir el test consagrador como deuda antes de tocar `redondearLotes`.
5. **D6-1 + tests `1w`/`1M` (T4-5)** — corregir anclaje o rechazar `n>1` explícitamente; los tres tests de agregación van en el mismo PR.
6. **D6-3** — cota de petición en `1M` por días del mes visible + test del loader.
7. **D6-4** — clonar columnas en `applyCorporateActions` o documentar la mutación (opcional, P3, al paso).
8. **S5-1 + S5-10** — credenciales MT5 a `secureStorage`, quitar comodín CSP, avisar si cambia `bridgeUrl`.
9. **S5-3(a)** — `borrarRespaldo` también en el éxito (inofensivo). **S5-3(b)** y **B3** — decisiones de producto (sin contexto seguro / primer arranque offline), no código.
10. **S5-4** — separar "cerrar sesión" de "cerrar y olvidar" antes de tocar `cerrarSesionSuave`.
11. **B4 + T4-3** — primero el test de integración del chart (red), después derivar precisión/tipo de la ficha. B5(P3) se cubre con el mismo test.
12. **T4-4** — integración del importador con parseo real.
13. **R7-1** — presupuesto de bundle en CI (tras B7) + `manualChunks`.
14. **R7-2** — resumen desde lote en memoria durante replay; medir en navegador antes/después.
15. **Barrido P3 por lotes** — S1/S2/S5-7/S5-9 (borrar código muerto junto), S3+B9 (docs, con B3), B4(p.1)/B6(p.1)/B8(p.1), T4-6/D6-5, T4-7, T4-8, S5-8, S5-11, S5-12, R7-3, R7-4.

Nada de esto está aplicado. Cada arreglo es una decisión humana posterior; esta auditoría solo deja el mapa, la evidencia y el ledger (`REGRESSION.md`) para ejecutarlos sin romper lo probado.

