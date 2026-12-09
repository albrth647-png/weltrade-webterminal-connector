# Auditoría — Pasada 5: seguridad y acceso

**Fecha:** 2026-12-09
**Alcance:** `src/auth/*`, `src/features/auth/`, `src/features/suscripcion/`, `src/shared/entitlement.ts`, `src/platform/*`, `src/data/csv.ts`, `src/data/parse.worker.ts`, `src/data/sources/{mt5,binance-zip}.ts`, `src/shared/html.ts` y los 35 `innerHTML` de `src`.
**Modo:** solo lectura. No se modificó código.
**Fuera:** `mt5-bridge/` y `klinario-saas/` (segunda pasada de seguridad), ATLOS webhook.

---

## Veredicto

| Banda | Nº | Resumen |
|---|---|---|
| **P1** | 0 | Ningún fallo alcanzable en producción con impacto directo e inmediato. |
| **P2** | 5 | Credenciales de bróker en claro, zip-bomb sin tope, almacén "seguro" con respaldo en claro, logout que no cierra el derecho, expiración no evaluada en sesión. |
| **P3** | 7 | Verificación de JWT sin firma, clave biométrica sin cifrar, "limpieza" que no borra tokens, CSP con comodín, recuperación con frase irrecuperable, caché que acepta campos no firmados, helpers de HTML sin escape. |

**Precondición que cambia el tablero:** el derecho de uso es 100 % cliente y `permisosDe` ignora los flags granulares (B1 de la pasada 3). Eso convierte cualquier fuga de almacenamiento en fuga de acceso premium, pero no se re-reporta aquí.

---


## P2 — Hallazgos

### [P2] S5-1 · Contraseña del bróker MT5 en claro en `localStorage` y enviada a una URL configurable
- **Dónde:** `src/data/sources/mt5.ts:21-25` (tipo con `password`), `:51` (`CONFIG_KEY`), `:63-80` (carga/guarda en `localStorage`), `:132-150` (`POST /api/mt5/connect` con `password`); UI en `src/features/sources/mt5.ts:47-52`.
- **Qué rompe:** el login y la contraseña del bróker del usuario quedan en texto plano en `localStorage` bajo `klinario_mt5_config`, sobreviven a "cerrar sesión", a borrar datasets y a la limpieza de auth. Cualquier script del origen, otra persona con el perfil del navegador o una copia del perfil los lee. Además `bridgeUrl` también se persiste y no se valida: si se cambia a otro host, el siguiente `connect()` envía la contraseña del bróker a ese host.
- **Evidencia:**
  - `grep -n "localStorage" src/data/sources/mt5.ts` → `:66` lectura, `:77` `latin1` escritura de `JSON.stringify(this.config)`.
  - `:146` `password: this.config.password` dentro del `body` del `fetch`.
  - El CSP (`index.html:39`) permite `https://*.workers.dev`, así que un `bridgeUrl` apuntando a un worker del atacante **no** lo bloquea el navegador.
- **Por qué importa:** son credenciales de una cuenta de trading real; el impacto es pérdida de la cuenta, no de la app (`CWE-312`, `CWE-319`, `CWE-522`).
- **Arreglo propuesto:** mover `login`/`password` a `secureStorage` (claves `mt5:*`), dejar en `localStorage` solo `bridgeUrl`/`server`; exigir que `bridgeUrl` sea `http://localhost`/`127.0.0.1` salvo `https:` explícito y avisar si cambia; botón "olvidar credenciales MT5" que también corra en logout. Prueba: configurar → recargar → la clave no aparece en `localStorage`.

### [P2] S5-2 · Importación CSV: sin tope de tamaño y descompresión gzip sin límite (zip-bomb)
- **Dónde:** `src/features/sources/import.ts:30-38` (`file.arrayBuffer()` sin mirar `file.size`); `src/data/parse.worker.ts:5-14` (`new Response(stream).text()` descomprime **todo** en memoria); el único tope, `src/data/csv.ts:370`, se evalúa cuando el texto completo ya existe.
- **Qué rompe:** un `.csv.gz` de pocos MB se expande a GB en el hilo del worker; el worker muere por OOM y, como no hay `worker.onerror`, el `Promise` de `parseFile` nunca se resuelve ni rechaza: la barra de progreso queda colgada y la importación no termina ni falla. Un CSV de texto plano igual de grande tiene el mismo efecto sin compresión.
- **Evidencia:** relación de compresión medida en el repo:

  ```
  $ head -c 100000000 /dev/zero | gzip -9 | wc -c
  97071
  → 100 MB se comprimen a 97 KB (1030:1)
  ```

  `grep -rn "file.size" src/features/sources/import.ts` → sin resultados. `grep -n "onerror" src/features/sources/import.ts` → sin resultados.
- **Por qué importa:** denegación de servicio local trivial con un archivo que el usuario cree legítimo (el `.csv.gz` es formato soportado y publicitado), con pérdida del trabajo en curso (`CWE-409`, `CWE-400`).
- **Arreglo propuesto:** rechazar `file.size > N` (100 MB) en `import.ts`; en `toText`, leer el stream y abortar si los bytes descomprimidos superan `N`; añadir `worker.onerror` que rechace todos los `jobs` pendientes. Prueba: `.csv.gz` de ceros → error legible y sin cuelgue.

### [P2] S5-3 · El respaldo de `secureStorage` guarda los tokens en claro (base64) y no se limpia
- **Dónde:** `src/platform/web-crypto.ts:40-63` (`guardarRespaldo` → `localStorage` con base64), `:117-146` (cae al respaldo si no hay `crypto.subtle` o si IndexedDB falla), `:182` (solo `borrar` limpia el respaldo). Consumidores: `src/auth/servidor.ts:28-31` (access y refresh token).
- **Qué rompe:** en el escenario que el propio comentario describe —PWA abierta por IP de red (`http://192.168.x`), donde no hay contexto seguro— `crypto.subtle` no existe y **todos** los valores "seguros" se escriben en `localStorage` como base64: `auth:access_token`, `auth:refresh_token`, `auth:frase`, `auth:clave-biometrica`. Peor: si un valor se escribió primero por HTTP y luego se guarda por HTTPS, la escritura cifrada **no borra** la copia en claro anterior; solo `borrar()` lo hace.
- **Evidencia:** `grep -n "LS_PREFIX\|guardarRespaldo" src/platform/web-crypto.ts` → `:47` `localStorage.setItem(LS_PREFIX + clave, aBase64(valor))`; `:117-146` sin `borrarRespaldo` en el camino de éxito.
- **Por qué importa:** el token de sesión da acceso a la cuenta y al entitlement; en un equipo compartido o ante cualquier XSS queda legible en el almacén menos protegido (`CWE-312`, `CWE-922`). Además, la clave AES se deriva de `navigator.userAgent + origin` con salt cero (`:99-116`), así que incluso el camino "cifrado" es reversible por cualquiera que conozca esos dos datos.
- **Arreglo propuesto:** si no hay contexto seguro, no persistir tokens (mantener en memoria y pedir login); `borrarRespaldo(clave)` también en el éxito de `guardar`; clave derivada de un secreto aleatorio por instalación guardado fuera de `localStorage` o, en Android, del Keystore.

### [P2] S5-4 · "Cerrar sesión" no cierra el acceso: conserva tokens y no refresca el derecho
- **Dónde:** `src/auth/servidor.ts:44-52` (`borrarTokens` no toca `klinario_entitlement_cache`), `:57-59` (`cerrarSesionSuave` deja tokens), `src/features/auth/view.ts:67-70` (`cerrarSesionAuth` → solo `cerrarSesionSuave`), `src/features/auth/orchestrator.ts:13-19` (solo `onSesion` llama a `refrescar`; el cierre no).
- **Qué rompe:** tras pulsar "cerrar sesión" en un APK/PWA con SaaS, (a) en la sesión actual nadie recalcula permisos, así que replay/descarga/exportación/coach siguen habilitados; (b) al reabrir, `leerEntitlement` encuentra el access token y vuelve a pedir `/api/entitlement`, con lo que el derecho sigue activo; (c) sin red, `leerCache` devuelve el entitlement firmado cacheado. El siguiente usuario del dispositivo no necesita cuenta.
- **Evidencia:** `grep -rn "refrescar()" src/features` → solo arranque, clic de replay, clic de descarga y `onSesion`; ningún camino de logout. `grep -rn "klinario_entitlement_cache"` → solo `api.ts`.
- **Por qué importa:** el control de acceso que el usuario cree haber cerrado sigue abierto; en un dispositivo compartido es cesión de licencia (`CWE-613`, `CWE-459`).
- **Arreglo propuesto:** en `cerrarSesionAuth`, llamar a `logout()` real (revoca refresh) o, como mínimo, borrar tokens + `localStorage.removeItem('klinario_entitlement_cache')` y luego `entitlement.refrescar()`. Prueba: cerrar sesión → `permisos().replay === false` sin recargar.

### [P2] S5-5 · La expiración del derecho no se evalúa durante la sesión
- **Dónde:** `src/shared/entitlement.ts:56-63` (`permisosDe` decide por `estado`, ignora `expiresAt`); `src/features/suscripcion/model.ts:30-41`; único refresco periódico: ninguno (solo arranque `src/features/shell/orchestrator.ts:287`, clics en `chart/orchestrator.ts:524` y `library/orchestrator.ts:140`, y login).
- **Qué rompe:** una prueba que vence a las 12:00 sigue dando replay, descarga, exportación y coach hasta que el usuario recarga o pulsa descargar/replay. Con la app abierta durante días, el derecho caducado no se nota nunca.
- **Evidencia:** `grep -rn "setInterval" src/features` → solo el cooldown del OTP; `grep -n "expiresAt" src/shared/entitlement.ts` → solo definición y `SIN_VENCIMIENTO`, sin comparación en `permisosDe`.
- **Por qué importa:** fuga de licencia por el camino normal (dejar la pestaña abierta), no un ataque (`CWE-613`).
- **Arreglo propuesto:** `permisosDe` devuelve todo cerrado si `expiresAt` ya pasó, y `suscripcion` programa un temporizador al vencimiento (o comprueba al usar cada gate). Nota: al ser enforcement de cliente, esto disuade, no impide.

---


## P3 — Hallazgos y deuda de seguridad

### [P3] S5-6 · La caché acepta vencimiento y estado no firmados por encima del token
- **Dónde:** `src/features/suscripcion/api.ts:83-86` (`expiresAt = delServidor > 0 ? delServidor : exp`; `estado` cae a `datos.status` si el payload no trae `status`), `:158-161` (se cachea `{token, data}`), `:170-181` (se relee).
- **Qué rompe:** `data.expires_at` y `data.status` vienen del cuerpo HTTP, no del JWT; en la lectura de caché se usan con preferencia sobre el claim firmado. `leerCache` rechaza si `payload.exp` ya venció, pero si el token no trae `exp` (`0`) el chequeo se salta y un `expires_at` editado a mano en `localStorage` mantiene el acceso.
- **Evidencia:** el propio código: `expiresAt = delServidor > 0 ? delServidor : exp > 0 ? exp : 0` y `if (exp > 0 && exp <= Date.now()/1000) return lecturaEntitlement()`.
- **Por qué importa:** confunde dato autenticado con dato de transporte; hoy requiere editar la caché y un token sin `exp` (`CWE-345`).
- **Arreglo propuesto:** derivar `estado`/`expiresAt`/`features` solo del JWT verificado; usar `data` únicamente para datos no sensibles (plan, nombre).

### [P3] S5-7 · `verificarSesion()` acepta un JWT sin verificar la firma
- **Dónde:** `src/auth/sesion.ts:28-52`; comentario explícito en `:31-33` ("sin verificar firma").
- **Qué rompe:** cualquiera puede fabricar `header.payload.signature` con un `exp` futuro y `verificarSesion()` devuelve `true`. Hoy no es explotable porque el único importador es `src/auth/index.ts`, que no tiene consumidores (huérfano ya detectado en la pasada 2), y el login real es OTP/passkey del servidor.
- **Evidencia:** `grep -rn "verificarSesion" src` → definición y reexport en `auth/index.ts`; cero llamadas.
- **Por qué importa:** es una puerta de acceso esperando a que alguien la cablee (`CWE-347`).
- **Arreglo propuesto:** borrar el flujo local completo (login/sesión/biometría/almacenamiento) o verificar con `jwtVerify` y la clave correcta.

### [P3] S5-8 · La "clave biométrica" se guarda sin cifrar y se "descifra" con base64
- **Dónde:** `src/auth/biometric.ts:56-60` (guarda `auth:clave-biometrica`), `:73-87` (ambas funciones son identidad + `console.warn`).
- **Qué rompe:** si se habilita la biometría, la clave derivada del usuario —la que descifra el token de verificación y firma la sesión— queda en `secureStorage` en base64; `descifrarConBiometria` la devuelve sin comprobar nada, así que la promesa biométrica no aporta ningún vínculo criptográfico. Cualquiera con el blob entra.
- **Evidencia:** `cifrarConBiometria` retorna `clave`; `descifrarConBiometria` retorna `base64ToBytes(...)`.
- **Por qué importa:** sería P1 si se conectara a la UI; hoy es código muerto (`CWE-312`, `CWE-287`).
- **Arreglo propuesto:** no publicar la función hasta que use Keystore/`safeStorage` con `setUserAuthenticationRequired`; mientras tanto, eliminar el almacén.

### [P3] S5-9 · `limpiarDatosAuth()` no borra los tokens de sesión que usa el SaaS
- **Dónde:** `src/auth/almacenamiento.ts:11-25` (`CLAVES_AUTH` es el juego local antiguo), `:100-110`; claves reales en `src/auth/servidor.ts:22-24` y `:44-52`.
- **Qué rompe:** "logout definitivo" borra `auth:token`, `auth:frase`, etc., pero deja `auth:access_token`, `auth:refresh_token`, `auth:user_id` y `auth:email`. No hay llamadores hoy, pero el nombre promete algo que no cumple.
- **Evidencia:** comparar ambas listas; `grep -rn "limpiarDatosAuth" src` → solo el reexport huérfano.
- **Por qué importa:** si se usa como "borrar cuenta de este dispositivo", la sesión sigue viva (`CWE-212`).
- **Arreglo propuesto:** unificar en una sola lista de claves (`auth:*` incluidos los del servidor) y llamar a `logout()` antes.

### [P3] S5-10 · CSP con comodín `https://*.workers.dev` en `connect-src`
- **Dónde:** `index.html:37-39`.
- **Qué rompe:** permite enviar datos a cualquier worker de cualquier cuenta; junto con S5-1 (URL del puente editable) o cualquier inyección futura, es un canal de exfiltración ya autorizado por la política.
- **Evidencia:** `connect-src … https://klinario-saas.yurislay9.workers.dev https://*.workers.dev …`.
- **Por qué importa:** anula parte del valor del CSP como contención (`CWE-693`).
- **Arreglo propuesto:** fijar solo el host del worker desplegado (o el de preview documentado) y quitar el comodín.

### [P3] S5-11 · La frase de recuperación no puede recuperar nada
- **Dónde:** `src/auth/recuperacion.ts:24-63`; origen en `src/auth/registro.ts:53-61`; UI que la muestra en `src/features/auth/view.ts:717`.
- **Qué rompe:** al registrarse, el token se cifra con la clave derivada de *(contraseña, salt)*. Al recuperar se deriva una clave de *(contraseña nueva, semilla de la frase)* y se intenta descifrar ese mismo token: nunca coincide, así que `recuperarConFrase` devuelve `false` con cualquier frase válida. La frase tampoco participa en el cifrado original (`auth:frase` se cifra con la contraseña y nadie lo lee). El usuario recibe una promesa de recuperación que no existe.
- **Evidencia:** comparar `registro.ts:20-31` (clave = `derivarClave({password, salt})`) con `recuperacion.ts:37-41` (clave = `derivarClave({password: nueva, salt: semilla.slice(0,16)})`) y el `catch { return false }` de `:52-60`.
- **Por qué importa:** pérdida de cuenta si el usuario confía en la frase; hoy solo alcanzable en desarrollo (en producción `servidorConfigurado()` siempre es `true` y el paso local está oculto), por eso P3 (`CWE-640`).
- **Arreglo propuesto:** envolver la clave derivada de la contraseña con una clave derivada solo de la mnemónica (HKDF) y desenvolverla al recuperar; o retirar el flujo y la frase de la UI.

### [P3] S5-12 · `statCard` interpola sin escapar (hoy seguro por convención)
- **Dónde:** `src/features/journal/view.ts:22-24`; llamadas en `:137-156`.
- **Qué rompe:** `statCard(label, value)` inserta ambos en `innerHTML` sin `escapeHtml`. Los 10 usos actuales pasan `t()` y formateadores numéricos, así que no hay inyección; pero el helper no obliga a ello y el siguiente uso con un símbolo o una nota del usuario será XSS.
- **Evidencia:** el resto de sinks del diario sí escapan (`escapeHtml(spec.symbol)`, `escapeHtml(trade.reason)`); este no.
- **Por qué importa:** trampa de mantenimiento en el módulo de más churn (`CWE-79`, latente).
- **Arreglo propuesto:** escapar dentro de `statCard` (o devolver nodos en vez de HTML).

---


## Verificado correcto (no re-auditar)

- **XSS en `innerHTML`:** revisados los 35 sinks. Todos los valores de usuario/origen externo van escapados: símbolo y ficha del diario (`journal/view.ts:99-101`), biblioteca (`library/view.ts:72-92`, incluida la atribución de licencia), resultados de descarga (`download.ts:48-72`), MT5 (`mt5.ts:44-52`, `:166-176`, `:248`), barra de comandos (`shell/view.ts:128-160`), script (`script/view.ts:100-106`), coach (`journal/orchestrator.ts:69-73`, `:145-176`), informe PDF (`coach/exportar.ts:230-266`, con su propio `esc` y `opener = null`). `t()` se considera de confianza y no interpola datos de usuario salvo números/fechas.
- **Prototype pollution:** no existe. `parseCsv` solo construye arrays tipados; `t()` usa `hasOwnProperty` (`i18n/t.ts:43`); `importarDatosAuth` filtra por lista blanca; `script/contrato.ts:206-220` rechaza campos fuera de contrato; `leerSnapshot` verifica firma P-256 y recalcula el saldo (`referidos/snapshot.ts:52-98`); `dock/view.ts:87` valida `edge`/`ratio` antes de usarlos. No hay `Object.assign` ni merge de objetos no confiables.
- **Logs:** ningún token, contraseña ni código OTP se escribe en consola (`grep` sobre `auth`, `suscripcion`): solo dos `console.warn` del *placeholder* biométrico.
- **Tokens fuera de `localStorage` en el camino SaaS:** `auth/servidor.ts` usa `secureStorage` para access/refresh; el único `localStorage` es el `device_id` (no secreto) y el permiso de handoff vive en `sessionStorage`.
- **Verificación criptográfica del entitlement:** el JWT se valida con EdDSA y clave pública embebida (`api.ts:57-67`); sin token válido el resultado es `lectura` (fail-closed).
- **Handoff:** PKCE con verificador de 32 bytes aleatorios, `challenge` SHA-256 y limpieza de `sessionStorage`; la URL se abre con `noopener,noreferrer`.
- **Argon2id:** parámetros OWASP 2026 (19 MiB, 2 iteraciones, paralelismo 1, 32 bytes) y salt aleatorio de 16 bytes.

---


## Notas (no son hallazgos)

- **Dato no validado, no ataque:** `parseCsv` acepta precios negativos o absurdos (solo exige `Number.isFinite` y cuenta `invalid`), y `quality.invalid` no bloquea la importación. Es integridad de datos → pasada 6.
- **`importarDatosAuth`** escribe strings sin validar tipo/longitud; sin llamadores, pero si se expone como "restaurar backup" conviene un esquema.
- **`login_url` del handoff** se abre sin comprobar que sea `http(s)`; con HTTPS y worker propio el riesgo es bajo, pero una comprobación de esquema es gratuita.
- **`verificarSnapshot`** asume que `eventos` contiene objetos; un snapshot firmado con un `null` lanzaría, y el `catch` de la vista lo convierte en "no se pudo leer". Solo el dueño de la clave puede producir ese archivo.
- **Enforcement de cliente:** todo el derecho de uso es local. Aun arreglando S5-4/S5-5, alguien con DevTools puede saltarlo. La conclusión de la segunda pasada (`klinario-saas/`) debe decir qué se decide en el servidor y qué se acepta como disuasión.

---


## Límites de esta pasada

- No se ejecutó el APK ni el Keystore real: `android-keystore.ts`/`desktop-safestorage.ts` se leyeron por contrato, no por comportamiento en dispositivo.
- No se levantó `klinario-saas/`, así que no se verificó si `/api/entitlement` emite siempre `exp` ni qué `features` concede (clave para S5-6 y para B1/B2).
- El zip-bomb se midió por relación de compresión, no provocando el OOM real: la ausencia de tope es evidente en código y la relación 1030:1 está medida.
