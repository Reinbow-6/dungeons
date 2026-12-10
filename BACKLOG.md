# BACKLOG — Dungeons

Lista viva de bugs, features y deuda. Cada ítem tiene **evidencia** (archivo:línea o "no existe"),
**criterio de aceptación** y de qué **depende**, para que no se pierda ni se re-discuta.

Convenciones: tamaño **S** < 1 día · **M** 1–3 días · **L** 3–7 días · **XL** > 1 semana.
Estado: `nuevo` · `en curso` · `bloqueado` · `hecho` · `descartado`.

Última actualización: **2026-12-10** — cierra `HUD-03` (tablero fase 1) + fixes de playtest UXFF, agrega **Tanda 4 (Auditoría)** + `HUD-05` + `UX-01`, y **Tanda 5 (compilador de packs)** con `PACK-01..03` + `LOOK-01`.

---

## Tanda 0 — Bugs baratos (una tarde, sin diseño de por medio)

### BUG-01 · El modo pausado se desactiva al enviar la ronda
- **Evidencia:** `apps/web/components/chat.tsx:1277-1284` — `handleFlushPaused` vacía la cola **y**
  apaga `pausedMode` (local) o `room.paused` (remoto).
- **Qué hacer:** vaciar la cola, mantener el modo. (Se pausa una vez por sesión, no por ronda.)
- **Aceptación:** con el modo pausado activo, enviar la ronda deja el modo activo y la cola vacía;
  en remoto, `room.paused` sigue `true` para todos.
- **Tamaño:** S.

### BUG-02 · `/hechizo` no resuelve nombres en inglés (caso real: `faerie-fire`)
- **Evidencia:** `direct-commands.ts:237-239` arma el id con `args.join("-")`; `cast-spell.ts:34` y
  `spells.ts:526` normalizan a slug y buscan **clave exacta** en `CORE_SPELLS_521` (que usa
  `nameEs`, p. ej. *Fuego feérico*) y después en el índice SRD (inglés).
- **Respuesta a "¿queda en inglés?":** no. El catálogo está **mezclado** y el matcher no traduce
  entre los dos mundos; `faerie-fire` existe en el SRD pero su nombre español no está todavía en
  `translations-es.ts`, así que ningún lado lo encuentra escrito así.
- **Qué hacer:** tabla de alias (`index` SRD ↔ `nameEs` ↔ variantes sin acento/artículo) + fuzzy
  (prefijo único, distancia ≤ 2) + error útil: "no conocés *Fuego feérico*" / "te falta prepararlo".
- **Aceptación:** `/hechizo faerie-fire`, `/hechizo fuego feerico` (sin tilde),
  `/hechizo Fuego Feérico @Miro` y `/hechizo fuego` resuelven; un hechizo desconocido devuelve el
  nombre más parecido. Test con 10 variantes reales.
- **Tamaño:** M.

### BUG-06 · Un fallo de resolución deja el turno trabado (deadlock)
- **Evidencia:** el caso de `faerie-fire`: al no resolver el hechizo, el agente pidió una tirada, el
  jugador cargó el número y el motor contestó "no tenés ese hechizo", quedando **esperando un check
  que ya no existe**. No hay cancelación ni timeout.
- **Por qué es más grave que BUG-02:** convierte un error de nombres en una partida detenida.
- **Qué hacer:** (a) una resolución fallida **no** debe emitir pedido de tirada; (b) todo pedido
  pendiente tiene `timeout` (2 min) y botón **"Cancelar tirada"**; (c) un resultado sin pedido vivo
  se descarta con un toast, no bloquea.
- **Aceptación:** forzar un fallo de resolución en plena escena deja el juego jugable; el pedido
  vencido se cierra solo y el siguiente mensaje se procesa normal.
- **Tamaño:** M.

### BUG-03 · Idioma de conjuros inconsistente
- **Evidencia:** `packages/rules/src/spells.ts` tiene `nameEs` en el catálogo core;
  `packages/srd/src/translations-es.ts` cubre solo una parte del SRD (de ahí `faerie-fire` sin
  traducir). No existe `spellDisplayName(id)`: cada capa elige el nombre que encuentra.
- **Qué hacer:** una sola función `spellDisplayName(id)` usada por UI, comandos, registro y prompt;
  completar `translations-es.ts` con los que faltan (script que liste los que no tienen traducción).
- **Aceptación:** 0 hechizos sin nombre en español en el catálogo; test que falla si aparece uno nuevo.
- **Tamaño:** S–M.

### BUG-04 · Pasar turno de PNJ no es determinista
- **Evidencia:** `packages/rules/src/combat.ts` expone `turnIndex` y `COMBAT_TURN_ADVANCED`, pero
  avanzar el turno depende del agente cuando el NPC actúa.
- **Qué hacer:** botón **"Pasar turno"** en el ribbon (acción de mesa, sin LLM) que emite
  `COMBAT_TURN_ADVANCED`; el DM narra después, no decide el orden.
- **Aceptación:** con un PNJ activo, el botón avanza el turno siempre, sin llamada al modelo.
- **Tamaño:** M. **Depende de:** HUD-02 (el ribbon donde vive el botón).

### UI-01 · "Partida nueva" abre formulario en vez del welcome
- **Evidencia:** `apps/web/components/game/welcome-screen.tsx` (multi-paso) y el handler de
  `new-chat-button.tsx` abren el flujo de creación directamente.
- **Qué hacer:** "Partida nueva" navega a la welcome (paso 1); el formulario es el paso 2.
- **Aceptación:** desde una campaña activa, "Partida nueva" muestra la portada con el stepper en 1.
- **Tamaño:** S.

### UI-02 · La app arranca en welcome, con "Cargar partida"
- **Evidencia:** hoy `page.tsx` resuelve la última campaña y entra directo.
- **Qué hacer:** portada siempre primero; si hay campañas, botón secundario **"Cargar partida"**
  (lista de campañas) + acceso al selector del header.
- **Aceptación:** primer render = welcome para usuario nuevo y recurrente; "Cargar partida" lleva a
  la lista con la última campaña primero. **Tamaño:** S–M.

---

## Tanda 1 — Motor y reglas

### FEA-01 · Tiradas manuales: salvación, iniciativa y daño
- **Definición del dueño:** no es automatizar; es **dar entrada manual** a esas tres tiradas (modo
  híbrido: dados físicos, el jugador carga **solo el valor de los dados** —d20 en salvación/iniciativa
  y los dados de daño correspondientes en daño, p. ej. `1d8`, `2d6`— y el motor suma los modificadores
  cuando corresponda).
- **Evidencia:** el motor ya resuelve — `resolveSave` (`resolvers.ts:353`), `resolveDamageRoll`
  (`:1296`), iniciativa en `startCombat` (`combat.ts:499`), y `declare-check` acepta
  `purpose: "save" | "attack"` (`app/api/game/declare-check/route.ts:334`). Falta **superficie**.
- **Qué hacer:** tarjeta de tirada con tres modos (Salvación / Iniciativa / Daño); el jugador
  escribe el resultado bruto de los dados, el motor suma modificadores, valida contra CD/CA y emite el evento.
  Respeta `rollAuthority: "player-declared"` para que no haya doble resolución.
- **Aceptación:** en híbrido las tres se cargan a mano (solo dados) y quedan en `event_log`; en digital las
  mismas tarjetas tiran solas con el mismo formato de resultado.
- **Tamaño:** M.

### SYS-01 · Motor v2 "Dice" (Beta) para usuarios whitelist
- **Definición del dueño:** el flag es **por usuario**. Un whitelisted ya accede a modelos de pago
  (DeepSeek), TTS y STT; ahora suma **motor v2 ("Dice")**. Con v2 activo **no se pueden cambiar Pass 1 /
  Pass 2** desde la plataforma, y el selector de modelos debe mostrar **el nombre del motor** (*"Dice v2 · Beta"*) en
  lugar de los modelos sueltos.
- **Evidencia:** `lib/models.ts:3` (`ModelAccessTier = "free" | "whitelisted"`) y
  `lib/auth/whitelist.ts` ya resuelven el tier por request: el gate no es trabajo nuevo.
- **Qué hacer:** flag `engineV2` en el perfil; el selector muestra *"Dice v2 · Beta"* como opción única con
  badge "Beta"; el servidor fija Pass 1/Pass 2 e **ignora** lo que mande el cliente.
- **Aceptación:** no-whitelisted no puede activarlo ni por API (403 explícito); el whitelisted lo ve
  como *"Dice v2 · Beta"*; con v2 activo el request viaja con los dos pases fijados y la campaña guarda
  `engine: "v2"`.
- **Tamaño:** M.

### FEA-02 · Sala remota: switches de modelo, razonamiento y modo
- **Evidencia:** `apps/web/components/game/room-dialog.tsx` no expone ninguno; el modo
  digital/híbrido se cambia fuera de la sala.
- **Qué hacer:** tres controles de anfitrión al crear/editar la sala, con los valores guardados en
  `room` y aplicados a todos los jugadores (hoy `hostOverrideActive` existe para el modelo).
- **Aceptación:** al abrir sala, el anfitrión fija los tres; un jugador que entra los ve en modo
  lectura, y no puede sobreescribirlos. **Tamaño:** M.

---

## Tanda 2 — HUD y navegación

### HUD-01 · Registro de eventos en lenguaje natural · `hecho`
- **Evidencia:** `apps/web/lib/game/event-description.ts`, `apps/web/lib/game/event-toast.ts` y `apps/web/components/game/event-log.tsx`.
- **Qué hacer:** extraer `describeGameEvent(event) → {texto, tono}` a un módulo compartido; usarlo
  en los toasts y en un `<EventLog>` nuevo. Filtra `visibility !== "public"`.
- **Aceptación:** pestaña Registro agrupada por ronda, con color por tono (éxito/daño/condición/
  tirada) y la tirada al costado. Snapshot con 10 eventos reales. **Nunca texto generado por LLM.**
- **Tamaño:** S–M.

### HUD-02 · Combate visible: ribbon de iniciativa + banner · `hecho`
- **Evidencia:** `apps/web/components/game/combat-ribbon.tsx` (`CombatRibbon` + `CombatStartBanner`) y `apps/web/components/chat-message.tsx`.
- **Qué hacer:** ribbon arriba del HUD con orden **fijo** por iniciativa (no rotar), activo
  destacado + "siguiente" marcado; enemigos en rojo solo en nombre/punto/barra; banner
  "Comenzó el combate" en el hilo.
- **Aceptación:** en combate, el turno activo y los PG de cada enemigo se leen sin abrir la ficha.
- **Tamaño:** M.

### UI-03 · Reestructuración de navegación (variante A+C) · `hecho`
- **Evidencia:** `apps/web/components/game/campaign-selector.tsx`, `apps/web/components/game/chat-header.tsx`, `apps/web/components/settings-panel.tsx` (modal centrado), `apps/web/components/chat.tsx` (sin `CampaignSidebar` ni `PartyHud` flotante).
- **Qué hacer:** según la variante elegida en `docs/design-audit-2026-12-05/mockup-navegacion.html`:
  selector de campaña en el header, ajustes como modal centrado, party dentro del HUD, borrar el
  drawer de campañas. **Tamaño:** L.

### UI-04 · "Usuario está escribiendo…" **en partida** · `hecho`
- **Definición del dueño:** en la mesa, no en un chat. Mismo lenguaje visual que el estado del
  narrador: quién está escribiendo, junto a su nombre/avatar en el HUD.
- **Evidencia:** `apps/web/lib/game/typing-presence.ts`, `apps/web/hooks/use-room-sync.ts`, `apps/web/components/prompt-form.tsx`, `CombatRibbon`, `GameSidebar` y `ChatHeader`.
- **Qué hacer:** evento `typing` por el mismo canal, throttle 2 s, expira a los 5 s sin renovarse; se
  pinta junto al actor en el ribbon y en la lista de party. Solo con 2+ humanos (en local no aplica).
- **Aceptación:** dos pestañas en la misma sala: escribir en una muestra "Miro está escribiendo…" en
  la otra en <1 s y desaparece a los 5 s; al cerrar la pestaña, presence lo limpia.
- **Tamaño:** S.

### UI-05 · Iconografía de conjuros por escuela + avatares · `hecho`
- **Definido:** dados ya existen. Se acepta **ícono por escuela + tipo de efecto** (no 300
  ilustraciones).
- **Alcance:** 8 escuelas × 3 tipos de efecto → set ≤ 24 íconos, más un glifo de tipo
  (ataque / salvación / utilidad). Avatares = inicial + color determinístico por id, con imagen
  opcional para PJ y PNJ de memoria.
- **Evidencia:** `spell-icons.tsx`, `die-icon.tsx` y `avatar.tsx` integrados en `ChatHeader`, `GameSidebar`, `CharacterSheetDialog`, `CombatRibbon`, `EventLog`, `HybridCheckCard`, `PromptForm`, `ToolParts` y `ChatMessage`.
- **Aceptación:** cualquier conjuro del catálogo resuelve ícono sin asset faltante; un PJ sin imagen
  muestra inicial + color estable entre sesiones. **Tamaño:** M (íconos) + S (avatar) + L (reestructuración).

---

## Tanda 3 — Superficies nuevas

### HUD-03 · Tablero por coordenadas (fase 1: pizarra) · `hecho`
- **Evidencia:** `packages/rules/src/board.ts`, `apps/web/app/api/game/board/route.ts`, `apps/web/agent/tools/move-combatant.ts`, `apps/web/components/game/tactical-board.tsx` y panel lateral derecho del rework workbench (`app-sidebar.tsx`, `game-sidebar.tsx`, `settings-panel.tsx`).
- **Qué hacer:** `x,y` opcional en el combatiente, overlay/panel derecho con grilla, drag de
  jugadores y DM, tap-to-move, regla de medición 5e y tiza visual opcional. **Sin** línea de visión, muros, niebla ni plantillas.
- **Aceptación:** dos jugadores ven las mismas posiciones tras mover una ficha; el DM recibe en su
  contexto un resumen textual ("Alba a 3 casillas del lobo"). **Tamaño:** L.
- **Fase 2 (no ahora):** validar movimiento contra `movementRemaining` y alcance de ataques.

### HUD-04 · Chat de mesa (solo jugadores)
- **Evidencia:** rooms y `party-messages.ts` existen para el chat con el DM; no hay canal aparte.
- **Qué hacer:** pestaña Mesa con input propio, persistida en la campaña, visible solo con 2+
  humanos. **Regla dura:** nunca comparte el composer del DM ni entra al prompt del LLM.
- **Aceptación:** un mensaje de mesa no aparece en el contexto del DM; al reentrar, el historial
  está completo. **Tamaño:** L (tabla + realtime + no leídos).

### UI-06 · Prueba de flujo con usuario nuevo
- **Definición:** el paraguas de UI-01/02/03 y FEA-01, ejecutado como prueba, no como ticket.
- **Criterio:** alguien que nunca jugó D&D crea campaña, elige PJ y tira su primer dado en **≤ 5
  pasos y sin abrir ajustes**.
- **Aceptación:** sesión observada y cronometrada; se anotan los puntos de duda y salen ítems nuevos.
  **Tamaño:** S.

### HUD-05 · Panel lateral redimensionable · `nuevo`
- **Evidencia:** `apps/web/components/game/game-sidebar.tsx` y `apps/web/components/chat.tsx` usan un ancho fijo en `lg+` para el HUD derecho (Ficha / Diario / Tablero).
- **Qué hacer:** manija vertical de arrastre (`cursor-col-resize`) en el borde izquierdo del panel lateral en desktop (`lg+`), con ancho acotado (p. ej. `320px–680px`), teclado accesible y persistencia en `localStorage` (vía `useSyncExternalStore` para cumplir `react-hooks/set-state-in-effect`).
- **Aceptación:** arrastrar el borde redimensiona suave sin seleccionar texto, mantiene la geometría recta (`1px`), respeta el mínimo/máximo y conserva el ancho tras recargar.
- **Tamaño:** S.

### UX-01 · Botón "Continuar narración" cuando el modelo se traba · `nuevo`
- **Evidencia:** `apps/web/lib/game/conversation.ts:359-366` ya permite continuar turnos del asistente que ejecutaron tools pero quedaron sin texto narrativo; falta dispararlo desde la UI (y cubrir también cortes a mitad de párrafo o stream abortado).
- **Qué hacer:** mostrar un botón discreto **"Continuar narración"** al pie del último mensaje del DM (o en el estado de error/corte del turno) cuando el turno terminó incompleto, vacío de texto o se interrumpió, enviando una continuación sin duplicar tiradas ni contaminar el historial del jugador.
- **Aceptación:** si el stream se corta, el modelo se frena tras ejecutar tools o el jugador pide continuar un turno trunco, un clic reanuda la narración en el mismo mensaje del asistente (en `v1` y `v2`, local y remoto).
- **Tamaño:** S–M.

---

## Tanda 4 — Auditoría 2026-12-10 (estabilidad, seguridad y limpieza)

Plan ordenado para resolver los 19 hallazgos de `/ponytail-audit` en bloques chicos y verificables.

### AUD-01 · Desbloquear `pnpm` y registrar migraciones 0008/0009 · `hecho` (Prioridad 0)
- **Hallazgos:** #1, #2, #16.
- **Evidencia:** `pnpm-workspace.yaml:4-7` (`set this to true or false` rompe `pnpm test/typecheck/build`); `apps/web/drizzle/meta/_journal.json` corta en `0007` y omite `0008_campaign_engine.sql` y `0009_room_settings.sql`; `eng.traineddata` (5.2 MB) sin ignorar en `.gitignore` y 37 PNGs de auditoría (10.5 MB) en `docs/`.
- **Qué hacer:** definir `allowBuilds` booleanos en `pnpm-workspace.yaml` (o sacar `packages/pdf2pack` del workspace hasta terminarlo); agregar `0008` y `0009` a `drizzle/meta/_journal.json`; borrar `eng.traineddata`, sumar `*.traineddata` (y `.worktrees/`) a `.gitignore` y limpiar PNGs temporales de `docs/`.
- **Aceptación:** `pnpm typecheck`, `pnpm test` y `pnpm --filter @dungeons/web db:migrate` corren limpios sin flags extra.
- **Tamaño:** S.

### AUD-02 · Arreglar tools interactivos y spend cap en Dice v2 · `nuevo`
- **Hallazgos:** #3, #9, #10.
- **Evidencia:** `apps/web/agent/dice-engine.ts:335-338` descarta `declare_check` y `ask_user` porque no tienen `toolResults`; `apps/web/app/api/chat/route.ts:926-942` emite `tool-output-available` siempre y `1048-1093` no llama a `recordSpendUsagePersistent`; `campaigns/route.ts:128-146`, `rooms/join/route.ts:114-132` y `rooms/sync/route.ts:91-108` omiten `engine`.
- **Qué hacer:** conservar llamadas pendientes de `declare_check`/`ask_user` en Pass 1.5 y emitir solo `tool-input-available` en el stream (corrigiendo `dice-engine.test.ts`); sumar `recordSpendUsagePersistent` al `onFinish` de v2; extraer un serializer único de campaña que incluya `engine`.
- **Aceptación:** modo Híbrido y `ask_user` funcionan en Dice v2 con test real sin `toolResults` falsos; los tokens de v2 cuentan para el cupo diario; recargar o sincronizar sala mantiene `engine: "v2"`.
- **Tamaño:** M.

### AUD-03 · Cerrar huecos de permisos y abuso en salas, economía y packs · `nuevo`
- **Hallazgos:** #4, #5, #6, #11, #18.
- **Evidencia:** `rollback_to_event` accesible a no-anfitriones vía `/api/chat` (`agent.ts:706-774`, `supabase-store.ts:1009-1021`); `claimActor` acepta `reclaim: true` sin prueba y borra al miembro activo (`rooms/claim/route.ts:15`, `supabase-store.ts:1853-1898`); `/api/game/economy:443-463` y `/api/game/level-up:115-142` permiten oro infinito, precios arbitrarios y `milestone: true` a no-anfitriones; `POST /api/game/packs` sin rate limit ni tope de cantidad; retry de `board/route.ts:268-303` saltea `checkBoardPermission`.
- **Qué hacer:** bloquear `rollback_to_event` y `rollbackCampaign` a solo anfitrión; sacar self-`reclaim` no autenticado (dejar reasignación al anfitrión o usar token firmado); exigir anfitrión en `milestone: true`, `goldDelta` libre y precios fuera de catálogo; aplicar `checkRateLimitPersistent` + límite por invitado en `/api/game/packs`; re-validar permisos tras recargar en `board/route.ts`.
- **Aceptación:** tests de regresión confirman `403` para cada intento no autorizado y `429` en spam de `/api/game/packs`.
- **Tamaño:** M.

### AUD-04 · Integridad de datos: transferencias atómicas, `autoRoll` e intro sin duplicados · `nuevo`
- **Hallazgos:** #7, #8, #12.
- **Evidencia:** `economy/route.ts:394-411` hace débito y crédito en 2 transacciones separadas; `declare-check/route.ts:623,701,824,973,1279,1425` pasa `declared` vacío con `autoRoll: true`; `supabase-store.ts:893-926` chequea `messages.length > 0` fuera de transacción en `seedOpeningIntro`.
- **Qué hacer:** emitir un único evento `CURRENCY_CHANGED` con ambos `goldChanges`; unificar el manejo de `!isAutoRoll` en `declare-check`; re-chequear intro dentro de la transacción (o índice único parcial).
- **Aceptación:** transferencia P2P escribe 1 solo evento atómico; `autoRoll: true` funciona o rechaza explícitamente en los 9 propósitos; dos llamadas paralelas a `/intro` insertan un único mensaje.
- **Tamaño:** S–M.

### AUD-05 · Tests de `SupabaseGameStore` y fin de replays redundantes · `nuevo`
- **Hallazgos:** #13, #14.
- **Evidencia:** 0 tests ejecutan `SupabaseGameStore` (2,472 líneas) y ya derivó de `InMemoryGameStore`; `loadCampaign` re-ejecuta `reduceEvents` desde seq 0 en cada request (sin leer `game_state_snapshots.state`) y `memory/route.ts` lo llama 3 veces por clic.
- **Qué hacer:** agregar suite de contrato contra Postgres para operaciones críticas del store; reemplazar los 2×/3× `loadCampaign` en `memory`, `messages`, `mode` y `npcs` por consultas directas; actualizar/leer `game_state_snapshots.state` o eliminar la columna sin uso.
- **Aceptación:** suite de `SupabaseGameStore` pasa en Postgres real y editar/borrar un recuerdo hace 1 lectura ligera en vez de 3 replays completos.
- **Tamaño:** M–L.

### AUD-06 · Limpieza de código muerto, duplicación y dependencias · `nuevo`
- **Hallazgos:** #15, #17, #19.
- **Evidencia:** 5 componentes sin referencias (`campaign-selector.tsx`, `party-builder.tsx`, `class-icon.tsx`, `sound-toggle.tsx`, `theme-toggle.tsx` = 1,410 líneas); wrapper `commitEventWithRetry` sin retry real (`operations.ts:24-42`); 9 bloques repetidos en `declare-check/route.ts` y ~250 líneas duplicadas entre v1/v2 en `chat/route.ts`; `dotenv` en `dependencies`, `shiki` para chat sin código, y packs sin usar en `sensory-ui`.
- **Qué hacer:** borrar los 5 componentes muertos y `commitEventWithRetry`; extraer helper común en `declare-check` y callbacks compartidos en `chat/route.ts`; mover `dotenv` a `devDependencies` y podar `shiki` / packs no usados de `sensory-ui`.
- **Aceptación:** `-2,200` a `-4,400` líneas con `typecheck`, `eslint --max-warnings 0` y toda la suite verde.
- **Tamaño:** M.

---

## Tanda 5 — Compilador de packs (pdf2pack / M2)

### PACK-01 · Asignación de textos de lectura por llamada dedicada · `nuevo`
- **Evidencia:** `scripts/chapter-synthesis.mjs` — `verifyReadAloud` acepta 4/14 con haiku y 2/15 con sonnet porque **el modelo parafrasea** en vez de copiar; `attachReadAloud` (umbral 0.3) no alcanza en la muestra.
- **Qué hacer:** una llamada por caja detectada: "¿a qué escena de esta lista pertenece este párrafo?", salida `{sceneTitle}`. El texto se copia de la fuente, nunca del modelo.
- **Aceptación:** cada caja detectada en el rango queda en exactamente una escena y el texto es idéntico al extraído.
- **Tamaño:** S. **Depende de:** nada.

### PACK-02 · Tests de `pdf2pack` con fixtures · `nuevo`
- **Evidencia:** `packages/pdf2pack` no tiene tests; tres bugs (página `markdown` vs `text`, `nameEs`, cajas duplicadas) los habría atrapado un fixture de 3 páginas.
- **Qué hacer:** fixtures (dos columnas / tabla / escaneada) + snapshot de `statblock`, `abilityTable` y `readAloud`.
- **Aceptación:** `pnpm --filter @dungeons/pdf2pack test` corre en CI y falla si cambia la salida.
- **Tamaño:** S.

### PACK-03 · Una sola fuente de bestiario · `nuevo`
- **Evidencia:** `packages/srd/src/aguas-quietas-bestiary.ts` duplica las criaturas de `packages/rules/src/adventures/aguas-quietas.ts` (`explorador_espesura`, `necrofago_de_rio`, `comandante_mireia`).
- **Qué hacer:** el `AdventurePack` es la fuente; `packages/srd` recibe las criaturas de campaña del pack en vez de hardcodearlas.
- **Aceptación:** `lookupRules` devuelve las criaturas de campaña sin hardcodeo y el dedupe del tool deja de ser necesario.
- **Tamaño:** M.

### LOOK-01 · Endurecer `lookup_rules` · `nuevo`
- **Evidencia:** `packages/srd/src/catalog.ts:743` — `scoreMatch` compara el query entero por substring; sin sinónimos, sin fuzzy, `[]` silencioso; los monstruos SRD salen sin ataques.
- **Qué hacer:** (1) tokenizar y exigir AND de tokens ≥3 chars + sinónimos ES desde `translations-es.ts`; (2) `server_event: lookup_rules_miss` + `hintEs` cuando no hay resultados; (3) `mode: "summary" | "full"` con tope de chars y ataques/traits para monstruos SRD; (4) parámetro `index` para lookup determinista.
- **Aceptación:** "veneno" encuentra `poisoned`; "salvar contra miedo" devuelve `frightened`; un typo devuelve `hintEs` en vez de `[]`.
- **Tamaño:** S (cada punto por separado).

## Orden propuesto

| Tanda | Contenido | Por qué primero |
|---|---|---|
| 0 | BUG-01, 02, 06, 03, 04 · UI-01, UI-02 | Todos S/M y se ven al instante; **BUG-06 es el que puede arruinar una partida** |
| 1 | FEA-01, SYS-01, FEA-02 | Reglas, acceso y configuración de sala |
| 2 | HUD-01, HUD-02, UI-03, UI-04 | Lo que más se nota en la mesa |
| 3 | HUD-03, HUD-04, HUD-05, UX-01, UI-06 | Superficies nuevas y mejoras de flujo en mesa |
| 4 | AUD-01 → AUD-06 | Desbloquear build/migraciones, corregir Dice v2 y cerrar seguridad antes de limpiar deuda |
| 5 | PACK-01, PACK-02, LOOK-01, PACK-03 | Cerrar la cobertura de `readAloudEs`, blindar el extractor con tests y arreglar el lookup de reglas |

## Decisiones cerradas

1. **SYS-01:** el motor v2 se llama **Dice** (*"Dice v2 · Beta"*).
2. **FEA-01:** el jugador carga **solo el valor de los dados** (d20 o dados de daño) y el motor suma los modificadores cuando corresponda.
3. **Retirados por ahora:** `BUG-05` (sin reproducir) y `FEA-03` (idea aún en desarrollo).
4. **PACK:** `readAloudEs` se toma **solo** de los párrafos que el módulo marca como lectura. Si una escena no tiene caja, el campo se omite; no se deriva del resumen (decisión de producto, 2026-12-10).
5. **PACK:** el pack se compila por capítulo (M2), no en un monolito con destilado: el destilado comprimía dos veces y perdía las cajas y las compuertas.

## Descartado / no hacer (para no volver a discutirlo)

- **Registro o resúmenes generados por LLM:** contradicen al motor y cuestan por evento.
- **Tablero con visión, muros o plantillas de área:** es un VTT (Foundry), no este producto.
- **Rotar la lista de iniciativa:** se pierde de vista a quién le toca; se fija y se resalta.
- **Chat de mesa en solitario:** no hay a quién hablarle.
- **Derivar `readAloudEs` del resumen con el modelo:** el texto deja de ser la voz del módulo. Ya se probó (v3, 10/10 derivados) y se descartó.
- **Compartir el composer entre DM y mesa:** un mensaje mal dirigido no se puede recuperar.
