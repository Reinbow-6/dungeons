# Smoke test remoto — 2026-12-04 (sala `ERH7-8RHX`)

Prueba colaborativa en `http://localhost:3000` sobre la campaña **Aguas Quietas** (SRD 5.2.1, `5e-full`), con el anfitrión controlando a Kael y esta sesión como jugador **Ezequiel** reclamando a **Theron Ashveil**.

- Campaña: `55b8ba67-aab6-4925-976c-db37531f6f11`
- Sala: `ERH7-8RHX` · 3 en mesa (Kael / Theron / Orfeo)
- `stateVersion` recorrida: **27 → 80** durante la sesión
- Consola del navegador: **0 errores** (`console.error`, `uncaught`, `unhandledrejection`) en toda la prueba
- Resultado global: **P4 y P3 funcionan**; hay un bloqueante de entorno (LLM provider), una respuesta vacía intermitente y varios defectos de copy/UX.

---

## 1. Resultado por ítem de FEATURES.md

| Ítem | Estado | Evidencia |
| --- | --- | --- |
| P4 · Unirse por `?join=` y por código | ✅ | Modal "Unirse a una sala remota" con código precargado; join OK |
| P4 · Reclamo único de PJ | ✅ | Theron reclamado → `myRole: player`, `myActorId: pc_theron`; reclamar PJ ajeno → **409 `ACTOR_ALREADY_CLAIMED`** |
| P4 · Intro y notas en Diario | ✅ | Escena inicial completa + "Escena actual 0/2 pistas" + "Misión principal 1/4" + "Crónica y memoria" |
| P4 · Turnos sincronizados / realtime | ✅ | "Realtime conectado"; Ronda 1 → Ronda 2 sin recargar, con `stateVersion` avanzando por acciones del anfitrión |
| P4 · Permisos Host vs Jugador | ✅ | Encolar para PJ ajeno → **403 `ACTOR_NOT_OWNED`**; composer bloqueado fuera de turno ("En combate es el turno de Kael de Oakhaven") |
| P4 · Cola grupal | ⚠️ | API OK (`POST/DELETE /api/game/rooms/queue`), la consume el anfitrión al narrar; **la UI no muestra la cola en ningún lado** |
| P3 · Economía de acciones | ✅ | Combate iniciado por el DM; chips Acción/Adicional/Reacción/Mov en `CombatTracker`; `actionUsed: true` tras Proyectil mágico; reset al pasar de ronda |
| P3 · Epílogo enriquecido | ❌ no probado | Requiere completar las 4 etapas; la partida quedó en exploración tras Ronda 2 |
| P3 · Exportar crónica (.md) | ✅ | `cronica-aguas-quietas-2026-12-04.md` (10,3 KB) con métricas, grupo, ruta/decisiones y relato; se actualiza al reexportar |
| P3 · Copiar crónica al portapapeles | ⚠️ | Existe (`handleCopyChronicle`) pero **solo cableado al `EpilogueCard`**, no al botón de `Diario → Crónica y memoria` |
| Tests deterministas | ✅ | `action-economy` 3/3, `chronicle` + `declare-check-action-economy` 5/5, `remote-multiplayer` 5/5 |

Secuencia reproducida de punta a punta: join → claim → intro/Diario → acción hostil → `start_combat` (2× `explorador_espesura`) → turno de Theron → Proyectil mágico (mata al #1) → `combat_next_turn` → Ronda 2 → export de crónica.

---

## 2. Bugs priorizados

### P0-1 · `.env.local` desalineado con el provider: todos los turnos de DM fallan con 400
**Síntoma:** `POST /api/chat` → **400**
```json
{"error":"Proveedor LLM inválido \"google\". Solo está habilitado \"openrouter\".","code":"INVALID_PROVIDER"}
```
Afecta a anfitrión y jugadores: sin turno de DM no hay partida. La UI además imprime el JSON crudo en el hilo del chat ("Error en la solicitud").

**Causa:** `apps/web/.env.local` tenía `LLM_PROVIDER="google"` y `LLM_MODEL="gemini-3.5-flash-lite"`, mientras `parseProviderEnv` (`apps/web/lib/ai/provider.ts:38-55`) solo acepta `openrouter`. `apps/web/.env.example:13-14` ya trae los valores correctos (`openrouter` / `openrouter/free`).

**Aplicado en esta sesión (reversible):**
- `LLM_PROVIDER="openrouter"` y `LLM_MODEL="openrouter/free"`, alineados con `.env.example:13-14`.
- Verificado con `pnpm --filter @dungeons/web smoke:providers` → **PASS** (`openrouter/free` respondió en 17,9 s, llamó `resolve_check`, sin fugas de `thinking`/tool tags).
- Backups del original: `apps/web/.env.local.bak-smoke` (con `google`) y `.env.local.bak-smoke2` (con `openrouter` + `gemini-3.5-flash-lite`); ambos gitignored.
- El server recargó el env sin reinicio manual: `GET /api/game/campaigns` sigue en 200 y la campaña quedó intacta (v80).

**Seguimiento:** agregar validación temprana en `/api/chat` que devuelva un mensaje en español entendible en vez del error crudo, y opcionalmente un chequeo de arranque (`pnpm smoke:providers`) que falle si el `.env.local` no matchea `.env.example`.

---

### P1-2 · Turno del DM con 200 pero sin narración (mensaje solo con `reasoning`)
**Síntoma:** tras enviar la acción, el hilo mostraba la acción del jugador y nada más. El mensaje persistido quedó:
`parts: ["step-start", "reasoning"]`, con el razonamiento cortado a mitad de frase ("So Theron ju") y **sin parte `text` ni tool calls**. Al reintentar, el turno salió normal.

**Causa probable:** `MAX_OUTPUT_TOKENS=2048` (`apps/web/.env.local:35`, default en `apps/web/lib/guardrails/spend-cap.ts:74`) se consume entero por el razonamiento de los modelos con thinking; el texto final nunca se emite y el turno se persiste vacío.

**Sugerencias:**
- Subir `MAX_OUTPUT_TOKENS` (4096–8192) o desactivar reasoning para el tier free.
- Si el stream termina sin `text` ni tools, tratar el turno como fallo recuperable (no persistir el mensaje huérfano y reintentar una vez), o mostrar un aviso "El DM no pudo responder, reintentá" en lugar de silencio.

---

### P1-3 · Fuga de meta e internos al hilo narrado (visible para jugadores)
**Síntoma (texto real persistido como `text` del assistant):**
- Tablas de `suggest_actions` repetidas a mano: "Acciones sugeridas para Kael de Oakhaven (turno de Ronda 2)", "Resumen generado por suggest_actions", "(Clica [1], [2] o [3] o escribe tu propia intención.)".
- Encabezados con IDs internos: "**Narración – Escena `escena_01_orilla` (Orilla del Río Brumoso)**".
- Jerga de motor: "jugador *engine-rolled*", "resolveré con `resolve_check` / ataque".
- Números de pista ocultos de la escena ("Hay 2 pista(s) oculta(s) en esta escena") visibles en Diario.

**Nota:** no es un bug de render — el texto sale así del modelo (`parts[].text`), por lo que se corrige en `apps/web/agent/instructions.md` (prohibir restatear salidas de tools, mencionar IDs de escena/tools, y escribir siempre en segunda persona al grupo). El conteo de pistas ocultas conviene moverlo a un modo desarrollador o quitarlo del Diario del jugador.

---

### P2-4 · Copy/UX de sala remota
- `apps/web/components/game/game-sidebar.tsx:456` muestra **"Mesa local (3/5)"** dentro de una sala remota. Debería leer "Mesa remota (3/5)" (o el nombre de la campaña).
- El header sigue mostrando **"Invitado"** aunque el jugador tenga alias (`Ezequiel`): el chip de cuenta no refleja `displayName` de la sala.
- El diálogo **Sala no lista la cola grupal** (`components/game/room-dialog.tsx`): el jugador encola (o el anfitrión acumula) y no hay feedback de "1 de N acciones listas" en la UI, pese a que el backend sí la expone en `room.queue`.
- `CombatTracker` vive **dentro del panel Ficha** (`game-sidebar.tsx:437`): con el panel cerrado solo se ve un chip "Combate activo · Ronda N". Para una mesa remota conviene un acceso directo o mostrarlo en el HUD sin abrir el panel.

### P2-5 · Borrar de la cola devuelve 403 engañoso
Si la entrada ya fue consumida por el anfitrión, `DELETE /api/game/rooms/queue` responde **403 `FORBIDDEN` "No podés quitar esa acción de la cola."** (`apps/web/lib/game/store/supabase-store.ts:1999` y alrededores). Debería ser **404/409 "La acción ya fue enviada al DM"** y la UI debería refrescar la cola.

### P2-6 · Exportar desde Diario no copia al portapapeles
`handleCopyChronicle` existe en `apps/web/hooks/use-campaign-actions.ts:1264` y se pasa solo a `EpilogueCard` (`components/chat.tsx:1693-1694`). El botón de `game-sidebar.tsx:1918` recibe únicamente `onExportChronicle`. Fix: prop `onCopyChronicle` en `GameSidebar` (o botón secundario "Copiar Markdown" junto al `.md`) para cumplir FEATURES.md.

### P3-7 · Performance del polling remoto
Cada `GET /api/game/rooms/sync` tarda **3,0–4,3 s** y devuelve la campaña completa (pack, eventos, mensajes, memoria) aunque solo cambie un turno. El cliente pollea cada ~3 s, así que el polling queda casi continuo. Con 5 jugadores es carga sostenida sobre Supabase.
**Sugerencias:** payload incremental (`sinceSeq` solo de eventos/mensajes nuevos), ETag/`stateVersion` corto ya existe (`changed:false` responde liviano, pero igual tarda ~3 s), y cachear el pack (es estático por campaña).

---

## 3. Evidencia

- [`docs/smoke-2026-12-04/01-combate-tracker.png`](docs/smoke-2026-12-04/01-combate-tracker.png) — panel derecho con `CombatTracker`: Ronda 2, turno actual, chips Acción/Adicional/Reacción/Mov y lista con "Derrotado".
- [`docs/smoke-2026-12-04/02-diario-cronica.png`](docs/smoke-2026-12-04/02-diario-cronica.png) — Diario: escena, misión 1/4, Crónica y memoria (4 hechos), NPCs, finales alternativos.
- [`docs/smoke-2026-12-04/cronica-aguas-quietas-2026-12-04.md`](docs/smoke-2026-12-04/cronica-aguas-quietas-2026-12-04.md) — export real (10,3 KB) con métricas y decisiones.

---

## 4. Checklist para arrancar

1. [x] `apps/web/.env.local`: `LLM_PROVIDER="openrouter"`, `LLM_MODEL="openrouter/free"` — alineado con `.env.example` y verificado con `pnpm --filter @dungeons/web smoke:providers` (PASS).
2. [x] `/api/chat`: el cliente (`chat.tsx`) parsea el cuerpo del error y muestra solo el mensaje legible (antes imprimía el JSON crudo).
3. [x] `MAX_OUTPUT_TOKENS` a 4096 en `.env.local` + guarda de turno vacío (no se persiste) + `streamRetries`/`firstChunkMs`/`onStepError` + toast cliente.
4. [x] `instructions.md`: sección "Estructura de salida" (sin tablas de `suggest_actions`, sin IDs/tools/`engine-rolled`, sin encabezados meta, sin tokens de control).
5. [x] Pistas ocultas: el Diario del jugador ya no muestra el total (`N/2`); solo el conteo descubierto y un texto sin spoiler. El total queda en modo dev (`showDevEventLog`).
6. [x] "Mesa local" → "Mesa remota" vía prop `isRemoteRoom` (`game-sidebar.tsx` + `chat.tsx`).
7. [x] Chip "Invitado" **no** se cambió a propósito: es el tier de acceso (`getAccessTierLabel`), no la identidad de mesa. El alias ya se ve en Sala ("Ezequiel (vos)") y en el HUD. Si se quiere, va como subtítulo del chip de cuenta, no reemplazándolo.
8. [x] `room-dialog.tsx`: sección "Cola grupal" con autor, texto, estado (DM en pausa / próximo turno) y botón "Quitar" (propio o del host).
9. [x] `DELETE /api/game/rooms/queue`: entrada ya consumida → **409 `ALREADY_CONSUMED`**; ajeno → 403 (`types.ts`, `memory-store`, `supabase-store`, ruta, tests).
10. [x] `GameSidebar`: botón "Copiar crónica (Markdown)" cableado a `handleCopyChronicle`.
11. [ ] `sync`: payload incremental + caché del pack; medir con 5 pestañas.
12. [ ] Prueba de epílogo: partida corta hasta `escena_08_otra_orilla` y verificar métricas del `EpilogueCard` + copia al portapapeles.
13. [ ] Cubrir en vivo reacción/acción adicional (p. ej. *Escudo arcano* como reacción a un ataque enemigo) y `movementRemaining` al declarar desplazamiento.

---

## 4.b Bloque B aplicado (2026-12-04, Hermes)

Archivos: `components/game/game-sidebar.tsx`, `components/game/room-dialog.tsx`, `components/chat.tsx`, `lib/game/store/{types,memory-store,supabase-store}.ts`, `app/api/game/rooms/queue/route.ts`, `tests/remote-multiplayer.test.ts`.

Verificación: `tsc --noEmit` limpio · `eslint --max-warnings 0` limpio en los 7 archivos · **`vitest run` 123/123** (20 archivos) · UI en vivo con sesión real: "MESA REMOTA (3/5)", badge "0 pistas" sin denominador, botones Exportar/Copiar, y cola con entrada real + "Quitar" (el entry desapareció y `queue: 0` en la API).

Observaciones del paso en vivo:
- El botón "Quitar" queda en "Quitando…" ~8-10 s porque espera el `DELETE` + un `syncNow(true)` completo contra Supabase. Conviene no bloquear el botón hasta el sync (quitar optimista + reconciliar).
- Los cambios de cola hechos fuera de la app (API directa) no se reflejan hasta un broadcast o recarga: `use-room-sync` no pollea mientras Realtime está conectado. Si el host consume la cola, la UI de un jugador puede quedar desfasada hasta el próximo evento.
- El servidor de desarrollo (`task-145` de Antigravity) estaba caído al momento de verificar; se levantó `pnpm dev` de nuevo en `:3000`.

---

## 4.c AI SDK 7.1 + blindaje del stream (2026-12-04, Hermes)

**Upgrade:** `ai` 7.0.176 → **7.1.0** (minor; `@openrouter/ai-sdk-provider@3.1.0` declara peer `ai ^7.0.0`, sin conflictos). `pnpm-workspace.yaml` sumó 3 entradas de `minimumReleaseAgeExclude` (bookkeeping de pnpm 11).

Lo que 7.1 resuelve de nuestros bugs, y cómo quedó aplicado en `app/api/chat/route.ts`:

- `streamRetries: 2` — un error del proveedor a mitad de stream reejecuta **solo el step fallido**, conservando steps y texto ya emitidos (antes: turno truncado sin recuperación).
- `timeout: { firstChunkMs: 20_000 }` — corta un step que abre stream y no emite contenido.
- `onStepError` — log `chat_step_error` (provider/modelo/detalle) cuando un step falla sin resultado; antes ese caso era invisible.
- **Guarda de turno vacío** en `toUIMessageStream.onFinish`: si el mensaje final no tiene `text` con contenido ni partes `tool-*`, **no se persiste** y se loguea `chat_empty_turn` (antes quedaba un assistant con solo `reasoning` envenenando el historial).
- `MAX_OUTPUT_TOKENS` 2048 → **4096** en `.env.local` (el reasoning de los modelos free se comía el presupuesto).
- Cliente (`chat.tsx`): el error de `useChat` se muestra parseado (`{"error":"..."}` → mensaje legible) y, si un turno termina sin narración, aparece un toast "El DM no completó el turno" en vez de silencio.

**Verificación:** `tsc --noEmit` limpio · `eslint --max-warnings 0` limpio · `vitest run` **123/123** · **`pnpm build` de producción OK** (25 rutas) · turno real en campaña de prueba: 3 steps (investigate + suggest_actions) + **321 caracteres de narración**, sin turno vacío y sin errores de consola. Campaña de prueba eliminada al terminar.

**Pendiente del Bloque A:** A1 (que el anfitrión fije modelo/razonamiento de la sala y los invitados hereden en solo lectura) y A3 (reglas en `instructions.md` contra tablas de `suggest_actions`, IDs de escena y `engine-rolled`). Ambas siguen sin tocar.

---

## 4.d Bloque A aplicado (2026-12-04, Hermes) — DSML, reasoning y prompt

Completa A2 y A3; **A1 (modelo/razonamiento por sala) queda pendiente** porque exige columnas nuevas en `campaigns` (migración Drizzle) y es una decisión de producto por costos.

- **Fuga DSML (`<|DSML|invoke name="update_npc">…`) eliminada en tres capas:**
  - `lib/ai/sanitize-output.ts` nuevo: `stripModelControlTokens()` + `createControlTokenTransform()` (TransformStream que descarta el bloque aunque llegue partido entre deltas, soporta `|` y `｜`).
  - `/api/chat`: `experimental_transform` en `streamText` (el jugador nunca lo ve en vivo) y sanitizado antes de persistir.
  - Historial y render: `conversation.ts` limpia filas viejas antes de ir al prompt; `chat-message.tsx` limpia al dibujar.
- **`openrouter/free` con reasoning apagado explícito** (`provider.ts`). Evidencia empírica contra OpenRouter con el mismo prompt: sin el flag → **0 caracteres** de texto y 32 tokens consumidos; con `reasoning:{enabled:false}` → `ok` en 2 tokens. Test actualizado (`guardrails.test.ts`) con esa justificación.
- **Prompt:** `instructions.md` gana "Estructura de salida" (prohibido repetir outputs de tools, IDs, slugs, `engine-rolled`, encabezados meta y tokens de control).
- **Cliente:** error del server parseado y toast de "turno sin narración".

**Verificación:** `tsc --noEmit` limpio · `eslint --max-warnings 0` limpio · `vitest run` **130/130** (21 archivos, incluye 7 tests nuevos del sanitizer) · `pnpm build` OK · turno real con `openrouter/free`: 489 caracteres de narración, **sin partes `reasoning`** (flag funcionando), sin DSML en el mensaje ni en la UI, sin errores de consola. Campaña de prueba borrada.

---

## 5. Estado en que quedó la partida

Campaña `Aguas Quietas #1` en `exploracion`, `stateVersion 80`, sin cola pendiente, Theron reclamado por la sesión de invitado de esta prueba. En memoria hay un hecho de prueba previo (`"Pista smoke test"`) y el hito de combate. El combate de la Ronda 1-2 quedó cerrado por el DM; el Explorador de la Espesura #1 murió y el #2 sigue con 16/16 PG.
