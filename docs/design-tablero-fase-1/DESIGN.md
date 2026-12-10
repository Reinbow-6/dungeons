# Diseño — Tablero por Coordenadas · Fase 1 (`HUD-03`)

**Estado:** Propuesta de diseño lista para revisión (previa a implementación)  
**Referencia base:** [`docs/design-audit-2026-12-05/mockup-hud-combate.html`](../design-audit-2026-12-05/mockup-hud-combate.html) · [`DESIGN.md`](../../DESIGN.md) · [`BACKLOG.md`](../../BACKLOG.md)  
**Prototipo interactivo:** [`mockup-tablero-fase-1.html`](./mockup-tablero-fase-1.html)

---

## 1. Problema y alcance

La pregunta real detrás de pedir un tablero en Dungeons no es *"quiero un VTT completo"*, sino:

> **«¿Dónde estoy yo, dónde está el lobo y a cuántos metros quedo para llegar?»**

En Tanda 2 ya existen el orden de iniciativa fijo (`CombatRibbon`), los PG visibles y el registro natural (`EventLog`). Lo único que sigue viviendo solo en la imaginación —y se desincroniza entre dos humanos o entre el jugador y el DM— es la posición relativa de las fichas.

### Qué SÍ es Fase 1 (Pizarra compartida)

- **Overlay a pantalla completa (`100dvh`)** abierto bajo demanda desde el combate; nunca encajonado en el HUD lateral de `360px`.
- **Grilla por coordenadas** (`A1..J8` por defecto `10×8`, con presets `8×6`, `10×8`, `12×8`, `16×12`), escala estándar D&D 5e: **`1 casilla = 1,5 m (5 pies)`**.
- **Posición `(x, y)` persistida** en cada combatiente del estado de campaña, con colocación inicial automática y determinista al iniciar el combate.
- **Movimiento libre de pizarra** (arrastrar con Pointer Events, tap-para-mover en táctil y flechas en teclado), con lectura en vivo de distancia recorrida comparada *de forma informativa* contra `movementRemaining`.
- **Regla de medición** (Chebyshev 5e: `max(|dx|, |dy|)`) entre cualquier par de casillas o fichas.
- **Marcas visuales de tiza (opcionales, sin reglas):** pintar casillas de *obstáculo*, *agua* o *terreno difícil* solo como referencia visual de la escena (p. ej. el río del Muelle de Aguas Quietas), sin bloquear arrastres ni calcular línea de visión.
- **Sincronización multijugador** sobre la infraestructura existente (`POST /api/game/board` + `useRoomSync` + broadcast efímero de arrastre).
- **Resumen textual determinista para el DM** (~50–80 tokens) inyectado en `buildDmDynamicTurnContext` + tool liviana `move_combatant` para que el DM pueda mover enemigos en su turno.

### Qué NO es Fase 1 (Fase 2 o descartado)

| Excluido | Motivo |
| --- | --- |
| Bloquear movimiento por `movementRemaining` | Fase 2 — solo si Fase 1 se usa de forma sostenida. En Fase 1 la pizarra avisa, nunca traba. |
| Validar alcance de armas o conjuros | Fase 2 — acoplaría `resolveCombatAttack` y `castSpell` al tablero antes de validar su uso real. |
| Línea de visión, niebla de guerra, muros mecánicos, iluminación dinámica | Descartado (`BACKLOG.md`): eso es Foundry/Roll20, no Dungeons. |
| Plantillas de área (conos, esferas, cubos) | Descartado en Fase 1; la regla alcanza para estimar radios. |
| Subida de mapas de imagen / tokens personalizados por archivo | Fuera de alcance; el producto es *papel y tinta*, no asset manager. |
| Tablero incrustado dentro del HUD de `360px` | Descartado: a 360px una grilla de 8 columnas deja celdas de 38px ilegibles e intocables. |

---

## 2. Punto de entrada e integración con el Shell

### Dónde vive el disparador

1. **En `CombatRibbon` (combate activo):** botón compacto **`Tablero`** (ícono de grilla + texto `Tablero` en `sm+`, solo ícono con `aria-label="Abrir tablero táctico (Alt+B)"` en `<640px`), ubicado justo a la izquierda de `Pasar turno`.
   - Atajo de teclado global (cuando no hay foco en un input/textarea): **`Alt+B`** abre/cierra el tablero.
   - Si el combate ya tiene posiciones movidas, no agrega badges ruidosos (respetando la regla de un solo acento por pantalla de `DESIGN.md` §5).
2. **En `ChatHeader`:** **no** se agrega otro botón permanente al header de `44px` para no recargar el chrome fuera de combate.
3. **Al cerrar (`Esc`, botón `Cerrar tablero` o `✕`):** vuelve instantáneamente al hilo del chat preservando el scroll y el foco en el disparador.

### Por qué overlay a pantalla completa y no panel dividido

- En desktop (`1280px`–`1440px`), el chat + HUD derecho (`360px`) ya consumen todo el ancho útil; agregar una tercera columna comprime la prosa del DM.
- En móvil (`390×844`), el tablero necesita el 100% del viewport (`100dvh`) con `env(safe-area-inset-*)`.
- Se implementa sobre el primitivo modal (`<dialog>` nativo o `@base-ui/react/dialog` con `overscroll-behavior: contain` y `overflow: hidden` en `::backdrop`), respetando la arquitectura de modales del repo y evitando `overflow: hidden` en `body`.

---

## 3. Anatomía visual y contrato `DESIGN.md`

Todo el tablero respeta **papel y tinta**: `--radius: 0rem` (`rounded-none`), bordes de `1px`, tokens oklch de `apps/web/app/globals.css` (claro y oscuro), cero colores literales de Tailwind, y un único acento `primary` (ámbar) por vista.

```
┌─────────────────────────────────────────────────────────────────────────┐
│ [d20] Tablero · Muelle de Aguas Quietas     [Ronda 2 · Turno: Alba] [✕] │  44px (Header)
├─────────────────────────────────────────────────────────────────────────┤
│ ┌──────────────────────────────┐                                        │
│ │ [Mover V] [Medir M] [Tiza T] │  [- 100% + Ajustar]  [⋯ Grilla]        │  Toolbar flotante
│ └──────────────────────────────┘                                        │
│                                                                         │
│         A     B     C     D     E     F     G     H     I     J         │
│      ┌─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┐      │
│    1 │     │     │     │     │░░░░░│░░░░░│     │     │     │     │      │
│    2 │     │     │     │     │░░░░░│     │     │     │     │     │      │
│    3 │     │     │ [A] │     │     │[G1] │     │     │     │     │      │  Canvas
│    4 │     │ [L] │     │     │     │     │ [T] │     │     │     │      │  (flex-1,
│    5 │≈≈≈≈≈│≈≈≈≈≈│     │ [M] │     │     │     │     │     │     │      │   pan/zoom,
│    6 │≈≈≈≈≈│≈≈≈≈≈│≈≈≈≈≈│     │     │     │     │     │     │     │      │   touch:none)
│      └─────┴─────┴─────┴─────┴─────┴─────┴─────┴─────┴─────┴─────┘      │
│                                                                         │
│                                    ┌──────────────────────────────────┐ │
│                                    │ Lobo (B4) → Alba (C3)            │ │  Tarjeta medición
│                                    │ 1 casilla · 1,5 m · cuerpo a c.  │ │  o Inspector ficha
│                                    └──────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────────────────┤
│ [18 Alba (TURNO)] [15 G1] [14 Miro] [12 Lobo] [9 Tessa]  [Caídos: 1]    │  44px (Footer
│                                              [Pasar turno] [Cerrar]     │   de iniciativa)
└─────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Tipografía y escala (sin medios píxeles)

- **Título de escena (header):** `Newsreader` (`font-serif`), `text-sm sm:text-base font-semibold tracking-tight`.
- **Coordenadas de ejes (`A..J`, `1..8`), distancias, iniciativa, PG:** `Geist Mono` (`font-mono tabular-nums`), `text-[10px]` en ejes/badges y `text-xs` en lecturas principales.
- **Labels uppercase (`RONDA`, `TURNO`, `ALCANCE`):** `text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground`.
- **Controles y botones:** `Geist` (`font-sans`), `text-xs font-medium`.

### 3.2 Anatomía de las fichas (Tokens)

En lugar de círculos genéricos, las fichas son **cuadrados arquitectónicos** (`44×44px` en zoom `100%` dentro de celdas de `56×56px`, `rounded-none`, `1px` borde) para mantener coherencia geométrica y target táctil ≥ 44px:

| Estado / Tipo | Tratamiento visual | Accesibilidad (no solo color) |
| --- | --- | --- |
| **PJ / Aliado** | Fondo `bg-card`, borde `border-border`, avatar/inicial con token `--avatar-1..6`, filo inferior `2px` en color de avatar o `primary`. | Borde recto continuo + etiqueta corta legible (`A`, `M`, `T`). |
| **Enemigo** | Fondo `bg-card`, borde `border-destructive/50`, texto en `text-destructive`, filo inferior `2px` en `destructive`. | **Marcador triangular en esquina superior derecha** (diferenciable incluso en daltonismo o *Forced Colors Mode*). |
| **Turno activo** | `outline: 2px solid var(--primary); outline-offset: 2px;` + tinte `bg-primary/[0.06]` (`dark:bg-primary/[0.14]`). | Etiqueta `TURNO` en header/footer + `aria-current="step"`. **Sin pulso continuo.** |
| **Seleccionado** | Borde `border-primary` + sombra sutil de elevación solo durante el arrastre (`translateY(-2px)`). | Foco visible `focus-visible:ring-2 focus-visible:ring-ring`. |
| **Condiciones activas** | Micro-punto `size-1.5` en esquina superior izquierda (`bg-dice` o `bg-primary`) + listado completo en el inspector al tocar. | Nunca apila 4 chips ilegibles encima de la ficha. |
| **Barra de PG** | Barra `h-1` pegada al borde inferior interno de la ficha (`bg-success` >50%, `bg-primary` 25–50%, `bg-destructive` ≤25% o enemigo). | Valor exacto `18/22 PG` en inspector y barra inferior. |
| **Desambiguación** | Si hay 2+ combatientes con la misma inicial (p. ej. *Goblin arquero*, *Goblin jefe*, *Goblin 2*), el algoritmo genera abreviaturas únicas (`GA`, `GJ`, `G2`, máx. 2–3 chars `font-mono`). | Jamás muestra dos fichas idénticas `G` y `G`. |
| **Derrotados** | Por defecto salen de la grilla a un chip `Caídos (N)` en la barra inferior para no estorbar celdas transitables. Con el toggle *"Mostrar caídos"* aparecen en su última casilla con `opacity-45`, línea diagonal `×` y **no bloquean** el paso de fichas vivas. | `aria-label="Goblin jefe, derrotado en F2"`. |

### 3.3 Marcas visuales de tiza (solo referencia, sin reglas)

En el mockup original (`mockup-hud-combate.html`), Muelle de Aguas Quietas mostraba 3 celdas sombreadas de muro y 5 de agua. Eso responde una necesidad real de mesa (*"el río está abajo a la izquierda, las cajas arriba"*), sin convertir el producto en un VTT:

- **3 tipos de tiza visual:**
  - **Obstáculo / Muro** (`obstacle`): tramado diagonal sutil sobre `bg-muted` (`repeating-linear-gradient`), borde interno `border-border/70`.
  - **Agua / Barro** (`water`): tinte frío suave (`color-mix(in oklab, var(--info-or-avatar-3) 14%, var(--card))`) con patrón de ondas mínimas.
  - **Terreno difícil / Peligro** (`difficult`): tinte ámbar/terracota muy tenue (`color-mix(in oklab, var(--primary) 10%, var(--card))`) con trama punteada.
- **Regla dura:** las marcas de tiza **jamás bloquean** el drop ni alteran cálculos del motor. Solo el Anfitrión (o jugador en Solo) puede pintar/borrar tiza. Se guardan como `tiles: Record<"x,y", BoardTileKind>` compacto.

---

## 4. Modelo de interacción (Desktop, Móvil y Teclado)

### 4.1 Tres formas de mover una ficha (todas de primera clase)

1. **Arrastrar y soltar (Desktop y Touch):**
   - Usa **Pointer Events** (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) con `setPointerCapture(pointerId)` y protección multi-touch (ignora punteros secundarios mientras hay un drag activo).
   - Umbral de arrastre de `6px`: un tap rápido selecciona la ficha sin moverla por accidente.
   - Durante el drag:
     - La casilla origen conserva un **fantasma punteado** (`border-dashed border-primary/50`).
     - Una línea SVG en vivo conecta origen → casilla bajo el puntero.
     - La casilla destino válida se ilumina (`bg-primary/[0.08] border-primary/50`); si está ocupada por otra ficha viva, se marca en `destructive/10` (`Ocupada`).
     - La tarjeta de medición muestra en vivo: `Alba · C3 → E4 · 2 casillas · 3 m` y, si corresponde, `Restante: 9 m` (si supera `movementRemaining`, tiñe el aviso en `primary`: `Supera 9 m (libre)` — **informativo, no bloquea**).
   - Al soltar: snap instantáneo a la casilla (`transform` GPU, `140ms cubic-bezier(0.23, 1, 0.32, 1)`). `Esc` cancela el arrastre y devuelve la ficha al origen.

2. **Tap para seleccionar + Tap en casilla destino (Clave en móvil `390px`):**
   - Tocar una ficha que podés controlar la selecciona, abre el micro-inspector y resalta suavemente las casillas dentro de su `movementRemaining` (guía visual pasiva, no restricción).
   - Tocar cualquier casilla vacía mueve la ficha ahí de inmediato. Tocar la misma ficha o un espacio fuera la deselecciona.
   - Evita pelear con el dedo tapando la ficha en pantallas chicas y separa limpiamente *pan* (arrastrar el fondo) de *mover* (tocar ficha → tocar destino o arrastrar desde la ficha).

3. **Teclado (Accesibilidad completa):**
   - `Tab` recorre barra de herramientas → fichas → tira de iniciativa.
   - Con una ficha controlable seleccionada: **Flechas (`↑ ↓ ← →`)** mueven 1 casilla por pulsación (sin animación lenta; respuesta inmediata per `emil-design-eng`).
   - Atajos directos: `V` (Mover), `M` (Medir), `T` (Tiza, solo host), `+` / `-` (Zoom), `0` (Ajustar grilla al viewport), `Esc` (cancela drag → limpia medición → deselecciona ficha → cierra tablero).

### 4.2 Herramienta Medir (`M` o `Shift + arrastrar`)

- En modo **Medir**: arrastrar (o tocar casilla A y luego casilla B) traza una línea recta arquitectónica con nodos cuadrados en origen y destino.
- **Cálculo 5e estándar (Chebyshev):**
  - `squares = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))`
  - `meters = squares * 1.5` (formateado en español rioplatense: `1,5 m`, `3 m`, `4,5 m`)
  - `feet = squares * 5` (mostrado en tooltip o detalle secundario si hace falta)
  - Etiqueta táctica derivada: `0` = misma casilla · `1` = `cuerpo a cuerpo` · `2–6` = `corto` · `>6` = `largo`.
- Si origen y/o destino contienen combatientes, la tarjeta los nombra automáticamente: `Lobo (B4) → Alba (C3) · 1 casilla · 1,5 m · cuerpo a cuerpo`.
- También disponible desde el micro-inspector de cualquier ficha con el botón **`Medir desde acá`**.

### 4.3 Pan, Zoom y comportamiento Mobile-Native

- El contenedor del lienzo usa `touch-action: none` y `overscroll-behavior: contain` (el resto del overlay nunca dispara pull-to-refresh).
- **Zoom:** `60%` a `160%` (pasos de `20%`, rueda del ratón con `Ctrl`/pinch, o botones `−` / `+` / `Ajustar`). En móvil, **`Ajustar`** encaja la grilla al ancho disponible manteniendo celdas mínimas de `38px` con pan fluido en dos ejes si la grilla es grande (`12×8` o `16×12`).
- Todos los controles táctiles en móvil tienen mínimo `44×44px`, `touch-action: manipulation`, `user-select: none` y `-webkit-tap-highlight-color: transparent`.
- Todos los estilos `:hover` quedan acotados a `@media (hover: hover) and (pointer: fine)` para evitar hover pegado en iOS/Android.
- En el footer móvil (`<640px`), la tira de iniciativa hace scroll horizontal nativo (`overflow-x-auto`) sin romper el viewport, y el padding inferior respeta `env(safe-area-inset-bottom)`.

---

## 5. Arquitectura de datos, eventos y sincronización

Respeta estrictamente las invariantes de `AGENTS.md`: **todo cambio de estado ocurre en funciones puras en `packages/rules` y persiste por `appendEvent` con control optimista contra `logHeadSeq`.**

### 5.1 Esquema Zod v3 (`packages/rules/src/types.ts`)

```ts
export const GridPositionSchema = z.object({
  x: z.number().int().min(0).max(23),
  y: z.number().int().min(0).max(23),
});
export type GridPosition = z.infer<typeof GridPositionSchema>;

export const BoardTileKindSchema = z.enum(['obstacle', 'water', 'difficult']);
export type BoardTileKind = z.infer<typeof BoardTileKindSchema>;

export const CombatBoardSchema = z.object({
  cols: z.number().int().min(4).max(24).default(10),
  rows: z.number().int().min(4).max(24).default(8),
  cellFeet: z.literal(5).default(5),
  /** Clave "x,y" -> tipo de tiza visual (sin efecto mecánico en Fase 1). */
  tiles: z.record(z.string(), BoardTileKindSchema).optional(),
});
export type CombatBoard = z.infer<typeof CombatBoardSchema>;
```

- `CombatantSchema` suma `position: GridPositionSchema.optional()` (100% retrocompatible con campañas ya guardadas en Postgres).
- `CombatStateSchema` suma `board: CombatBoardSchema.optional()`.

### 5.2 Módulo puro `packages/rules/src/board.ts`

Funciones puras, deterministas y testeables sin UI:

1. **`createInitialBoardLayout(combatants, options?)`:**
   - Elige tamaño default: `10×8` (o `12×8` si hay >8 combatientes).
   - Agrupa `pc` y `ally` en el tercio izquierdo (`x = 1..2`, centrados en `y`) y `enemy` / `neutral` en el tercio derecho (`x = cols - 3 .. cols - 2`, centrados en `y`), garantizando **0 colisiones** y orden determinista.
   - Se llama automáticamente al final de `startCombat()` (y perezosamente la primera vez que se abre el tablero en un combate viejo sin `board`).
2. **`measureGridDistance(from, to)`:**
   - Devuelve `{ squares, feet, meters, band }` usando Chebyshev 5e.
3. **`formatGridCoord(pos)` / `parseGridCoord(label)`:**
   - `{ x: 2, y: 2 } ↔ "C3"`.
4. **`moveCombatantOnBoard(state, input, ctx)`:**
   - Valida que haya combate activo, que el combatiente exista y no esté derrotado, que `to` esté dentro de `[0..cols-1, 0..rows-1]`, y que no haya otro combatiente **vivo** en `to` (error tipado `CELL_OCCUPIED` / `OUT_OF_BOUNDS`).
   - Emite `GameEvent` de tipo `BOARD_TOKEN_MOVED` con `delta.combatantPositions`.
5. **`updateCombatBoard(state, input, ctx)`:**
   - Permite al anfitrión cambiar `cols`/`rows` (re-clamp de fichas si se achica la grilla), pintar/borrar `tiles` o ejecutar `resetLayout`.
   - Emite `GameEvent` de tipo `BOARD_UPDATED`.
6. **`summarizeBoardForPrompt(combat)`:**
   - Produce el resumen textual compacto para el LLM (ver §6).

### 5.3 Eventos y política de ruido en el Registro

- Se agregan `BOARD_TOKEN_MOVED` y `BOARD_UPDATED` a `EventTypeSchema` y su soporte en `applyDelta` (`packages/rules/src/events.ts`), garantizando **rollback completo** (si volvés a una ronda anterior, las fichas vuelven a donde estaban).
- **En `EventLog` (pestaña Registro):** para evitar que 8 ajustes de posición ensucien la crónica de combate, `describeGameEvent` formatea `BOARD_TOKEN_MOVED` con un flag `quiet: true` (visible en el **Log dev** y opcionalmente agrupable o colapsado en Registro, sin disparar toast flotante intrusivo en cada movimiento propio). En sala remota, un movimiento de *otro* jugador sí actualiza el tablero en vivo.

### 5.4 API, permisos y sincronización multijugador

- **Endpoint:** `POST /api/game/board`
  - Acciones:
    - `{ campaignId, action: "move_token", combatantId, to: { x, y }, expectedSeq }`
    - `{ campaignId, action: "set_tile", x, y, kind: "obstacle" | "water" | "difficult" | null, expectedSeq }`
    - `{ campaignId, action: "resize", cols, rows, expectedSeq }`
    - `{ campaignId, action: "reset_layout", expectedSeq }`
- **Matriz de permisos (reutiliza `apps/web/lib/game/permissions.ts`):**

| Rol / Modo | Mover mi PJ | Mover otros PJ | Mover enemigos / aliados | Tiza / Redimensionar / Reset |
| --- | --- | --- | --- | --- |
| **Solo / Mesa local** | Sí | Sí | Sí | Sí |
| **Sala remota — Anfitrión (`owner`)** | Sí | Sí | Sí | Sí |
| **Sala remota — Jugador (`player`)** | Sí (libre, con aviso suave si no es su turno) | No (solo lectura + medir) | No (solo lectura + medir) | No |

- **Concurrencia optimista (`StaleSeqError`):**
  - Si Alba y Miro mueven sus fichas al mismo segundo, el segundo request recibe `StaleSeqError` internamente en el servidor, recarga el estado head **una vez**, verifica que la casilla destino siga libre y reintenta el `appendEvent` de forma transparente antes de responder `200`. Si realmente chocaron en la misma casilla, responde `409 CELL_OCCUPIED` y el cliente hace rollback optimista de la ficha con un aviso breve.
- **Realtime (`use-room-sync.ts`):**
  - **En vivo durante el arrastre:** evento broadcast efímero `board_drag` (throttle `100ms`, `{ combatantId, to, memberId }`) sobre el mismo canal Supabase Realtime ya abierto para `typing`. Los demás jugadores ven un contorno fantasma mientras alguien arrastra.
  - **Al confirmar el drop:** `POST /api/game/board` incrementa `stateVersion` y llama `notifyPeers({ reason: "board_move", version })`, disparando la sincronización autoritativa que ya funciona en `useRoomSync`.

---

## 6. Integración con el Agente DM

### 6.1 Contexto textual compacto en `buildDmDynamicTurnContext`

Cuando `state.combat?.active` tiene `board` y al menos un combatiente con `position`, `summarizeBoardForPrompt(activeCombat)` agrega una sección corta (típicamente **45–80 tokens**):

```markdown
### Tablero táctico (10×8 · 1 casilla = 1,5 m)
- Posiciones: Alba (C3), Miro (D5), Tessa (G4) | Lobo (B4), Goblin arquero (F3)
- Distancias clave (Chebyshev 5e):
  - Alba ↔ Lobo: 1 casilla (1,5 m · cuerpo a cuerpo)
  - Alba ↔ Goblin arquero: 3 casillas (4,5 m)
  - Miro ↔ Lobo: 2 casillas (3 m)
  - Tessa ↔ Goblin arquero: 1 casilla (1,5 m · cuerpo a cuerpo)
```

**Reglas de compresión (para no inflar el prompt):**
- Lista solo distancias **PJ/Aliado ↔ Enemigo vivo** ordenadas de menor a mayor, topeado a los 8 pares más cercanos (o todos si son ≤8).
- Nunca envía el mapa ASCII ni la matriz de `80` celdas al LLM.
- Si hay marcas de tiza en casillas adyacentes a combatientes o zonas nombrables, agrega a lo sumo una línea resumen opcional (`Terreno marcado: agua en A5–C6, obstáculo en E1–F2`) o se omite si no hay tiza.

### 6.2 Tool liviana para el DM (`move_combatant`)

Para que el tablero no quede congelado cuando actúan los enemigos:
- El agente DM recibe una tool opcional `move_combatant({ combatantId, coord: "D4" })` activa solo cuando `combat.active === true`.
- Instrucción en `apps/web/agent/instructions.md`: cuando un enemigo se desplaza en su turno narrativo, el DM actualiza su posición con `move_combatant` (respetando la escala de 1,5 m/casilla). Si el jugador quiere corregirla a mano, puede arrastrarla en cualquier momento.

---

## 7. Casos borde verificados (`DESIGN.md` §11)

| Caso borde | Cómo lo resuelve el diseño |
| --- | --- |
| **Nombre de 28+ caracteres** (*Bartholomew Vancour-Smythe III*) | La ficha muestra sigla estable de 2 letras (`BV`); el inspector y la barra inferior truncan con `truncate` y muestran el nombre completo en el encabezado del inspector. |
| **3 enemigos con el mismo nombre** (*Goblin arquero #1/#2/#3*) | Algoritmo de abreviaturas asigna `G1`, `G2`, `G3` de forma determinista por orden de aparición; nunca 3 fichas `G`. |
| **Combate con 12 combatientes** | Auto-layout pasa automáticamente a `12×8`; la barra inferior hace scroll horizontal limpio sin aplastar el botón `Pasar turno`. |
| **Party de 1 miembro** | Funciona sin cambios; no muestra elementos de sala remota ni avisos de permisos. |
| **Combates antiguos sin `position`** | Al abrir el tablero, si `combat.board` es `undefined`, el cliente/servidor inicializa el layout determinista en la primera interacción sin romper partidas guardadas. |
| **Móvil `390×844`** | `100dvh`, safe-area inferior, tap-para-mover sin depender del arrastre fino, toolbar compacta sin overflow horizontal, controles ≥ 44px. |
| **Colisión de arrastre / drop fuera de grilla** | Soltar sobre ficha viva o fuera de la grilla revierte suavemente a la casilla original y muestra feedback inline de 1 línea (`Casilla ocupada por Lobo`). |

---

## 8. Plan de implementación sugerido (cuando se apruebe el diseño)

1. **`packages/rules`**: agregar esquemas en `types.ts`, nuevo `board.ts` (layout, Chebyshev, `moveCombatantOnBoard`, `updateCombatBoard`, `summarizeBoardForPrompt`), soporte en `events.ts` (`BOARD_TOKEN_MOVED`, `BOARD_UPDATED`) y `startCombat()` + tests unitarios.
2. **`apps/web/app/api/game/board/route.ts`**: endpoint con permisos (`canControlActor`), retry optimista ante `StaleSeqError` de fichas disjuntas y tests de API.
3. **`apps/web/agent/`**: inyectar `summarizeBoardForPrompt` en `agent.ts` + tool opcional `move_combatant` + actualización breve en `instructions.md`.
4. **`apps/web/hooks/use-room-sync.ts`**: broadcast efímero `board_drag` + sincronización en `board_move`.
5. **`apps/web/components/game/tactical-board.tsx` + `combat-ribbon.tsx`**: overlay fullscreen (`<dialog>` / Base UI Dialog), grilla + SVG de medición + Pointer Events + tap-to-move + teclado + botón `Tablero` en `CombatRibbon` + tests de UI y verificación en claro/oscuro/390px.

---

## 9. Decisiones abiertas antes de pasar a código

1. **D1 · Marcas de tiza visuales en Fase 1:** El mockup original tenía celdas de muro y agua en *Muelle de Aguas Quietas*. **Recomendación:** incluir las 3 marcas de tiza *puramente visuales* (solo Anfitrión/Solo, sin reglas) porque dan contexto inmediato de escena por costo mínimo (~40 líneas). *Alternativa:* grilla 100% blanca sin tiza.
2. **D2 · Tool `move_combatant` para el DM:** **Recomendación:** incluirla en Fase 1 para que el DM mueva enemigos en su turno en vez de obligar al jugador a arrastrarlos siempre. *Alternativa:* tablero 100% manual humano en Fase 1.
3. **D3 · Apertura fuera de combate:** **Recomendación:** en Fase 1 el botón `Tablero` aparece solo durante combate activo (donde existe `combat.combatants[]`). Si después se pide para exploración, se extiende `GameState.board` en Fase 1.5.
