# BACKLOG — Dungeons

Lista viva de bugs, features y deuda. Cada ítem tiene **evidencia** (archivo:línea o "no existe"),
**criterio de aceptación** y de qué **depende**, para que no se pierda ni se re-discuta.

Convenciones: tamaño **S** < 1 día · **M** 1–3 días · **L** 3–7 días · **XL** > 1 semana.
Estado: `nuevo` · `en curso` · `bloqueado` · `hecho` · `descartado`.

Última actualización: **2026-12-19** — **Tanda 10 Fase 1 (`RUL-06` Niveles 2–5) en `hecho`** — registro de cobertura auditable (`feature-coverage.ts`), 4 *Origin Feats* SRD 5.2.1 asignados por trasfondo, pasivos de Nv. 2–5 (`unarmored_movement`, `fast_movement`, `jack_of_all_trades`, `danger_sense`, `athlete`, `cunning_action`, `fast_hands`), 15 rasgos activos/reacciones en `use_feature` (`action_surge`, `tactical_mind`/`tactical_shift`, `steady_aim`, `uncanny_dodge`, `reckless_attack`, `channel_divinity`, `monks_focus`, `uncanny_metabolism`, `deflect_attacks`, `wild_shape` con 4 formas curadas, `font_of_magic`, `magical_cunning`, `lucky`, `cutting_words`, `lands_aid`), 12 subclases oficiales SRD 5.2.1 a Nv. 3 (`subclasses.ts`) y UI en `LevelUpDialog` / `CharacterCreatorDialog` / `CharacterSheetDialog`. *(Anterior: Tanda 9 completa `RUL-01`–`RUL-05` en `hecho`.)*

---

## Tanda 0 — Bugs baratos (una tarde, sin diseño de por medio)

### BUG-01 · El modo pausado se desactiva al enviar la ronda · `hecho`
- **Evidencia:** `apps/web/components/chat.tsx:1277-1284` — `handleFlushPaused` vacía la cola **y**
  apaga `pausedMode` (local) o `room.paused` (remoto).
- **Qué hacer:** vaciar la cola, mantener el modo. (Se pausa una vez por sesión, no por ronda.)
- **Aceptación:** con el modo pausado activo, enviar la ronda deja el modo activo y la cola vacía;
  en remoto, `room.paused` sigue `true` para todos.
- **Tamaño:** S.

### BUG-02 · `/hechizo` no resuelve nombres en inglés (caso real: `faerie-fire`) · `hecho`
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

### BUG-06 · Un fallo de resolución deja el turno trabado (deadlock) · `hecho`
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

### BUG-03 · Idioma de conjuros inconsistente · `hecho`
- **Evidencia:** `packages/rules/src/spells.ts` tiene `nameEs` en el catálogo core;
  `packages/srd/src/translations-es.ts` cubre solo una parte del SRD (de ahí `faerie-fire` sin
  traducir). No existe `spellDisplayName(id)`: cada capa elige el nombre que encuentra.
- **Qué hacer:** una sola función `spellDisplayName(id)` usada por UI, comandos, registro y prompt;
  completar `translations-es.ts` con los que faltan (script que liste los que no tienen traducción).
- **Aceptación:** 0 hechizos sin nombre en español en el catálogo; test que falla si aparece uno nuevo.
- **Tamaño:** S–M.

### BUG-04 · Pasar turno de PNJ no es determinista · `hecho`
- **Evidencia:** `packages/rules/src/combat.ts` expone `turnIndex` y `COMBAT_TURN_ADVANCED`, pero
  avanzar el turno depende del agente cuando el NPC actúa.
- **Qué hacer:** botón **"Pasar turno"** en el ribbon (acción de mesa, sin LLM) que emite
  `COMBAT_TURN_ADVANCED`; el DM narra después, no decide el orden.
- **Aceptación:** con un PNJ activo, el botón avanza el turno siempre, sin llamada al modelo.
- **Tamaño:** M. **Depende de:** HUD-02 (el ribbon donde vive el botón).

### UI-01 · "Partida nueva" abre formulario en vez del welcome · `hecho`
- **Evidencia:** `apps/web/components/game/welcome-screen.tsx` (multi-paso) y el handler de
  `new-chat-button.tsx` abren el flujo de creación directamente.
- **Qué hacer:** "Partida nueva" navega a la welcome (paso 1); el formulario es el paso 2.
- **Aceptación:** desde una campaña activa, "Partida nueva" muestra la portada con el stepper en 1.
- **Tamaño:** S.

### UI-02 · La app arranca en welcome, con "Cargar partida" · `hecho`
- **Evidencia:** hoy `page.tsx` resuelve la última campaña y entra directo.
- **Qué hacer:** portada siempre primero; si hay campañas, botón secundario **"Cargar partida"**
  (lista de campañas) + acceso al selector del header.
- **Aceptación:** primer render = welcome para usuario nuevo y recurrente; "Cargar partida" lleva a
  la lista con la última campaña primero. **Tamaño:** S–M.

### BUG-07 · `saveMessages` de Postgres ignoraba el id del mensaje · `hecho`
- **Evidencia:** `apps/web/lib/game/store/supabase-store.ts:1390` insertaba en `messages` **sin `id`**
  (la base generaba otro UUID), mientras que `InMemoryGameStore.saveMessages`
  (`memory-store.ts:655`) sí persiste `id: m.id || randomUUID()`. `updateMessageText`
  (`supabase-store.ts:1441`) busca la fila **por `id`**, así que devolvía `null` y
  `PATCH /api/game/messages` respondía `404 MESSAGE_NOT_FOUND`.
- **Cómo apareció:** sólo ejecutando `apps/web/tests/supabase-store-contract.test.ts` **con
  `DATABASE_URL`**. Sin esa variable el bloque `describe.skipIf` (`:176`) se saltea y el test de
  replays corre contra `InMemoryGameStore`, que sí respeta el contrato (ver AUD-05).
- **Impacto:** con Postgres real, editar una narración del DM daba 404, y el camino
  `continuingAssistantId` de `/api/chat` ("Continuar narración") insertaba un mensaje nuevo en vez
  de extender el mismo.
- **Qué hacer:** persistir `m.id` en el insert cuando venga; aserción de contrato en el test
  (el `id` devuelto por el PATCH debe ser el provisto); que la verificación del repo corra la suite
  de contrato **con** `DATABASE_URL` cuando exista `.env.local`.
- **Aceptación:** `vitest run tests/supabase-store-contract.test.ts` con `DATABASE_URL` pasa 2/2 sin
  skips, y un `id` provisto sobrevive el round-trip `saveMessages` → `updateMessageText`.
- **Tamaño:** S.
- **Cierre (2026-12-12):** `supabase-store.ts` ahora persiste el `id` provisto
  (`onConflictDoNothing().returning()` + fallback sin id si ese UUID ya existe, para no pisar un
  mensaje revertido ni romper con un id ajeno). Aserción de contrato agregada en
  `supabase-store-contract.test.ts` (`message.id === msgId`). Verificado en `main`: contrato **2/2 con
  Postgres real** vía `.env.local`, `pnpm test` **193/193**, `pnpm typecheck`,
  `eslint --max-warnings 0` y `next build` en verde.

### BUG-08 · Los tools del motor rechazan el campo `reason` que agrega el modelo · `hecho`
- **Evidencia:** smoke real del 2026-12-12 en `localhost:3000` con usuario whitelisted — la primera
  llamada del modelo a `use_feature` trajo `{"sceneId","actorId","featureId","reason"}` y el schema
  `.strict()` la rechazó (`AI_InvalidToolInputError: Unrecognized key: "reason"`,
  `packages/rules/src/features.ts:75`). La UI mostró una tarjeta «Rasgo de clase / especie (error)» en
  el hilo y se perdió una llamada de tool; el modelo reintentó y recién ahí aplicó el rasgo
  (`FEATURE_USED` seq 2).
- **Qué hacer:** aceptar y descartar `reason` (texto libre que el modelo agrega para justificar la
  acción) en `ResolveUseFeatureInputSchema`, `ResolveCastSpellInputSchema` y
  `ResolveCombatAttackInputSchema`.
- **Aceptación:** un input con `reason` resuelve igual (`features.test.ts`) y ningún turno real
  registra `InvalidToolInputError`.
- **Tamaño:** S.
- **Cierre (2026-12-12):** `reason: z.string().trim().max(500).optional()` en los tres schemas.
  Verificado en vivo: segundo `Tomar aliento` → `FEATURE_USED` seq 4 sin tarjeta de error y sin
  `InvalidToolInputError` en el log del server; `packages/rules` 132 tests en verde.

---

## Tanda 1 — Motor y reglas

### FEA-01 · Tiradas manuales: salvación, iniciativa y daño · `hecho`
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

### SYS-01 · Motor v2 "Dice" (Beta) para usuarios whitelist · `hecho`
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

### FEA-02 · Sala remota: switches de modelo, razonamiento y modo · `hecho`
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

### HUD-05 · Panel lateral redimensionable · `hecho`
- **Evidencia:** `apps/web/lib/game/chat-helpers.ts` (`SidebarPrefs.rightWidth`, `clampRightSidebarWidth` entre `320px` y `720px`), `apps/web/components/game/game-sidebar.tsx` (manija vertical `role="separator"`, arrastre con puntero, atajos `ArrowLeft`/`ArrowRight`/`Home` y doble clic para restablecer), `apps/web/components/chat.tsx` y `apps/web/tests/hud-resize-and-continue.test.ts`.
- **Qué hacer:** manija vertical de arrastre (`cursor-col-resize`) en el borde izquierdo del panel lateral en desktop (`lg+`), con ancho acotado (`320px–720px`, dejando mínimo `360px` al chat), teclado accesible y persistencia en `localStorage` (vía `useSyncExternalStore`).
- **Aceptación:** arrastrar el borde redimensiona suave sin seleccionar texto, mantiene la geometría recta (`1px`), respeta el mínimo/máximo y conserva el ancho tras recargar.
- **Tamaño:** S.

### UX-01 · Botón "Continuar narración" estilo AI Dungeon · `hecho`
- **Evidencia:** `apps/web/lib/game/conversation.ts` (`continueNarration`), `apps/web/app/api/chat/route.ts` (solo narración en `v1` y Dice `v2` salteando Pass 1, con prompt efímero sin guardar mensaje de jugador en historial), `apps/web/components/prompt-form.tsx` (botón `Continuar` con ícono Play entre `ModelSelect` y `Pausar DM`), `apps/web/components/chat.tsx` (`handleContinueNarration`) y `apps/web/tests/hud-resize-and-continue.test.ts`.
- **Qué hacer:** botón simple estilo AI Dungeon (**Continuar**) entre el selector de modelos y **Pausar DM** (par Play / Pausa) para pedirle al DM que continúe narrando únicamente cuando se traba o el jugador quiere más relato, sin duplicar tiradas ni ensuciar el historial.
- **Aceptación:** con historial existente y sin tirada/pregunta bloqueante pendiente, un clic reanuda la narración en el mismo turno del asistente (en `v1` y `v2`, local y remoto).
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

### AUD-02 · Arreglar tools interactivos y spend cap en Dice v2 · `hecho`
- **Hallazgos:** #3, #9, #10.
- **Evidencia:** `apps/web/agent/dice-engine.ts` (`ExecutedPass1Tool.pending`, preservando `declare_check` y `ask_user` pendientes en Pass 1.5), `apps/web/app/api/chat/route.ts` (emite solo `tool-input-available` en pendientes y suma `recordSpendUsagePersistent` al `onFinish` de v2), `apps/web/lib/game/operations.ts` (`serializeCampaignPayload` con `engine` reutilizado en `/api/game/campaigns`, `/api/game/rooms/join` y `/api/game/rooms/sync`) y `apps/web/tests/dice-engine.test.ts`.
- **Qué hacer:** conservar llamadas pendientes de `declare_check`/`ask_user` en Pass 1.5 y emitir solo `tool-input-available` en el stream (corrigiendo `dice-engine.test.ts`); sumar `recordSpendUsagePersistent` al `onFinish` de v2; extraer un serializer único de campaña que incluya `engine`.
- **Aceptación:** modo Híbrido y `ask_user` funcionan en Dice v2 con test real sin `toolResults` falsos; los tokens de v2 cuentan para el cupo diario; recargar o sincronizar sala mantiene `engine: "v2"`.
- **Tamaño:** M.

### AUD-03 · Cerrar huecos de permisos y abuso en salas, economía y packs · `hecho`
- **Hallazgos:** #4, #5, #6, #11, #18.
- **Evidencia:** `apps/web/lib/game/store/{types,memory-store,supabase-store}.ts` (`StoreRollbackResult`, `rollbackCampaign` solo anfitrión, bloqueo de self-`reclaim` no anfitrión), `apps/web/agent/agent.ts` (`selectActiveDmTools` excluye `rollback_to_event`), `apps/web/app/api/chat/route.ts`, `apps/web/app/api/game/{rollback,economy,level-up,packs,board}/route.ts`, `apps/web/components/game/room-dialog.tsx` y `apps/web/tests/audit-security-aud03.test.ts`.
- **Qué hacer:** bloquear `rollback_to_event` y `rollbackCampaign` a solo anfitrión; sacar self-`reclaim` no autenticado (dejar reasignación al anfitrión); exigir anfitrión en `milestone: true`, `goldDelta` libre y precios fuera de catálogo; aplicar `checkRateLimitPersistent` + límite por invitado en `/api/game/packs`; re-validar permisos tras recargar en `board/route.ts`.
- **Aceptación:** tests de regresión confirman `403` para cada intento no autorizado y `429` en spam/tope de `/api/game/packs`.
- **Tamaño:** M.

### AUD-04 · Integridad de datos: transferencias atómicas, `autoRoll` e intro sin duplicados · `hecho`
- **Hallazgos:** #7, #8, #12.
- **Evidencia:** `packages/rules/src/economy.ts` (`resolveCurrencyTransfer`), `apps/web/app/api/game/economy/route.ts` (1 único `CURRENCY_CHANGED` atómico con ambos `goldChanges`), `apps/web/lib/game/event-description.ts`, `apps/web/app/api/game/declare-check/route.ts` (`!isAutoRoll` unificado en los 9 propósitos), `apps/web/lib/game/store/{supabase-store,memory-store}.ts` (`seedOpeningIntro` idempotente en transacción y ante llamadas concurrentes) y `apps/web/tests/audit-integrity-aud04.test.ts`.
- **Qué hacer:** emitir un único evento `CURRENCY_CHANGED` con ambos `goldChanges`; unificar el manejo de `!isAutoRoll` en `declare-check`; re-chequear intro dentro de la transacción (con lock de fila en Postgres).
- **Aceptación:** transferencia P2P escribe 1 solo evento atómico; `autoRoll: true` funciona en los 9 propósitos; dos llamadas paralelas a `/intro` insertan un único mensaje.
- **Tamaño:** S–M.

### AUD-05 · Tests de `SupabaseGameStore` y fin de replays redundantes · `hecho`
- **Hallazgos:** #13, #14.
- **Evidencia:** `apps/web/lib/game/store/{types,memory-store,supabase-store}.ts` (`getCampaignAccess`, `listMemoryFacts`, persistencia/reúso de `game_state_snapshots.state` en `loadCampaign`/`appendEvent`/`rollbackCampaign`/`updateTableMode`), `apps/web/app/api/game/{memory,messages,mode,npcs}/route.ts`, `apps/web/lib/db/client.ts` (`closeDbForTests`) y `apps/web/tests/supabase-store-contract.test.ts` (suite de contrato ejecutada contra Postgres real).
- **Qué hacer:** agregar suite de contrato contra Postgres para operaciones críticas del store; reemplazar los 2×/3× `loadCampaign` en `memory`, `messages`, `mode` y `npcs` por consultas directas; actualizar/leer `game_state_snapshots.state`.
- **Aceptación:** suite de `SupabaseGameStore` pasa en Postgres real y editar/borrar un recuerdo hace 0 replays en lugar de 3 replays completos.
- **Tamaño:** M–L.

### AUD-06 · Limpieza de código muerto, duplicación y dependencias · `hecho`
- **Hallazgos:** #15, #17, #19.
- **Evidencia:** eliminados los 5 componentes sin referencias (`campaign-selector.tsx`, `party-builder.tsx`, `class-icon.tsx`, `sound-toggle.tsx`, `theme-toggle.tsx`), `commitEventWithRetry` (`operations.ts` + 8 rutas/tests), `shiki` + `lib/highlighter.tsx` + `hooks/use-highlighted-code.ts`, y 8 packs sin uso en `sensory-ui` (solo `"crisp"`); `dotenv` movido a `devDependencies`; extraídos `commitDeclaredEventOrStale`/`finishDeclaredResponse` en `declare-check/route.ts` y `createMetadataCallback`/`createStreamErrorHandler` compartidos v1/v2 en `chat/route.ts`; además borrados `docs/` históricos (preservando `docs/pdf2pack-hybrid.md`) y `.agents/skills/`.
- **Qué hacer:** completar limpieza de código muerto, deduplicación y dependencias.
- **Aceptación:** `599` inserciones / `12,951` borrados totales (incluyendo `docs/` y `.agents/`), con `pnpm.cmd typecheck`, `eslint --max-warnings 0 .`, `vitest run` (`32` archivos / `192` tests) y `next build` verdes.
- **Tamaño:** M.

---

## Tanda 5 — Compilador de packs (pdf2pack / M2)

### PACK-01 · Asignación de textos de lectura por llamada dedicada · `hecho`
- **Evidencia:** `scripts/chapter-synthesis.mjs` — `assignReadAloudBoxes`, `resolveReadAloudChoice` y `buildReadAloudClassifyInput` (prompt `READ_ALOUD_CLASSIFY_SYSTEM_PROMPT`); `scripts/compile-adventure-pdf.mjs` — `--readaloud per-box|similarity|off` (default `per-box`) y `--max-boxes <n>`.
- **Qué hacer:** una llamada por caja detectada: "¿a qué escena de esta lista pertenece este párrafo?". El texto se copia de la fuente, nunca del modelo.
- **Cierre (2026-12-12):** el modelo solo elige el número de escena; `readAloudEs` se llena con el texto literal del extractor y `readAloudPage` con su página. Si dos cajas caen en la misma escena (descripción + diálogo), se concatenan: ninguna se pierde. Una respuesta inválida o null deja la caja sin asignar (no se inventa) y un error de red en una caja no aborta el resto. Prueba real con *La Maldición de Strahd* (p. 19–28, haiku): 2 cajas → 1 escena, pack validado (10 escenas), **costo $0.0093**. Tests: `apps/web/tests/pack-readaloud-assignment.test.ts` (8). El PDF de *World of Warcraft* no sirve para esta prueba: es un compendio de clases en inglés, con 0 cajas y sin encabezados de capítulo (258 páginas, 743k chars, verificado con `pdf2pack`).
- **Tamaño:** S. **Depende de:** nada.

### PACK-02 · Tests de `pdf2pack` con fixtures · `hecho`
- **Evidencia:** `packages/pdf2pack/tests/layout.test.mjs` (12 tests) y `tests/__snapshots__/layout.test.mjs.snap`; `package.json` con script `test` y `vitest` como devDependency, así que entra en `pnpm test` del workspace.
- **Qué hacer:** fixtures sintéticos (statblock, dos columnas, tabla de características, cajas de lectura, página escaneada) + snapshots de `statblock`, `abilityTable`, `readAloud` y `markdownFromBlocks`.
- **Cierre (2026-12-12):** los fixtures destaparon que `findAbilityTableInPage` iteraba `LABEL_TO_KEY.entries()` y comparaba la clave contra el par `[regex, key]`: la detección posicional a nivel página nunca encontraba la tabla. Corregido y cubierto. `pnpm --filter @dungeons/pdf2pack test` → 12/12.
- **Tamaño:** S.

### PACK-03 · Una sola fuente de bestiario · `hecho`
- **Evidencia:** `packages/srd/src/catalog.ts` (`LookupRulesOptions.campaignCreatures`, default `AGUAS_QUIETAS_PACK.bestiary`), `packages/srd/src/aguas-quietas-bestiary.ts` **eliminado**, `apps/web/lib/game/adventure-packs.ts` sin relleno desde `packages/srd`, `apps/web/agent/tools/combat-start.ts` (`bestiaryFor`) y `apps/web/agent/tools/lookup-rules.ts` (sin `matchBestiaryEntries` ni dedupe).
- **Qué hacer:** el `AdventurePack` es la fuente; `packages/srd` recibe las criaturas de campaña del pack en vez de hardcodearlas.
- **Cierre (2026-12-12):** `lookupRules`/`lookupRulesDetailed` aceptan `campaignCreatures` (default: el pack built-in) y el tool pasa el pack activo, así que un pack importado reemplaza —no se mezcla con— el built-in. Test de inyección en `packages/srd/tests/srd.test.ts` (con el pack inyectado no aparece `necrofago_de_rio`; sin opciones sí). `listAguasQuietasCreatures`/`getAguasQuietasCreature` ahora leen del pack. Verificación: `pnpm typecheck`, `eslint --max-warnings 0`, `pnpm test` (pdf2pack 12, rules 132, srd 17, web 193) y `next build` verdes.
- **Tamaño:** M.

### LOOK-01 · Endurecer `lookup_rules` · `hecho`
- **Evidencia (original):** `packages/srd/src/catalog.ts:1088` (antes `:743`) — `scoreMatch` comparaba el query entero por substring; sin sinónimos, sin fuzzy, `[]` silencioso; los monstruos SRD salían sin ataques.
- **Qué hacer:** (1) tokenizar y exigir AND de tokens ≥3 chars + sinónimos ES; (2) `server_event: lookup_rules_miss` + `hintEs` cuando no hay resultados; (3) `mode: "summary" | "full"` con tope de chars y ataques/traits para monstruos SRD; (4) parámetro `index` para lookup determinista.
- **Aceptación:** "veneno" encuentra `poisoned`; "salvar contra miedo" devuelve `frightened`; un typo devuelve `hintEs` en vez de `[]`.
- **Tamaño:** S (cada punto por separado).
- **Cierre (2026-12-12):**
  1. `lookupRulesDetailed({ query, index?, mode? })` en `packages/srd/src/catalog.ts`: tokens con stopwords ES (`LOOKUP_STOPWORDS_ES`), AND sobre índice/nombre/`nameEs`/sinónimos, alias de frases (`LOOKUP_PHRASE_ALIASES_ES`: «salvar contra miedo» → `frightened`) y sinónimos por índice (`LOOKUP_SYNONYMS_ES`: veneno → `poisoned`).
  2. Sin resultados devuelve `hintEs` con el término más parecido (Levenshtein ≤ 3 sobre índices y nombres ES/EN). El tool emite `lookup_rules_miss` con el `requestId` del turno (nuevo campo opcional en `DmToolRuntime`).
  3. `mode: "summary" | "full"`: resumen acotado a 260 chars y `detailsEs` hasta 1600 con descripción completa; los monstruos SRD ahora exponen `actions` y `specialAbilities` (nuevos campos en `SrdMonster`) y el modo full incluye «Ataques: …» y «Rasgos: …».
  4. `index` hace lookup exacto por slug, sin pasar por el scoring, y valida coherencia con `category`.
  - El tool (`apps/web/agent/tools/lookup-rules.ts`) expone `index`, `mode` y `reason`, y sigue prefiriendo el bestiario del pack.
  - **Tests:** 6 nuevos en `packages/srd/tests/srd.test.ts` (veneno → poisoned, «salvar contra miedo» → frightened, AND de tokens, typo → `hintEs`, `index` determinista, full de `goblin-warrior` con ataques). `packages/srd` 16/16, `rules` 132/132, `web` 193/193, typecheck, eslint y build en verde.

---

## Tanda 6 — Clases, rasgos Nv 1 y reglas de mesa (SRD 5.2.1)

### CLS-01 · Completar las 6 clases restantes de SRD 5.2.1 · `hecho`
- **Evidencia:** `packages/rules/src/types.ts` (`CharacterClassIdSchema` con las 12 clases), `packages/rules/src/progression.ts` (`WARLOCK_PACT_SLOTS`, `CLASS_PROGRESSION_SPECS` de `barbarian`/`druid`/`monk`/`paladin`/`sorcerer`/`warlock`, reemplazo de pact slots y escalado de `featureUses`), `packages/rules/src/character-builder.ts` (`CLASS_STARTING_KITS`, `UPCOMING_CLASSES_ES = []`), `packages/rules/src/economy.ts` (`computeCharacterAc` con Defensa sin armadura de Bárbaro/Monje y `greataxe`), `packages/rules/src/combat.ts` (`Artes marciales` y `greataxe`), `packages/rules/src/spells.ts` (`eldritch-blast`, `produce-flame`, `entangle`, `hex`, `hellish-rebuke`, `divine-smite`, `prestidigitation`, `thaumaturgy`, `detect-magic`), `apps/web/components/game/character-creator-dialog.tsx` y `packages/rules/tests/character-builder.test.ts`.
- **Qué hacer:** definir progresión (`progression.ts`), `CLASS_STARTING_KITS` legales a Nv 1 (`character-builder.ts`), conjuros base en `CORE_SPELLS_521` cuando falten y habilitarlas en `CharacterClassIdSchema` y `CharacterCreatorDialog`.
- **Aceptación:** las 12 clases SRD 5.2.1 se pueden crear, subir de nivel y jugar en Digital e Híbrido con tests deterministas en `@dungeons/rules`.
- **Tamaño:** L.

### CLS-02 · Indicador de complejidad de clase en creación manual · `hecho`
- **Evidencia:** `packages/rules/src/progression.ts` (`ClassComplexity`), `packages/rules/src/character-builder.ts` (`UPCOMING_CLASSES_ES`) y `apps/web/components/game/character-creator-dialog.tsx` (`CLASS_COMPLEXITY_BADGE`) — badge `Baja` / `Media` / `Alta` visible en las tarjetas de clase y en la vista previa Nv. 1 del creador manual (sin aparecer en presets).
- **Qué hacer:** mostrar badge `Complejidad: Baja / Media / Alta` por clase **únicamente** en el creador manual (no en los presets).
- **Aceptación:** visible al seleccionar clase en `CharacterCreatorDialog`; ausente en tarjetas de presets.
- **Tamaño:** S.

### FEA-04 · Cablear rasgos de clase Nv 1–2 y magia racial hoy descriptivos · `hecho`
- **Evidencia:** `packages/rules/src/features.ts` (`resolveUseFeature` + evento reversible `FEATURE_USED`), `packages/rules/src/combat.ts` (`Ataque furtivo` 1/turno con ventaja o aliado adyacente, `Estilos de combate` `dueling`/`archery`/`great_weapon`, `Furia` y `Maleficio`), `packages/rules/src/modifiers.ts` (`Orden divina: Taumaturgo`), `packages/rules/src/spells.ts` (`asRitual` / `Adepto ritual`), `packages/rules/src/rest-and-death.ts` (`resolveHeal` con `featureUses.second_wind`, Pact Magic y Furia en descanso corto), `packages/rules/src/character-builder.ts` (selectores de Guerrero/Clérigo/Alto Elfo, Tiefling `thaumaturgy`, Dracónido `breath_weapon`), `apps/web/agent/tools/use-feature.ts`, `apps/web/lib/game/presets.ts`, `apps/web/components/game/{character-creator-dialog,character-sheet-dialog,tool-parts}.tsx`, `packages/rules/tests/features.test.ts` y `apps/web/tests/progression-economy-creator.test.ts`.
- **Qué hacer:** cablear progresivamente en `packages/rules` (eventos reversibles + tests) empezando por los de combate (`Tomar aliento`, `Ataque furtivo`, `Inspiración bárdica`).
- **Aceptación:** cada rasgo cableado consume/recarga su pool en `event_log` y aplica su efecto sin depender de que el DM lo improvise.
- **Tamaño:** M–L (divisible por clase).
- **Cierre (2026-12-12) — los dos pendientes que había declarado Gemini:**
  1. **Maestrías con efecto táctico.** `packages/rules/src/combat.ts` define el catálogo
     `WEAPON_MASTERY_PROPERTY_BY_WEAPON` (arma → propiedad, una sola fuente que también alimenta
     `WEAPON_MASTERY_BY_WEAPON`) y `resolveCombatAttack` aplica las ocho: **Derribar** (salvación de
     CON CD 8 + mod. + competencia → `prone`), **Empujar** (2 casillas en la grilla), **Socavar**
     (desventaja en el próximo ataque), **Ralentizar** (−10 pies), **Vexar** (ventaja en el próximo
     ataque, se consume), **Rozar** (daño = mod. al fallar), **Mellar** (`nickUsedThisTurn`, no gasta
     la Acción Adicional) y **Hender** (`cleaveReady` habilita el ataque extra sin mod. de daño).
     La propiedad solo aplica si el PJ la eligió en `weaponMasteries`. Se agregó `warhammer`
     (1d8 contundente, Empuje) al catálogo estándar porque ninguna arma tenía `push`.
  2. **`Orden divina` Protector y armas marciales.** `isWeaponProficientForClass` /
     `isWeaponProficient` resuelven competencia por clase y orden: sin competencia **no se suma el
     bonificador de competencia** al ataque (`buildWeaponAttack`); Protector habilita todas las
     marciales; el creador marca cada arma como «sin competencia» y avisa al elegirla. La ficha ya
     listaba las maestrías; el registro de eventos muestra el detalle de la propiedad aplicada.
- **Verificación:** `packages/rules/tests/weapon-mastery.test.ts` (10 tests: catálogo, competencia,
  las ocho propiedades), más `pnpm typecheck`, `pnpm test` (193/193, contrato Postgres incluido),
  `eslint --max-warnings 0` y `next build` en verde. **Smoke real** (localhost:3000, usuario
  whitelisted): `use_feature` → `FEATURE_USED` con el pool 2→1→0 y tarjeta «Rasgo de clase / especie ·
  Tomar aliento 1/2»; `cast_spell` → `SPELL_CAST` de Bendición con slot 1: 2→1, efecto `spell:bless`
  y concentración activa.

### ECO-01 · Mercado únicamente contextual (mercader presente) · `hecho`
- **Evidencia:** `packages/rules/src/economy.ts` (`getMerchantContext`), `apps/web/app/api/game/economy/route.ts` (`422 NO_MERCHANT_PRESENT`) y `apps/web/components/game/game-sidebar.tsx` (botón `Mercado` + `ShopDialog` condicionados a `merchantContext.available`).
- **Qué hacer:** habilitar `Mercado` solo cuando la escena actual o un NPC presente en escena tenga contexto de comercio/mercader (con mensaje claro cuando no hay mercader disponible).
- **Aceptación:** sin mercader en escena no se puede abrir/operar la tienda; con mercader presente (o en escena de posada/mercado) se habilita normalmente.
- **Tamaño:** S.

---

### FEA-05 · Nota de mesa (Author's Note) y registro narrativo · `nuevo`
- **Evidencia:** `apps/web/agent/instructions.md:1,65` — el prompt declara "español rioplatense/neutro" y exige voseo fijo; `tonePromptEs` del `AdventurePack` ya se inyecta en `apps/web/agent/agent.ts:171` y `apps/web/agent/dice-engine.ts:151`, pero no existe una nota editable por mesa. Los módulos importados traen cajas en otro registro (neutro de España) y el modelo mezcla *vos/tú/vosotros*.
- **Qué hacer:** campo `tableNoteEs` (≤500 chars, solo host) en el estado de campaña, editable desde ajustes; se inyecta como capa propia con prioridad **reglas de oro > módulo (`tonePromptEs`) > nota**, encuadrada como preferencia de estilo que **nunca** altera reglas, tiradas ni estado, y tratada como dato no confiable (mismo marco que `<player_action>`). Vacía = no se inyecta. Con eso el registro deja de estar hardcodeado: **neutro por defecto** y la nota pide voseo u otro tono si la mesa lo quiere.
- **Aceptación:** la nota aparece en el prompt del turno (v1 y Dice v2) y sobrevive recarga/sync; no puede forzar tiradas, revelar pistas ni saltar escenas; vacía no cuesta tokens; solo el host la edita y los demás la ven en lectura.
- **Estado parcial (2026-12-12):** el registro ya quedó neutro y prohibido el voseo en v1 y Dice v2; falta la nota de mesa para que cada mesa pueda pedir otro registro sin editar el prompt.
- **Tamaño:** S–M.

## Tanda 7 — Rediseño de HUD RPG, iconografía y deuda técnica menor

### UI-07 · Rediseño de Ficha lateral, Diario, Ribbon de combate y Game HUD RPG · `nuevo`
- **Evidencia:** `mockups/redesign-iconos-hud-v1.html` y feedback de mesa — la Ficha lateral, el Diario y el Ribbon de combate aún no convencen; se busca evaluar un **Game HUD inferior estilo RPG** (acciones básicas + conjuros rápidos integrados al composer) con visibilidad mutuamente excluyente frente a los paneles laterales.
- **Qué hacer:** sesión de diseño (`/grill-me` o `/plan`) antes de implementar para cerrar interacción de slots, responsive móvil y relación con `DESIGN.md`.
- **Aceptación:** diseño aprobado y validado en desktop y móvil sin duplicar controles entre el Game HUD y la Ficha lateral.
- **Tamaño:** L. **Depende de:** sesión de diseño.

### UI-08 · Iconografía D&D curada (`anaislalovi/dnd5e-icons` / Elderberry Inn) · `nuevo`
- **Evidencia:** `mockups/redesign-iconos-hud-v1.html` — set SVG MIT disponible para clases, escuelas de magia, condiciones y acciones.
- **Qué hacer:** curar e integrar 15–30 SVGs vectoriales con `currentColor` en Ficha, HUD y acciones, manteniendo consistencia con `DESIGN.md`.
- **Aceptación:** iconos nítidos en claro/oscuro sin cargar fuentes completas ni romper `eslint --max-warnings 0`.
- **Tamaño:** S–M.

### SYS-02 · Sync incremental en `/api/game/rooms/sync` · `hecho`
- **Cierre (2026-12-19):** `GET /api/game/rooms/sync` acepta `sinceSeq` e `includePack` (compatibilidad total cuando no se envía `sinceSeq`); `serializeCampaignPayload(loaded, { includeStatic, sinceSeq })` (`operations.ts`) omite `adventurePack`/`presets` estáticos y envía solo eventos con `seq > sinceSeq` (`incremental: true`, con fallback completo si `sinceSeq > logHeadSeq` tras un rollback); `adventure-packs.ts` incorpora caché acotada en memoria (TTL 5 min, máx. 64 entradas); `useRoomSync` y `applyCampaignPayload` (`chat.tsx`) envían `sinceSeq`/`hasAdventurePack` y fusionan eventos por `seq` conservando el pack cacheado. Test: `apps/web/tests/sys02-incremental-sync.test.ts` (2).
- **Evidencia:** deuda arrastrada del smoke remoto (2026-12-04) — cada `GET /api/game/rooms/sync` devuelve la campaña completa (incluyendo pack estático) y tarda 3–4 s bajo polling sostenido.
- **Qué hacer:** soportar payload incremental (`sinceSeq`) y cachear el `AdventurePack` en cliente/servidor.
- **Aceptación:** respuestas incrementales livianas cuando solo cambia un turno o la cola en salas de 3–5 jugadores.
- **Tamaño:** M.

### SYS-03 · Validación en vivo de STT OpenRouter y epílogo en mesa remota · `nuevo`
- **Evidencia:** `apps/web/tests/stt.test.ts` cubre `/api/stt` (`fish-audio/transcribe-2-pro:free`) con `fetch` mockeado; falta smoke real con `OPENROUTER_API_KEY` y recorrido completo hasta `EpilogueCard` en sala remota.
- **Qué hacer:** ejecutar `pnpm --filter @dungeons/web smoke:stt` en entorno real y completar una partida corta remota verificando reacciones, acción adicional y epílogo.
- **Aceptación:** transcripción real exitosa en producción y epílogo verificado sin errores de consola.
- **Tamaño:** S.

---

## Tanda 8 — Bugs críticos de mesa 5e y Modo Manual (Bloque A · 2026-12-17)

**Cierre (2026-12-17):** Bloque A completo y verificado tras los últimos cambios con `pnpm.cmd --filter @dungeons/rules build`, `pnpm.cmd --filter @dungeons/srd build`, `pnpm.cmd typecheck`, `pnpm.cmd --filter @dungeons/web exec eslint --max-warnings 0 .`, `pnpm.cmd test` (**71 archivos / 469 tests** verdes: `pdf2pack` 1/12, `rules` 32/196 incluyendo `bloque-a-combat-rules.test.ts`, `srd` 2/28, `web` 36/233 incluyendo `bloque-a-ui.test.ts` y `bloque-a-backend.test.ts`), `vitest run tests/supabase-store-contract.test.ts` (**1/2** en Postgres real) y `pnpm.cmd --filter @dungeons/web build` (**30/30** páginas estáticas).

### BUG-09 · Modo Manual (`player-declared`) inconsistente en tiradas de ruta y conjuros · `hecho`
- **Evidencia:**
  - `apps/web/app/api/game/declare-check/route.ts:541-553` (`resolverCtx.rng` usaba un stub `{ next: () => 0.5, nextInt: (min) => min }` que forzaba `1`s cuando `!isAutoRoll`) y `:869-945` (`purpose === "spell"` enviaba `dieResults` como `attackDieResults`, calculaba `success` como `true` sin reflejar `savingThrow`, y omitía `savingThrow` en `spellPayload`).
  - `apps/web/components/game/hybrid-check-card.tsx:125-149` (`findActiveBonusDie` devolvía `"check"` para todo `purpose === "spell"`), `:284-307` (el parser de dados fallaba con expresiones multi-rayo como `3×(2d6)` de `scorching-ray`) y `:361-371` (enviaba `deferEffect: true` obligando paso `1d20` incluso en conjuros `heal`/`auto_hit`/`save`).
  - `packages/rules/src/rest-and-death.ts` (`resolveHeal`, `resolveDeathSave`), `packages/rules/src/features.ts` (`resolveUseFeature`), `packages/rules/src/spells.ts` (`resolveCastSpell`) y `apps/web/agent/tools/{heal,use-feature}.ts` (no validaban `rollAuthority === "player-declared"` ni propagaban `source: 'player-declared'` y `declaredTotal`).
- **Qué hacer:** usar `randomInt` criptográfico siempre en `declare-check/route.ts`; pasar `dieResults` como `effectDieResults` cuando el conjuro no es de ataque y devolver `savingThrow`/`success` reales; ajustar `findActiveBonusDie` (`attack` vs `check`), pedir directamente dados de efecto en conjuros `heal`/`auto_hit`/`save` y parsear `N×(XdY)` en `HybridCheckCard`; devolver `WRONG_MODE` en `resolveHeal` y `resolveUseFeature` (`second_wind`, `breath_weapon`) para actores `player-declared` sin tirada declarada y orientar al DM a usar `declare_check`.
- **Aceptación:** en modo Manual (`player-declared`), ninguna tirada interna queda fija en `1`, `Bendición` aplica a ataques de conjuro (y `Guía` no), `heal`/`auto_hit`/`save` y `scorching-ray` resuelven sin pedir d20 espurio ni caer a `1d6`, y `resolveHeal`/`use_feature` rechazan auto-tirada con `WRONG_MODE`.
- **Tamaño:** M.

### BUG-10 · Combate Nv. 1, iniciativa manual y atributos de enemigos · `hecho`
- **Evidencia:**
  - `apps/web/agent/tools/combat-start.ts:103-105` (parseaba `'9 m'` literalmente como `9` ft en lugar de `30` ft, y `CombatEnemyDefinition` no propagaba `statBlock.abilities`).
  - `packages/rules/src/types.ts` (`CombatantSchema` sin `abilities`), `packages/rules/src/combat.ts` (`startCombat` fijando `defeated: char.hp.current <= 0` en `5e-full`, `advanceCombatTurn` devolviendo `ALL_PCS_DEFEATED` aun con aliados `kind === 'ally'` activos, `push` atravesando bordes/obstáculos/ocupantes, y `topple` sin `target.abilities.con`).
  - `packages/rules/src/resolvers.ts` (`resolveInitiativeRoll` manteniendo `turnIndex` sobre el placeholder inicial en ronda 1).
  - `packages/rules/src/features.ts` (`breath_weapon` sin `targetComb.abilities.dex` e `innate_sorcery` dando ventaja general sin `predicate: ['spell_attack']`), `packages/rules/src/effects.ts` (`buildRollTags` sin `isSpellAttack`) y `packages/rules/src/spells.ts` (`getSpellcastingStats` sin `+1` Save DC por `feature:innate_sorcery`, y salvaciones de conjuro sin `targetCombatant.abilities`).
- **Qué hacer:** convertir velocidades métricas (`'9 m'` → `30`, `'7,5 m'` → `25`, `'12 m'` → `40`) y copiar `abilities` a cada enemigo; en `5e-full`, marcar `defeated` solo con `deathSaves.failures >= 3` y no retornar `ALL_PCS_DEFEATED` si sigue en pie un combatiente `ally`; recalcular `turnIndex` al primer combatiente elegible en ronda 1 tras `resolveInitiativeRoll`; avanzar `push` casilla a casilla deteniéndose ante bordes, `'obstacle'` u ocupantes; sumar `Combatant.abilities` en `topple`, `breath_weapon` y salvaciones de `resolveCastSpell`; limitar `innate_sorcery` a `spell_attack` + `+1` Save DC.
- **Aceptación:** enemigos con `'9 m'` tienen `30` ft; un PJ caído a `0` PG en `5e-full` o un aliado vivo no terminan el combate; la iniciativa manual asigna el turno al primero en el orden; `push` respeta muros y fichas; enemigos aplican sus modificadores en salvaciones; `Hechicería innata` aplica solo a ataques de conjuro y `+1` CD.
- **Tamaño:** M.

### BUG-11 · Fugas en Creación, Subida de Nivel, Tienda y Presets · `hecho`
- **Evidencia:**
  - `apps/web/components/game/level-up-dialog.tsx` (`getLearnableSpells` sin filtrar `CORE_SPELLS_521` por `classId` y checkbox de Hito visible para no-anfitriones) + `apps/web/components/game/game-sidebar.tsx` (que renderiza `LevelUpDialog` y el botón dev de Hito; `character-sheet-dialog.tsx` delega vía `onOpenLevelUp`) y `packages/rules/src/progression.ts` (`resolveLevelUp` aceptando `newSpells` sin validar lanzador ni nivel de hueco).
  - `packages/rules/src/character-builder.ts` (`rogue` y `ranger` sin 2 maestrías de arma a Nv. 1; `divineOrder === 'thaumaturge'` perdiendo `'thaumaturgy'` si `knownSpells` no estaba vacío) + `apps/web/components/game/character-creator-dialog.tsx`.
  - `packages/rules/src/economy.ts` (`STANDARD_ARMORS` y catálogo de tienda sin `'hide'`, `'half-plate'`, `'ring-mail'` y `'splint'`) + `apps/web/components/game/shop-dialog.tsx` (`SRD_TO_CANONICAL_ID` incompleto y armas SRD fuera de `STANDARD_5E_WEAPONS` generando 0 ataques).
  - `apps/web/lib/game/presets.ts` (`pc_brenna` sin velocidad 30 ft, resistencia al veneno, maestrías de arma ni `'fighting_style:defense'`).
- **Qué hacer:** filtrar `getLearnableSpells` por `classId` y validar `newSpells` en `resolveLevelUp`; añadir `canUseMilestone` (`isHost || !isRemote`) para ocultar Hito a invitados; habilitar 2 maestrías de arma en Nv. 1 para `rogue` y `ranger` y preservar `'thaumaturgy'` en Taumaturgo; añadir las 4 armaduras SRD faltantes en `economy.ts` y `SRD_TO_CANONICAL_ID` de `ShopDialog`, filtrando armas no soportadas por `STANDARD_5E_WEAPONS`; actualizar `pc_brenna` a SRD 5.2.1.
- **Aceptación:** no se filtran conjuros ajenos a la clase ni en UI ni en `resolveLevelUp`; invitados no ven Hito; Pícaro y Explorador eligen 2 maestrías en Nv. 1 y Taumaturgo conserva `thaumaturgy`; las 4 armaduras nuevas se compran/equipan y la tienda excluye armas sin soporte; `pc_brenna` coincide con SRD 5.2.1.
- **Tamaño:** M.

### BUG-12 · Reglas ya tipadas sin cablear y bugs de `events.ts` · `hecho`
- **Evidencia:**
  - `packages/rules/src/modifiers.ts` (`getCheckModifier` sin revisar `armor.stealthDisadvantage` en `stealth`).
  - `packages/rules/src/effects.ts:364-405` (`getEffectiveSpeed` sin fijar velocidad `0` ante condiciones inmovilizadoras ni descontar `-10` ft si `abilities.str < armor.minStr`).
  - `packages/rules/src/resolvers.ts` (`resolveInvestigate` sin comprobar `condEffects.autoFailSightChecks` en `perception`).
  - `packages/rules/src/events.ts:345-353,902` (`Object.keys(delta.cluesUnlocked ?? {})` sobre un `string[]` rompía el marcado de PNJs `encountered`, y `upsertEffectList` pisaba efectos con igual `slug` de distinto `sourceActorId`).
- **Qué hacer:** imponer desventaja en `stealth` cuando `STANDARD_ARMORS[equippedArmorId]?.stealthDisadvantage` sea `true`; en `getEffectiveSpeed`, fijar `0` para `grappled`/`restrained`/`paralyzed`/`petrified`/`stunned`/`unconscious` y `-10` ft por FUE insuficiente; fallar automáticamente `perception` en `resolveInvestigate` si `autoFailSightChecks`; mapear `cluesUnlocked` (`string[]`) a escenas reales y comparar `sourceActorId` en `upsertEffectList`.
- **Aceptación:** tests en `@dungeons/rules` verifican desventaja en Sigilo por armadura, velocidad `0` / `-10` ft, fallo automático de Percepción cegado/inconsciente, PNJs marcados `encountered` al desbloquear pista y efectos de múltiples lanzadores coexistiendo.
- **Tamaño:** S–M.

### BUG-13 · Seguridad y consistencia de chat, sala, economía y HUD · `hecho`
- **Evidencia:**
  - `apps/web/app/api/chat/route.ts:284-343,637,697,742-770` (`store.createCampaign` antes de validar `isModelAllowed`/`isModelAllowedForTier`, y `loaded.room.paused` ignorado cuando `currentState.combat?.active` o al reanudar `lastIncoming?.role === "assistant"`).
  - `apps/web/app/api/game/declare-check/route.ts:518-523` (`effectiveActionCost !== "free"` salteando `canActInCombat` fuera de turno).
  - `apps/web/agent/tools/economy-transaction.ts:152-190` (`buy`/`sell` sin verificar `getMerchantContext(state)` y dejando que `input.unitPriceGold` pise precios de catálogo).
  - `apps/web/lib/game/store/{supabase-store,memory-store}.ts` (`closeRoom` conservando miembros no propietarios y colas/solicitudes pendientes).
  - `apps/web/components/game/{tactical-board,combat-ribbon,combat-tracker}.tsx` (`tactical-board.tsx:1257` mostrando `ac`/`speed` crudos en vez de `getEffectiveAc`/`getEffectiveSpeed`; `findNextCombatantIndex` en `combat-ribbon.tsx:14` sin saltar `neutral` ni PJs estables a `0` PG en `5e-full`; `combat-tracker.tsx` sin mostrar `char.hp.temp`).
- **Qué hacer:** validar modelo/tier antes de `createCampaign` y hacer cumplir `room.paused` en combate y reanudaciones del asistente; restringir el bypass fuera de turno solo a `"reaction"` (no `"free"`); exigir `getMerchantContext(state)` y precios de catálogo en `economy-transaction.ts`; depurar miembros no propietarios y colas en `closeRoom`; calcular `getEffectiveAc`/`getEffectiveSpeed` en `tactical-board.tsx`, saltar neutrales/estables en `findNextCombatantIndex` y mostrar `+temp` PG en `CombatTracker`.
- **Aceptación:** un invitado sin whitelist no crea campaña huérfana al pedir modelo restringido; la pausa frena envíos en combate y del asistente; `actionCost: "free"` fuera de turno da `403`; comercio exige mercader y precio de catálogo; cerrar sala expulsa invitados; tablero, ribbon y tracker muestran valores efectivos.
- **Tamaño:** M.

---

## Tanda 9 — Completitud de reglas D&D 5e (SRD 5.2.1)

Partida en slices independientes (evita el bloque de 6 ítems `L`/`XL`):

- **9A · `RUL-03a`** — fallback estricto fuera de `CORE_SPELLS_521` + 5 conjuros (objetivo único/secuencial) · **`hecho` (2026-12-18, `0c41398`)**.
- **9B · `RUL-01`** — `Extra Attack` / `Multiattack` y economía de múltiples ataques · **`hecho` (2026-12-18, `0c41398`)** (desbloquea 9C/9E).
- **9C · `RUL-02`** — acciones estándar, `Grapple`/`Shove` y ataque de oportunidad:
  - **9C-1 · `RUL-02a`** — `Dodge`, `Dash`, `Disengage`, `Help`, `Hide`, `Ready`, `Grapple` y `Shove` (`COMBAT_ACTION_TAKEN` + `combat_action`) · **`hecho` (2026-12-18)**.
  - **9C-2 · `RUL-02b`** — `Opportunity Attack` como reacción al salir de alcance en el tablero, inhibido por `Disengage`/`forced` · **`hecho` (2026-12-18)**.
- **9D · `RUL-05`** — tablero Fase 2: movimiento validado (Dijkstra), terreno difícil, obstáculos y alcance por casilla (`enforceRange`) · **`hecho` (2026-12-18)**.
- **9E · `RUL-04`** — monstruos/PNJ como actores completos (9E-1 hidratación statblock SRD + 9E-2 `resolvers.ts` no-PJ + 9E-3 daño/resistencias/`creatureType`) · **`hecho` (2026-12-18)**.
- **Diseño e implementación AoE/multi-objetivo (`RUL-03` parte B)** — **`hecho` (2026-12-19)**.
- **Tanda 10 · `RUL-06`** — progresión Nv. 2–20 (`XL`, contenido): tanda propia, no bloquea Tanda 9.

### RUL-01 · `Extra Attack` / `Multiattack` y economía de múltiples ataques · `hecho`
- **Cierre (2026-12-18, publicado en `0c41398`):** `Combatant` suma `attacksPerAction` (default 1) y `attacksRemaining`; `getCharacterAttacksPerAction` (`combat.ts`) resuelve 2/3/4 por rasgos `extra_attack`/`two_extra_attacks`/`three_extra_attacks` o por clase/nivel (Guerrero Nv. 5/11/20; Bárbaro, Explorador, Monje y Paladín Nv. 5). Cada ataque con la Acción usa `validateCombatAttackAction` + `consumeCombatAttackAction`: descuenta un ataque, mantiene `actionUsed=false` hasta el último y al agotar el pool marca la Acción; `validateCombatActionEconomy` bloquea cualquier otra Acción (`ACTION_ALREADY_USED`) mientras la acción de Atacar está en curso, y `resetCombatantTurnEconomy` restaura el pool al inicio del turno. `CombatEnemyDefinitionSchema` y `AdventureCreatureSchema` aceptan `attacksPerAction`; el bestiario de Aguas Quietas declara Multiattack 2 en `explorador_espesura`, `necrofago_de_rio`, `comandante_mireia` y `patrullero_vado` (SRD 5.2.1), y `combat-start` lo propaga junto con `attacksPerAction`/`attacksRemaining` en `initiativeOrder`. `combat_attack` y `declare-check` (purpose `attack`) sólo auto-avanzan el turno con `attacksRemaining === 0` y, si el atacante es PJ, con su Acción Adicional ya gastada (enemigos/aliados conservan el avance al agotar la Acción); mientras el PJ conserve la Adicional, el turno queda abierto (`bonusActionPendingHintEs`) para que la use (p. ej. ataque con `actionCost: "bonus_action"`, que al estar agotada la Acción cierra el turno) o la cierre con `combat_next_turn`; las respuestas exponen `attacksPerAction`/`attacksRemaining`. `CombatTracker` muestra el badge `Atq restantes/perAcción` y el bloque de estado del DM incluye la economía de ataques (`Acción en curso · Ataques 1/2`). Tests: `packages/rules/tests/rul-01-extra-attack.test.ts` (6) y `apps/web/tests/rul-01-extra-attack.test.ts` (4: tool Digital, bestiario en `combat_start`, ruta Híbrida con subida a Nv. 5 y render de `CombatTracker`).
- **Recortes declarados 9B:** el Multiattack sólo se modela como cantidad de ataques de la Acción (cada uno elige cualquiera de los ataques del statblock; no se codifican combinaciones/opciones específicas tipo “dos con espada o pistola”); criaturas SRD fuera del bestiario de campaña o packs propios deben declarar `attacksPerAction` explícitamente; sin multiclase ni acumulación de dos fuentes de Ataque adicional; los ataques de Acción Adicional (incluido el ataque extra de Nick) no consumen el pool de la Acción.
- **Evidencia:** `packages/rules/src/combat.ts` y `apps/web/agent/tools/` — la economía de Acción asume un único ataque por turno y avanza el turno automáticamente al consumir `actionUsed`, sin modelar `Extra Attack` (Nv. 5+ marcial) ni `Multiattack` de monstruos.
- **Qué hacer:** agregar estado de ataques restantes por Acción (`attacksRemaining` según clase/nivel o `Multiattack` del statblock), descontar un ataque por resolución sin cerrar el turno ni marcar la Acción agotada hasta completarlos, y reflejarlo en `CombatTracker` y en las respuestas de tools.
- **Aceptación:** un PJ con `Extra Attack` o un monstruo con `Multiattack` ejecuta todos sus ataques de la Acción en el mismo turno (en Digital e Híbrido) antes de avanzar turno.
- **Tamaño:** M–L.

### RUL-02 · Acciones estándar de combate, `Grapple`/`Shove` y Ataques de oportunidad · `hecho` (9C-1 + 9C-2)
- **Cierre (2026-12-18):** `buildCombatActionEffect` y `hasOpportunityAttackImmunity` (`packages/rules/src/effects.ts`), `resolveCombatAction` y `resolveOpportunityAttack` (`packages/rules/src/combat.ts`), evento reversible `COMBAT_ACTION_TAKEN` (`events.ts`), limpieza de `linkedCondition` en PCs al consumir `action:hide` (`events.ts`, `combat.ts`), `detectOpportunityAttacks` + `pendingOpportunityAttacks` (`board.ts`, `combat.ts`), tool `apps/web/agent/tools/combat-action.ts` registrada en `agent.ts`, `tool-parts.tsx`, `event-description.ts`, `chat-message.tsx`, `move-combatant.ts` y `combat-attack.ts` (`isOpportunityAttack: true`). `grapple`/`shove` reemplazan un ataque del pool de Ataque adicional; `Disengage` y `forced: true` inhiben ataques de oportunidad; `pendingOpportunityAttacks` se consume al ejecutar la reacción y se limpia al avanzar turno.
- **Recortes declarados 9C:** sin validación de tamaño de criatura en `grapple`/`shove`; `hide` usa CD `15` por defecto salvo override explícito.
- **Tests:** `packages/rules/tests/rul-02-combat-actions-oa.test.ts` (4) y `apps/web/tests/tanda9-rules-integration.test.ts` (3).
- **Evidencia:** `packages/rules/src/combat.ts`, `packages/rules/src/types.ts` y `apps/web/agent/tools/` — no existen acciones estructuradas para `Dodge`, `Dash`, `Disengage`, `Help`, `Hide`, `Ready`, `Grapple`/`Shove` (SRD 5.2.1 por tirada de salvación) ni detección determinista de `Opportunity Attack` al abandonar el alcance amenazado sin `Disengage`. La economía de Acción/Adicional/Reacción ya está centralizada (`validateCombatActionEconomy`, `consumeCombatActionEconomy`, `resetCombatantTurnEconomy`) y `tickCombatEffects` expira efectos por turno; 9B dejó `attacksPerAction`/`attacksRemaining` y la retención de turno por Adicional.
- **Plan de slices (2026-12-18):**
  - **9C-1 · `RUL-02a` (M, `nuevo`, próximo — sin dependencias):** implementar `Dodge`, `Dash`, `Disengage`, `Help`, `Hide`, `Ready`, `Grapple` y `Shove` como resolver determinista (nuevo `resolveCombatAction`/tool `combat_action` o extensión equivalente) con evento reversible nuevo en `events.ts` (p. ej. `COMBAT_ACTION_TAKEN`) y `stateDelta` auditado; consumir `action`/`reaction` con los helpers existentes; efectos/condiciones en `ActiveEffect` (`types.ts`, `effects.ts`) con expiración al inicio/fin del turno siguiente vía `tickCombatEffects`. SRD 5.2.1: `Dash` suma la velocidad efectiva a `movementRemaining`; `Disengage` inhibe el ataque de oportunidad hasta el fin del turno; `Grapple`/`Shove` se resuelven con salvación FUE/DES del objetivo contra CD `8 + mod. FUE + competencia` (sin modelo de tamaño → recorte declarado); `Dodge`/`Help`/`Hide`/`Ready` aplican penalizaciones/ventajas acotadas por los modificadores existentes y `Hide` recibe la CD del DM en el input. Archivos: `packages/rules/src/{combat,types,effects,events}.ts`, `packages/rules/tests/…`, `apps/web/agent/tools/…` + registro de tools, `CombatTracker`/`agent.ts` para exponer acciones. Sin ataque de oportunidad ni tablero en este slice.
  - **9C-2 · `RUL-02b` (M, `bloqueado` por 9D; 9B hecho):** ventana de `Opportunity Attack` (reacción) cuando un combatiente abandona el alcance amenazado (1 casilla/5 ft) al moverse en el tablero, salvo `Disengage` (efecto de 9C-1) o teletransporte/forzado; reutiliza `resolveCombatAttack` con `actionCost: "reaction"` y `validateCombatActionEconomy` (una reacción por turno). Archivos: `packages/rules/src/board.ts`, `combat.ts`, `apps/web/agent/tools/move-combatant.ts` + `combat-attack.ts`, `apps/web/app/api/game/board/route.ts` y tests. Aceptación: mover fuera de alcance sin `Disengage` dispara la reacción del amenazante y consume su Reacción una sola vez; con `Disengage` no la provoca; evento reversible y replay parity.
- **Qué hacer:** implementar 9C-1 primero (acciones estándar + `Grapple`/`Shove`); al cerrar 9D, implementar 9C-2 (ataque de oportunidad) y exponer las acciones al DM y al HUD de combate.
- **Aceptación (global RUL-02):** cada acción estándar consume el recurso debido (`action` o `reaction`), aplica su efecto con expiración al inicio del turno siguiente y habilita ataques de oportunidad sin improvisación del LLM.
- **Tamaño:** L (9C-1 M + 9C-2 M).

### RUL-03 · Política estricta fuera de `CORE_SPELLS_521`, arreglos de conjuros y AoE/multi-objetivo · `hecho` (9A + 9B-AoE)
- **Cierre parte B — AoE / multi-objetivo (2026-12-19):** `packages/rules/src/types.ts` añade `AoeShapeSchema`, `AoeOriginSchema`, `LastAoeOverlaySchema` y `CombatBoard.lastAoeOverlay`. `packages/rules/src/board.ts` incorpora `computeAoeCells` (`sphere`, `cube`, `cone`, `line` en grilla Chebyshev, con recorte de bordes y origen excluido en cono/línea) y `selectCombatantsInAoe` (fuego amigo SRD 5.2.1 incluido, exclusión opcional del lanzador). `packages/rules/src/events.ts` clona `lastAoeOverlay` en `cloneCombatState` y `advanceCombatTurn` (`combat.ts`) lo limpia al cambiar turno. `packages/rules/src/spells.ts` anota `aoe` en `acid-splash`, `burning-hands`, `thunderwave`, `sleep`, `faerie-fire` y `entangle` (`maxTargets: 3` en `bless` y `bane`), resuelve AoE geométrico (`aoeOrigin` + `board`) o explícito (`targetIds[]`) con **una tirada de daño compartida** y **salvaciones individuales**, y soporta reparto 1:1 con IDs repetidos en `eldritch-blast`, `scorching-ray` y `magic-missile` (acumulando `runningHp`/`runningTemp` en un único `SPELL_CAST` reversible). En web: `cast-spell.ts` y `agent/types.ts` suman `aoeCoord`/`aoeDirectionCoord` y `targetIds` (max 12), `TacticalBoard` pinta las casillas afectadas con `lastAoeOverlay`, `event-description.ts` resume múltiples objetivos y daño agregado, e `instructions.md`/`dice-engine.ts` documentan su uso.
- **Cierre parcial 9A (2026-12-18):** `packages/rules/src/spells.ts` — `resolveSpellSpec` devuelve `UNSUPPORTED_SPELL_METADATA` si un conjuro fuera de `CORE_SPELLS_521` tiene daño sin `attackType`/`saveAbility`, o salvación + daño sin `halfOnSave` explícito; murió el default `'dex'` en el branch de salvación y `halfOnSave: level >= 1`. `aid`: hasta 3 objetivos (`targetIds`), suma +5 (+5 por espacio extra) a PG **máximos y actuales** con efecto `spell:aid`; `eldritch-blast`: 1/2/3/4 rayos a Nv. 1/5/11/17 con ataque y crítico separados (`beamAttacks`); `chill-touch`: efecto `blocksHealing` hasta el final del próximo turno del lanzador, respetado por `resolveCastSpell`, `resolveHeal` (`HEALING_BLOCKED`) y `applyPcHealing`; `sleep`: Incapacitado hasta el final de su próximo turno + salvación repetida de SAB (`repeatSave`) que escala a Inconsciente 9 rondas o termina el conjuro, conserva concentración, termina con daño (ataque de combate y conjuros), elfos superan automáticamente; `divine-smite`: exige impacto cuerpo a cuerpo previo en el mismo turno (`Combatant.lastMeleeHitTargetId`, `SMITE_REQUIRES_MELEE_HIT`) y consume la Acción Adicional + espacio. Tests nuevos `packages/rules/tests/rul-03-spells-521.test.ts` (24) y `spells-concentration-audit.test.ts` ajustado a la regla de impacto previo; `cast-spell.ts`/`CastSpellToolOutput` exponen `beamAttacks`, `aidApplied`, `healingBlocked`.
- **Recortes declarados en 9A (los pendientes de AoE/rayos y `divine-smite`/`sleep` de tipo de criatura quedaron cerrados en 9E y RUL-03 parte B):** `aid` no revierte el bono de PG al terminar el efecto/descanso largo (duración 8 h aproximada con `expiresOnRest: 'long'`); `sleep` no modela la acción de despertar a sacudidas ni daño por rasgos/otras fuentes fuera de ataque de combate y conjuros.
- **Evidencia original (histórica):** `packages/rules/src/spells.ts:702-703` (`resolveSpellSpec` asumiendo `saveAbility: 'dex'` y `halfOnSave: fallback.level >= 1` en conjuros fuera de `CORE_SPELLS_521`), fichas actuales de `aid`, `eldritch-blast`, `chill-touch`, `sleep` y `divine-smite` en `CORE_SPELLS_521`, y ausencia de resolución multi-objetivo/AoE en tablero (retirado de *Descartado* el 2026-12-17).
- **Aceptación:** ningún conjuro no catalogado inventa salvación ni daño a la mitad **[cumplido 9A]**; los 5 conjuros citados pasan tests SRD 5.2.1 **[cumplido 9A]**; plantillas AoE (`sphere`/`cube`/`cone`/`line`), fuego amigo, reparto 1:1 y overlay `lastAoeOverlay` en `TacticalBoard` **[cumplido RUL-03 parte B]**.
- **Tamaño:** L.

### RUL-04 · Monstruos y PNJs como actores completos en combate y escena · `hecho` (9E-1 + 9E-2 + 9E-3)
- **Cierre (2026-12-18):** `packages/srd/src/{schemas,catalog}.ts` parsea `proficiencyBonus`, `savingThrows` y `skills` desde `5e-SRD-Monsters.json`; `AdventureCreatureSchema`/`CombatEnemyDefinitionSchema`/`CombatantSchema` suman `creatureType`, `savingThrows`, `skills`, `conditionImmunities` y `traitsEs` (7 criaturas de Aguas Quietas tipadas con `creatureType` y 2 no muertos con `conditionImmunities: ['poisoned']`). `combat-start.ts` hidrata desde `getMonster(srdBaseIndex)` (el pack prevalece sobre SRD) y parsea alcances de ataque (`parseAttackRangeFeet`). `packages/rules/src/resolvers.ts` incorpora `resolveActorOrCombatant` para resolver `resolveCheck`, `resolveSave`, `resolveDamageRoll` (con relaciones de daño y ruptura de `Sleep`) y `resolveConditionChange` (respetando `conditionImmunities`) sobre enemigos/aliados en combate, manteniendo `WRONG_MODE` estricto para PJs `player-declared` y habilitando `resolve_check`/`resolve_save` en modo híbrido solo cuando hay no-PJs vivos en combate (`agent.ts`). `divine-smite` suma `+1d8` radiante vs `fiend`/`undead`, `sleep` supera automáticamente vs `undead`/`construct` o inmunes a `unconscious`/`exhaustion`, y `breath_weapon` / `topple` / `repeatSave` usan `evaluateNonPcSaveMod` / `savingThrows`.
- **Tests:** `packages/rules/tests/rul-04-non-pc-actors.test.ts` (3) y `apps/web/tests/tanda9-rules-integration.test.ts`.
- **Evidencia:** `packages/rules/src/resolvers.ts` (`resolveCheck`, `resolveSave`, `resolveDamageRoll`, `apply_condition`), `packages/rules/src/combat.ts` y `apps/web/agent/tools/combat-start.ts` — las funciones de tirada y aplicación de condiciones se restringen a `state.characters` y los combatientes no-PJ carecen del statblock completo (competencias de salvación/habilidad, resistencias/inmunidades/vulnerabilidades, rasgos y acciones especiales). `Combatant.abilities` ya existe (BUG-10) y `CombatEnemyDefinitionSchema` acepta `attacksPerAction` (9B); `adventure-pack.ts` modela `AdventureCreature` con `abilities`, `skills`, `attacks`, `traitsEs` pero no competencias de salvación.
- **Plan de slices (2026-12-18):**
  - **9E-1 · statblocks hidratados (M, `nuevo`):** extender `AdventureCreatureSchema`/`CombatEnemyDefinitionSchema` y `combat-start.ts` para copiar al `Combatant` competencias de salvación/habilidad (o derivarlas de `srdBaseIndex`/pack), ataques/rasgos ya disponibles y datos de statblock necesarios para 9E-2/9E-3; tests de inicio de combate con criaturas del pack.
  - **9E-2 · `resolvers.ts` no-PJ (M–L, `nuevo`, depende 9E-1):** aceptar `enemy`/`ally` (por `combatantId` o `actorId` ambiguo resuelto explícitamente) en `resolveCheck`, `resolveSave`, `resolveDamageRoll` y `apply_condition`, con modificador de salvación/habilidad del statblock, CD declarada por input y delta/evento reversible; exponer en tools (`resolve-check`, `resolve-save`, `declare-check` solo para PJs) sin romper la frontera `player-declared` de PJs.
  - **9E-3 · resistencias/inmunidades/vulnerabilidades y tipos (M, `nuevo`, depende 9E-1):** aplicar resistencias/inmunidades/vulnerabilidades del statblock en daño de conjuros y ataques (`combat.ts`/`spells.ts` ya tienen `resolveDamageRelation`, verificar camino no-PJ), y modelar `creatureType` si se decide (`Fiend`/`Undead`) para cerrar el recorte declarado de `divine-smite` (`+1d8` vs Fiend/Undead) y ampliar inmunidades de `sleep`.
  - Coordinación: 9E-1 es la base; 9E-2 y 9E-3 pueden ir en paralelo entre sí; 9E-1/9E-3 pueden ir en paralelo a 9C-1 si se coordinan `combat-start.ts`, `agent.ts` y fixtures/tests compartidos (9E-2 toca `resolvers.ts`).
- **Qué hacer:** completar 9E-1 → 9E-2 → 9E-3; no requiere 9C/9D (paralelizable con 9C-1).
- **Aceptación (global RUL-04):** pruebas, salvaciones, resistencias elementales y condiciones sobre monstruos o PNJs se resuelven por motor con su statblock completo en `event_log`.
- **Tamaño:** L (9E-1 M + 9E-2 M–L + 9E-3 M). **Depende de:** `Combatant.abilities` (`BUG-10`, `hecho`); 9E-2/9E-3 dependen de 9E-1.

### RUL-05 · `HUD-03 Fase 2`: movimiento validado, terreno difícil y alcance real · `hecho` (9D)
- **Cierre (2026-12-18):** `packages/rules/src/board.ts` implementa `findMovementPath` (Dijkstra 8-direccional Chebyshev: obstáculos y enemigos bloquean el paso; `difficult`, `water` y casillas aliadas cuestan doble `10` ft), valida `TILE_BLOCKED`, `PATH_BLOCKED` e `INSUFFICIENT_MOVEMENT` antes de descontar `movementRemaining` (con `forced: true` e `ignoreMovementLimit: true` para excepciones), activa `board.enforceRange: true` en movimiento voluntario y agrega `set_rules` en `updateCombatBoard`. `packages/rules/src/combat.ts` (`STANDARD_5E_WEAPONS`, `getAttackRangeProfile`, `resolveCombatAttack`) y `spells.ts` (`rangeFeet` en `CORE_SPELLS_521` y `SpellFallbackMetaSchema` parseado desde `srdSpell.range` en `cast-spell.ts`) validan `OUT_OF_RANGE`, desventaja por largo alcance y desventaja a distancia con enemigo adyacente cuando `enforceRange` está activo. `/api/game/board` expone `costFeet`, `difficultSquares`, `movementRemainingAfter`, `opportunityAttackTriggers`, `set_rules` y HTTP `422` en rechazos; `TacticalBoard` y `chat.tsx` informan bloqueos y alertas de ataque de oportunidad.
- **Tests:** `packages/rules/tests/rul-05-board-phase2.test.ts` (3) y `apps/web/tests/tanda9-rules-integration.test.ts`.
- **Evidencia:** `BACKLOG.md` (`HUD-03` Fase 2), `packages/rules/src/board.ts` (geometría/distancia Chebyshev y layout; `measureGridDistance`), `apps/web/agent/tools/move-combatant.ts`, `apps/web/app/api/game/board/route.ts` y `apps/web/components/game/tactical-board.tsx` — la fase 1 funciona como pizarra sin descontar `movementRemaining`, sin terreno difícil ni validación de alcance en casillas para ataques/conjuros. `Combatant.movementRemaining` ya existe y se resetea en `resetCombatantTurnEconomy` (9B).
- **Qué hacer:** validar movimiento en `board.ts` y `/api/game/board` contra `movementRemaining`, obstáculos y casillas de terreno difícil (coste doble), descontando los pies consumidos (1 casilla = 5 ft/1,5 m), y validar alcance efectivo en casillas al atacar o lanzar conjuros en combate (`measureGridDistance`); exponer en tool/HUD el coste rechazado o descontado. **Desbloquea 9C-2 (`RUL-02b`).**
- **Aceptación:** un combatiente en combate no excede `movementRemaining` ni atraviesa obstáculos; el terreno difícil duplica coste; ataques o conjuros fuera de alcance quedan validados por distancia en grilla; el `stateDelta`/evento de movimiento es reversible y consistente con replay.
- **Tamaño:** M–L. **Depende de:** HUD-03 (`hecho`).

### RUL-06 · Progresión Nv. 2–20 real: subclases, rasgos, dotes SRD 5.2.1 y cobertura · `en curso` (Fase 1 Nv. 2–5 `hecho`; Fase 2 Nv. 6–20 `nuevo`)
- **Cierre Fase 1 — Niveles 2–5 (2026-12-19):**
  - **10A:** `CharacterSchema` suma `subclassId` y `backgroundId` (`events.ts` sincronizado); nuevo `packages/rules/src/subclasses.ts` (12 subclases oficiales SRD 5.2.1 extensibles por clase); 4 *Origin Feats* (`savage_attacker`, `skilled`, `magic_initiate`, `musician`) integrados en `SRD_FEATS_521` y `BACKGROUND_SPECS.originFeatId` (`buildCustomCharacter` aplica `tough` +2 PG y pool `lucky`); nuevo `packages/rules/src/feature-coverage.ts` con test automático `feature-coverage.test.ts`.
  - **10B:** pasivos `unarmored_movement` / `fast_movement` (`effects.ts`), `draconic_resilience` AC (`economy.ts`), `jack_of_all_trades` / `remarkable_athlete` / `danger_sense` (`modifiers.ts`, `combat.ts`), `getStandFromProneCostFeet` (`athlete`), `cunning_action` y `fast_hands` en `resolveCombatAction`, y `resolveLevelUp` extendido (`subclassId`, `fightingStyleId`, `expertiseSkills`, `bonusSkills`, `invocations`, `metamagic`, `paladins_smite` auto spell+pool, pools Nv. 2–5 y escalado).
  - **10C–10D:** `features.ts` ampliado con 15 rasgos activos/reacciones y `WILD_SHAPE_FORMS` (`wolf`, `brown_bear`, `cat`, `hawk`); hooks en `combat.ts` (`improved_critical`, `savage_attacker`, `frenzy`, `hunters_prey_colossus_slayer`, `uncanny_dodge`, `dark_ones_blessing`) y `spells.ts` (`paladins_smite`, `sculpt_spells`, `potent_cantrip`, `agonizing_blast`, `disciple_of_life`, `dark_ones_blessing`).
  - **10E:** `/api/game/level-up`, `LevelUpDialog` (elecciones Nv. 2 + selector de subclase Nv. 3), `CharacterCreatorDialog` (Dote de origen del trasfondo), `CharacterSheetDialog` (subclase), `use_feature` / `agent.ts` / `instructions.md` / `dice-engine.ts`.
- **Pendiente (Fase 2 — Nv. 6–20):** rasgos marcados `deferred` en `feature-coverage.ts` (`roving`, `aura_of_protection`, `evasion`, `indomitable`, `divine_intervention`, `magical_secrets`, `reliable_talent`, `vanish`, `spell_mastery`) y subclases adicionales opcionales.
- **Tamaño:** XL (Fase 1 cerrada; Fase 2 pendiente).

## Orden propuesto

| Tanda | Contenido | Por qué primero |
|---|---|---|
| 0 | BUG-01, 02, 06, 03, 04 · UI-01, UI-02 | Todos S/M y se ven al instante; **BUG-06 es el que puede arruinar una partida** |
| 1 | FEA-01, SYS-01, FEA-02 | Reglas, acceso y configuración de sala |
| 2 | HUD-01, HUD-02, UI-03, UI-04 | Lo que más se nota en la mesa |
| 3 | HUD-03, HUD-05, UX-01 | Superficies nuevas y mejoras de flujo en mesa |
| 4 | AUD-01 → AUD-06 | Desbloquear build/migraciones, corregir Dice v2 y cerrar seguridad antes de limpiar deuda |
| 5 | PACK-01, PACK-02, LOOK-01, PACK-03 | Cerrar la cobertura de `readAloudEs`, blindar el extractor con tests y arreglar el lookup de reglas |
| 6 | CLS-01, CLS-02, FEA-04, ECO-01 | Completar SRD 5.2.1 (12 clases + rasgos Nv 1 reales) y coherencia de tienda en escena |
| 7 | UI-07, UI-08, SYS-02 (`hecho`), SYS-03 | Rediseño de Game HUD/Ficha (previa sesión de diseño), iconografía y pulido remoto |
| 8 | BUG-09, BUG-10, BUG-11, BUG-12, BUG-13 | Bloque A: corregir bugs críticos de Modo Manual, combate Nv. 1, creación/tienda, reglas tipadas y seguridad/HUD |
| 9 | 9A `RUL-03a` (hecho) · 9B `RUL-01` (hecho) · 9C `RUL-02a/b` (hecho) · 9D `RUL-05` (hecho) · 9E `RUL-04` (hecho) · `RUL-03` parte B AoE/multi-objetivo (hecho) | Completitud de reglas SRD 5.2.1 cerrada |
| 10 | `RUL-06` Fase 1 Nv. 2–5 (hecho) · Fase 2 Nv. 6–20 (`nuevo`) | 12 subclases, Origin Feats, rasgos Nv. 2–5 y cobertura automática cerrados; queda Tier 2–4 (Nv. 6–20) |

## Decisiones cerradas

1. **SYS-01:** el motor v2 se llama **Dice** (*"Dice v2 · Beta"*).
2. **FEA-01:** el jugador carga **solo el valor de los dados** (d20 o dados de daño) y el motor suma los modificadores cuando corresponda.
3. **Retirados por ahora:** `BUG-05` (sin reproducir) y `FEA-03` (idea aún en desarrollo).
4. **PACK:** `readAloudEs` se toma **solo** de los párrafos que el módulo marca como lectura. Si una escena no tiene caja, el campo se omite; no se deriva del resumen (decisión de producto, 2026-12-10).
5. **PACK:** el pack se compila por capítulo (M2), no en un monolito con destilado: el destilado comprimía dos veces y perdía las cajas y las compuertas.
6. **Verificación con Postgres:** `apps/web/tests/supabase-store-contract.test.ts` resuelve `DATABASE_URL` **solo desde `apps/web/.env.local`** (no hace falta exportarla) y se corre antes de cerrar una tanda — **sólo ese archivo**: el resto de la suite asume `InMemoryGameStore` y, si `DATABASE_URL` está exportada en el entorno, falla en masa. Sin `.env.local` el bloque de contrato se saltea en silencio — así se ocultaron dos fallos reales de `SupabaseGameStore` (AUD-05 y BUG-07).
7. **Registro narrativo:** español **neutro por defecto** (sin `vos`, sin `vosotros`, sin mezclar conjugaciones). Aplicado el 2026-12-12 en los cuatro lugares donde se declaraba el idioma (`instructions.md`, `dice-engine.ts` Pass 2, el bloque de estado en `agent.ts` y el prompt de `tts-script.ts`); las instrucciones internas siguen en voseo y el prompt aclara que ese registro no se imita. El voseo u otro registro se pedirá por campaña con la nota de mesa (FEA-05), no editando el prompt.
8. **AoE y tablero (2026-12-17):** se retiró *"Tablero con visión, muros o plantillas de área"* de *Descartado*; su diseño (plantillas AoE y resolución multi-objetivo sobre el tablero) se definirá en Tanda 9 (`RUL-03` / `RUL-05`).

## Descartado / no hacer (para no volver a discutirlo)

- **Registro o resúmenes generados por LLM:** contradicen al motor y cuestan por evento.
- **Rotar la lista de iniciativa:** se pierde de vista a quién le toca; se fija y se resalta.
- **Chat de mesa en solitario:** no hay a quién hablarle.
- **Derivar `readAloudEs` del resumen con el modelo:** el texto deja de ser la voz del módulo. Ya se probó (v3, 10/10 derivados) y se descartó.
- **Compartir el composer entre DM y mesa:** un mensaje mal dirigido no se puede recuperar.
