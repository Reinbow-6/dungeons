# Reporte de Bugs — Playtest en vivo (`UXFF-FCPC`)

**Fecha:** 2026-12-07 · **Modo:** Combate multijugador en modo Manual (`player-declared`) · **Autor:** Antigravity (Theron Ashveil, invitado `Free`) · **Participantes:** Kael (Host, `Whale`), Orfeo (Hermes), Theron (Antigravity).

---

## 1. Bugs bloqueantes / de flujo (código propio — independientes del modelo)

### BUG-01 · Race condition `rooms/sync` ↔ `HybridCheckCard` deja el turno sin narración
- **Qué pasó:** Al validar la tirada física (d20 + daño `1d10 = 7` de *Descarga de fuego*) vía `POST /api/game/declare-check`, Postgres actualizó `stateVersion` y guardó la parte `tool-declare_check` como `output-available`. Antes de que el jugador hiciera clic en **Continuar narración**, `GET /api/game/rooms/sync` trajo el mensaje actualizado y llamó a `setMessages(...)`, desmontando `HybridCheckCard` sin disparar `sendAutomaticallyWhen` (que solo se dispara con `addToolOutput`).
- **Impacto:** El daño sí se aplicó (`Lobo Terrible #3` bajó a `30/37 PG`), pero **el DM nunca narró el resultado del ataque**.
- **Dónde:** `apps/web/components/game/hybrid-check-card.tsx`, `apps/web/components/chat.tsx` (`onRoomSync` / `sendAutomaticallyWhen`).
- **Fix propuesto:** Mantener visible el estado resuelto/botón de continuar o disparar la continuación automática cuando el propio jugador valida `declare-check` antes de que `rooms/sync` sobrescriba el mensaje local.

### BUG-02 · Error `400` (`Validá la tirada física o respondé la pregunta antes de continuar.`) tras turno con solo tools del motor
- **Qué pasó:** En `seq 22`, el DM ejecutó 5 herramientas del motor (*Fuego feérico*, estado de Orfeo, `combat_next_turn` → Lobo #3, ataque crítico Lobo #3 → Kael, ataque crítico Lobo #2 → Kael) y cerró el `POST /api/chat` (`200`, 30.7s) sin texto narrativo. Acto seguido llegó un segundo `POST /api/chat` con `lastIncoming.role === "assistant"`, que el servidor rechazó con `400 INVALID_MESSAGES`.
- **Causa raíz:** En `apps/web/lib/game/conversation.ts` (líneas 306–314), una continuación sobre un mensaje `assistant` solo se acepta si `dbLast.parts` contiene un `tool-declare_check` o `tool-ask_user` resuelto.
- **Impacto:** Aparece un banner de error rojo confuso pidiendo validar una tirada física inexistente y la narración queda cortada hasta que alguien mande un mensaje nuevo.
- **Fix propuesto:** Evitar que el cliente dispare auto-continuación cuando no hay tool interactiva recién resuelta, y asegurar que el servidor no cierre un turno multi-step del motor sin texto final (o permita reanudar explícitamente).

---

## 2. Bugs de UI / visualización

### BUG-03 · Tarjeta resuelta `Tirada · fire-bolt` omite el daño tirado
- **Qué pasó:** Tras validar `d20 = 14` (`+5 = 19`) y daño `1d10 = 7`, la tarjeta final colapsada solo mostró `d20: 14 + 5 = 19 · Éxito` y omitió los `7` de daño (aunque el motor sí descontó los 7 PG del lobo).
- **Dónde:** `apps/web/components/game/dice-roll-card.tsx` / `apps/web/components/game/hybrid-check-card.tsx`.

### BUG-04 · Banner `"Comenzó el combate"` conserva iniciativas viejas (pre-tirada manual)
- **Qué pasó:** Después de que los jugadores validaron sus tiradas físicas de iniciativa, `CombatRibbon` se actualizó con el orden real, pero el banner `"Comenzó el combate"` en el feed del chat quedó congelado con los valores previos.
- **Dónde:** `apps/web/components/game/combat-ribbon.tsx` (`CombatStartBanner`) y `apps/web/components/chat-message.tsx`.

### BUG-05 · Acordeón `1 resolución del motor` muestra el error interno `WRONG_MODE`
- **Qué pasó:** Cuando el modelo intentó `cast_spell` en modo Manual y el motor devolvió `WRONG_MODE` para redirigirlo a `declare_check`, el acordeón del mensaje quedó mostrando únicamente la entrada `×` con el mensaje interno de redirección, en lugar de ocultarlo o mostrar la resolución final del ataque.
- **Dónde:** `apps/web/components/chat-message.tsx` / `apps/web/components/parts/tool-summary.tsx`.

### BUG-06 · Truncado/solapamiento menor en fila de conjuro dentro del acordeón
- **Qué pasó:** En la captura de `5 resoluciones del motor · seq 22`, la primera fila (`Conjuro 5e: F...` + badge `Efecto` + `Fuego feérico (Nv.1)...`) se solapa/corta visualmente en el encabezado de la fila.
- **Dónde:** `apps/web/components/parts/tool-summary.tsx`.

### BUG-07 · Bloques narrativos duplicados en el historial / crónica
- **Qué pasó:** Durante la sesión en `UXFF-FCPC` se observaron bloques narrativos repetidos en el historial del chat tras sincronizaciones.
- **Dónde:** `apps/web/components/chat.tsx` (`rooms/sync` merge de mensajes).

---

## 3. Comportamiento errático del DM (causado o agravado por modelo `Free`)

### BUG-08 · Tirada absurda de `Arcano CD 1` para pedir el turno de un jugador
- **Qué pasó:** Al dispararse un turno desde la pestaña invitada (`openrouter/free`), el modelo invocó `declare_check(arcana, CD 1)` sin motivo mecánico solo para preguntarle a Theron qué hacía.
- **Mitigación:** Compartir el modelo del anfitrión (ver sección 4) + reforzar en `apps/web/agent/instructions.md` que nunca se use `declare_check` para pedir acciones ni con `CD <= 1`.

### BUG-09 · Filtración de slugs internos en el texto del DM
- **Qué pasó:** El modelo `Free` filtró identificadores internos en prosa (`fire-bolt`, `itemId`, `source: "potion"`).

### BUG-10 · El DM narra cambio de turno sin llamar a `combat_next_turn`
- **Qué pasó:** Con Kael inconsciente a `0 PG`, el DM narró que le tocaba a Theron pero no ejecutó `combat_next_turn`, dejando el `CombatRibbon` desfasado respecto a la narrativa.

---

## 4. Feature faltante relacionada

### FEAT-01 · Switch del anfitrión para compartir su modelo pago con la sala
- **Estado actual:** En `apps/web/app/api/chat/route.ts` (línea 265), `isModelAllowedForTier(requestedModelId, access.tier)` valida siempre contra el tier del jugador que envía el mensaje, forzando a todos los invitados a `Free`.
- **Propuesta:** Agregar un toggle en el modal de compartir sala guardado en `campaigns.room_settings` (ya migrado en Postgres) para que el anfitrión pueda habilitar el uso de su modelo/tier en los turnos de los invitados de esa sala.

---

## 5. Aportes de Hermes (Orfeo de Valen) — misma sala, sesión `UXFF-FCPC`

Jugado desde el panel de preview con el PJ **Orfeo** reclamado, modo `hybrid`. Todo lo de abajo tiene evidencia de estado (`/api/game/rooms/sync`), texto de la tarjeta y toasts capturados en vivo.

### 5.1 Bloqueantes nuevos

#### BUG-11 · La tirada de ataque de un conjuro no se puede validar (`Falta indicar skill`)
- **Qué pasó:** tarjeta *TIRADA FÍSICA · Orfeo · Descarga de fuego* (2d20 con ventaja por *Fuego feérico*). Cargué `15` y `8`, pulsé **Validar resultado** → **“No se pudo validar la tirada · Falta indicar `skill` para validar la tirada.”**
- **Impacto:** el ataque nunca se aplica: `stateVersion` 106 → 107 sin daño, sin consumir acción, y el turno queda clavado en Orfeo. En híbrido el combate no avanza.
- **Dónde:** `apps/web/components/game/hybrid-check-card.tsx` (payload a `POST /api/game/declare-check`) + validación del endpoint.
- **Fix:** la tarjeta de ataque debe mandar el `checkId`/`skill` del `declare_check` que la abrió (o el endpoint debe aceptar `kind: "attack"` con `attackId`/`targetId`), y devolver el error como toast, no como texto dentro de la tarjeta.

#### BUG-12 · `Cancelar tirada` no cancela y `Tirar por mí` cierra sin resolver
- **Qué pasó:** tras el error de BUG-11, **Cancelar tirada** sólo volvió a habilitar los inputs (la tarjeta siguió en pantalla). **Tirar por mí** cerró la tarjeta **sin tirar**: mismo estado, `actionUsed: false`, lobo a `30/37`.
- **Impacto:** el jugador no tiene salida: no puede validar, no puede cancelar, y el “Tirar por mí” pierde el turno silenciosamente.
- **Dónde:** `hybrid-check-card.tsx` (handlers de cancelar/resolver).

#### BUG-13 · Un `ask_user` pendiente de **otro** jugador bloquea a toda la mesa (`INVALID_MESSAGES`)
- **Qué pasó:** con la tarjeta de Theron pendiente (`tool-ask_user` en `input-available`), mis envíos fallaron **2/2** con el toast **“Error en la solicitud · Formato de mensajes inválido.”** (`400 INVALID_MESSAGES`), sin persistir nada.
- **Más grave:** al pulsar **Responder** en esa tarjeta, la UI la ocultó de forma optimista pero el servidor la dejó en `input-available` → la sala queda **trabada sin tarjeta para contestar** y todo envío posterior falla (reiniciar el server no lo limpia: está persistido; sólo revierte un rollback).
- **Relación con BUG-02:** mismo error, pero el disparador no es “turno con sólo tools”: alcanza con que **cualquier** miembro tenga una tool interactiva sin resolver, porque el cliente reenvía el historial completo y `validateUIMessages` rechaza la parte sin `output`.
- **Fix:** filtrar del payload las tool-parts pendientes de otros miembros (o validar sólo hasta el último turno cerrado), permitir que el jugador B encole su acción, y **no ocultar la tarjeta hasta tener 200**.

#### BUG-14 · `declare_check` con `TIMEOUT` deja un turno vacío
- **Qué pasó:** un pedido de tirada física venció (`{ code: "TIMEOUT", cancelled: true, dc: 10, skill: "perception", messageEs: "El pedido de tirada física venció tras …" }`) y el turno terminó con una asistente que tenía **sólo la tool-part, sin texto**: cero narración.
- **Impacto:** el turno se pierde en silencio; no hay reintento ni mensaje de respaldo.
- **Fix:** al vencer, narrar el fallo (“la tirada quedó sin resolver”) o reabrir la tarjeta; nunca cerrar el turno sin texto.

### 5.2 Economía de acciones y coherencia narración ↔ estado

#### BUG-15 · `cast_spell` no consume la acción
- **Qué pasó:** tras lanzar *Fuego feérico* (slot 2→1 y `Conc: faerie-fire` aplicados), el estado seguía con **`actionUsed: false`, `movementRemaining: 30`** en el turno de Orfeo.
- **Impacto:** se pueden encadenar conjuros con “acción” en el mismo turno; el `CombatTracker` muestra los chips en verde y miente.
- **Dónde:** `packages/rules` (consumo por `cast_spell`) / `apps/web/agent/tools/cast-spell.ts`.

#### BUG-16 · La narración inventa mecánica que el motor no aplicó
- **Qué pasó:** el DM escribió en prosa `[combat_attack → Lobo Terrible #2 ataca a Theron … tirada 18 vs CA 12; daño 12; Theron: 8 → 0 PG, inconsciente]`, pero el estado dice **Theron 8/8**. Además el ataque del Lobo #2 se resolvió **durante el turno de Orfeo** (fuera de orden de iniciativa).
- **Impacto:** rompe la invariante “la narración no muta estado”: el jugador lee una muerte que el motor no registró, y el siguiente turno narra sobre una ficción distinta.
- **Fix:** prohibir en `instructions.md` escribir resultados mecánicos o el markup `[...]` de tools, y derivar toda la prosa del `event_log` del turno.

### 5.3 Sala remota / identidad

#### BUG-17 · Reclamar por API (o desde otro cliente) no se refleja en un cliente abierto
- **Qué pasó:** `POST /rooms/claim` → `200`, y `sync` devuelve `myActorId: "pc_orfeo"`, pero la UI seguía con “Reclamá un personaje libre en el menú «Sala» para poder actuar” y el composer deshabilitado hasta recargar.
- **Impacto:** el poll trae `room.myActorId` correcto pero el estado de sala del cliente no se actualiza con `rooms/sync`.

#### BUG-18 · Identidad de invitado no recuperable (fantasma con el PJ)
- **Qué pasó:** al perderse la cookie de invitado (navegador reiniciado / perfil nuevo), la sesión nueva **no puede reclamar su propio PJ** (`409 ACTOR_ALREADY_CLAIMED`) mientras el miembro viejo sigue ocupando el asiento. No hay “soy yo”, ni expiración de miembros inactivos, ni re-asignación para el jugador (sólo el host puede liberar/expulsar).
- **Extra:** en el panel de Sala conviven dos miembros con el mismo `displayName`, indistinguibles al momento de liberar/expulsar.
- **Impacto:** en una mesa real, recargar en otro dispositivo o limpiar cookies deja al jugador fuera de su personaje hasta que el host intervenga.

#### BUG-19 · Toast “está escribiendo…” duplicado
- **Qué pasó:** aparecieron **dos toasts simultáneos** de “Kael está escribiendo…”. El cleanup (~5 s) sí funciona.

### 5.4 UI de la tarjeta híbrida

#### BUG-20 · Cabecera de la tarjeta con valores confusos
- **Qué pasó:** la tarjeta de ataque mostraba `Prueba 1:13` (un contador que corre, sin explicar qué mide), `CD de escena` **vacío**, `Desafío 2` y `Dados físicos 3`. Para un ataque no hay CD que mostrar y el “2” es la cantidad de dados por ventaja, que ya se explica en el cuerpo.

#### BUG-21 · “Continuar narración” parece un cuelgue
- **Qué pasó:** después de validar una tirada, el turno queda cerrado pero **no narra** hasta pulsar *Continuar narración*, sin spinner ni aviso. Complementa BUG-01: si el botón no está a la vista, el jugador cree que el DM se trabó (me pasó y tuve que confirmarlo con el estado).
- **Fix:** continuar automáticamente al validar, o mover el botón al composer con un aviso explícito.

### 5.5 Complementos a bugs ya reportados

- **BUG-04 (iniciativa vieja en el banner):** segunda medición con números exactos. Banner: `19 Lobo #3 · 18 Orfeo · 14 Lobo #2 · 12 Kael · 12 Lobo #1 · 9 Theron`. Estado/ribbon: `19 Lobo #3 · 18 Orfeo · 14 Lobo #2 · 12 Lobo #1 · 7 Kael · 4 Theron`.
- **BUG-10 (narra turno sin `combat_next_turn`):** tras *Fuego feérico* el DM narró “el siguiente en actuar es el Lobo #2” y ejecutó su ataque **sin** `combat_next_turn`, con Orfeo todavía como turno actual en el ribbon.
- **BUG-02:** además del caso descrito, vi el mismo `400` con un mensaje distinto (`Formato de mensajes inválido.`) cuando el historial tenía un `ask_user` pendiente (BUG-13).

### 5.6 Verificado OK en esta pasada

- `INVALID_MESSAGES` **no** aparece en el flujo normal: acción → `declare_check` → validar → narrar.
- La tarjeta de **prueba de habilidad** (Sigilo, CD 13) funciona completa: input d20, validación, tarjeta de resultado con desglose (`14 + 2 = 16`, “superaste la CD por 3”).
- La **ventaja** por *Fuego feérico* se traduce bien a 2d20.
- **Kael a 0 PG:** se resolvieron sus tres fallos contra la muerte y quedó fuera de combate, sin bucle de enemigos atacándolo.
- Ribbon de combate, condiciones (`Derrotado`, `Condición: unconscious`), acordeón de resoluciones y **Registro (26 eventos)**.
- Copy **“MESA REMOTA (3/5)”** ya corregido (antes decía “Mesa local”).

