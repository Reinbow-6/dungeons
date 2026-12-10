# FEATURES.md — Estado, Prioridades y Criterio de Producto

Documento vivo de decisiones funcionales y prioridades para **Dungeons**. Reemplaza el plan puntual de `CONTEXT-OPTIMIZATION.md` (cuyas fases clave ya fueron incorporadas al código).

---

## 1. Implementado en producción

- **Motor determinista 5e (SRD 5.2.1):** Resolvers puros con Zod en `@dungeons/rules`, `event_log` inmutable con concurrencia optimista (`logHeadSeq`), rollback completo a cualquier secuencia y precedencia SRD 5.2.1 (`-2` por nivel de *Exhaustion*).
- **Perfiles `5e-full` y `5e-lite`:** Combate por iniciativa, conjuros con espacios/concentración/escalado, salvaciones de muerte en `0 PG`, Dados de Golpe en descansos cortos/largos y curación por poción o Medicina.
- **Modo Digital e Híbrido:** Tiradas resueltas en servidor o d20 físico validado por el motor (`declare_check` para pruebas, `investigate`, salvaciones, ataques, daño y dado extra `1d4` de *Guía*/*Bendición*), con botón digital opcional *Tirar por mí*.
- **Multijugador local (`1–5` PJs):** Gestión dinámica de grupo con 6 presets jugables (incluido *Orfeo de Valen*, Bardo Nv. 1), alias de jugador, cambio rápido de foco (`Alt+1..5` o desde header/HUD) y **DM en pausa** para acumular diálogos/acciones antes de enviar el bloque grupal.
- **Combate fluido, cambio de bando y edición de narración:** Avance automático de turno tras atacar (`combat_attack` / modo híbrido), botón rápido *Pasar turno*, cambio de disposición en combate (`combat_disposition` → `ally`/`neutral`/`enemy`) y edición inline de mensajes de la IA (`PATCH /api/game/messages`).
- **Narrativa, voz y UI arquitectónica:** Campaña integrada *Aguas Quietas* (pistas, lorebook, arco/tensión, epílogo), header único de `44px`, geometría recta (`--radius: 0px`), Drawer hamburguesa de campañas, bienvenida multipaso `[1]-[2]-[3]-[4]` sin chatbox, HUD unificado `Ficha | Diario` con acordeones, `Log` técnico oculto en modo desarrollador, Party HUD estilo RPG, STT (Groq Whisper), TTS por OpenRouter (`HeyGen`, `Fish` S2.1 Pro y `Drama 3` con generador de **TTS script** narrativo con `[etiquetas]`) y optimización activa de contexto (`intro.ts` 0 tokens, poda de tool outputs previos, `selectActiveDmTools`, prompt en capas y registro de `cachedTokens`).
- **Motor multi-campaña (`AdventurePack` v1 + Importador JSON + Compilador PDF):** Esquema estándar `AdventurePackSchema` con validación de grafo (`validateAdventurePackGraph`), tabla `adventure_packs` + API `/api/game/packs`, selector de módulo e importador `.json` en `CampaignSidebar` y compilador CLI (`pnpm compile:pdf` → `scripts/compile-adventure-pdf.mjs`) con **extractor híbrido** (`packages/pdf2pack`: LiteParse + reconstrucción posicional de tablas y bloques de estadísticas), **síntesis por capítulo (M2)** con bestiario leído del PDF, verificación de textos de lectura (`readAloudEs`), telemetría de costo por corrida, checkpoints `--resume` y salida local en `data/packs/` (excluida de Git). Ver [docs/pdf2pack-hybrid.md](docs/pdf2pack-hybrid.md).

> [!NOTE]
> **Pruebas activas de voz (OpenRouter):** `fish-audio/s3-pro:free` (`Fish`) y `fish-audio/drama-3` (`Drama`) están habilitados para pruebas con guion actuado en [tts-models.ts](apps/web/lib/tts-models.ts); cuando expire el tier gratuito de Fish, dejar `heygen/heygen-voice-1-turbo:free` como respaldo sin costo.

---

## 2. Roadmap priorizado (Qué entra y cuándo)

| Prioridad | Feature | Alcance / Criterio | Cuándo |
| --- | --- | --- | --- |
| **P1** | **Fixes de playtest — Bloque 1** | Reglas estrictas anti-diálogos de PJs/muertos en `instructions.md`, rollback automático previo a `Rehacer` (sin doble gasto), espera completa de cola multijugador (`1 de N`) antes de narrar, pociones atómicas en `heal` (con `itemId` visible en contexto) y etiqueta clara `ESTABLE · INCONSCIENTE` en el HUD. | **Completado** |
| **P1** | **Combate fluido, Híbrido completo y Edición — Bloque 2** | Avance automático de turno tras atacar + botón *Pasar turno*; bando aliado/neutral en combate (`combat_disposition`); tiradas físicas manuales para salvaciones, ataques, daño y `1d4` de *Guía*/*Bendición*; edición manual de mensajes de la IA; subida de grupo a 5 PJs + nuevo preset jugable (*Orfeo de Valen*). | **Completado** |
| **P2** | **Arquitectura 2 pasadas + Cache stickiness** *(ref. TaleWeaver)* | Evaluar separar **Pass 1 (Mecánicas/JSON con modelo rápido)** → **Pass 1.5 (Validación determinista)** → **Pass 2 (Narración sin spoilers de cerraduras/trampas ocultas)**, junto a claves de afinidad por sesión en OpenRouter (`session_id`) para estabilizar el prompt caching. | **Corto / Mediano plazo** |
| **P2** | **Branching / Rewind limpio de campaña** *(ref. SillyTavern)* | Permitir **«Bifurcar campaña desde turno #N»** clonando estado/eventos hasta `seq N` en una rama nueva, aprovechando el `event_log` ya existente. | **Corto plazo** |
| **P3** | **Fase 3 UI: Ficha RPG expandida + Memoria viva y NPCs** *(ref. TaleWeaver)* | Botón en `Ficha` para expandir hoja completa estilo modal RPG; memoria editable desde `Diario`, guardado automático de NPCs/lugares/hitos, afinidad con NPCs e inyección de recuerdos cortos por NPC **solo cuando está en la escena actual** + casting multi-voz para `fish-audio/drama-3` (`<|speaker:N|>`). | **Completado** |
| **P3** | **Progresión (XP / Nivel), Creador de PJ y Economía** | Subida de nivel (`XP` por combate/hitos y umbral SRD 5.2.1), dotes/rasgos de clase y especie, creador de personaje desde cero con 6 clases jugables (+ aviso próximas 6), moneda entera en `po`, equipamiento con recálculo de CA y mercado SRD. | **Completado** |
| **P3** | **Economía de Acciones en combate** | Tracking por turno en `@dungeons/rules` (`actionUsed`, `bonusActionUsed`, `reactionUsed`, `movementRemaining`) reseteado en `advanceCombatTurn`, validación en `combat_attack` / `cast_spell` / `heal` e indicadores visuales en `CombatTracker`. | **Completado** |
| **P3** | **Epílogo enriquecido + Exportar crónica** | `EpilogueCard` con métricas, ruta recorrida, decisiones clave, estado final del grupo, pistas reunidas y exportación limpia a Markdown (`.md` + copiar al portapapeles) desde el epílogo y desde `Diario → Crónica y memoria`. | **Completado** |
| **P4** | **Simulación de Dados 3D** | Capa visual cosmética opcional sobre los `rolls[]` ya resueltos por `@dungeons/rules`, con toggle en Ajustes y respeto a `reducedMotion`. | **Opcional / Pulido** |
| **P4** | **Visualización espacial ligera (`react-konva` + JSON `(x, y)`)** | Empezar como mapa de escenas/zonas conectadas; escalar a tablero por coordenadas `(x, y)` sobre *Dungeon Scrawl* únicamente cuando el motor v2 esté estable. | **Largo plazo / Evaluar** |
| **P4** | **Multijugador remoto con código de sala** | Salas con código `XXXX-XXXX` y enlace directo (`?join=`), reclamo único de PJ por jugador, permisos Host vs Jugador en servidor, lock de turno (`DM_BUSY`), cola grupal sincronizada (**DM en pausa** compartida), modo Híbrido remoto con persistencia de `declare_check` y sincronización híbrida Supabase Realtime (Broadcast + Presence) con fallback automático por polling sobre Postgres. | **Completado** |

---

## 3. Descartado explícitamente (Qué sale)

- **Pizarra libre (`@excalidraw/excalidraw`):** Bundle pesado, estética incompatible con la geometría recta del sitio e incapacidad de la IA para interpretar trazos libres sin costos altos de visión por turno.
- **VTT táctico completo desde cero:** Reglas milimétricas de línea de visión, casillas y áreas de efecto compiten con VTTs dedicados y deterioran el ritmo narrativo en móvil.
- **Inferencia en vivo con Google Colab (200 CU) + MCP:** Las sesiones efímeras, timeouts e inestabilidad de red de Colab degradan el *tool calling* en tiempo real frente a OpenRouter/DeepSeek. *(Uso válido únicamente offline/batch para generación de packs, assets estáticos o evals.)*
- **Micro-recortes de Fase 5 de `CONTEXT-OPTIMIZATION.md`:** Quitar la tool `suggest_actions` para parsear texto libre u ocultar `knownSpells` al DM introduce fragilidad sin ahorro económico relevante bajo el esquema actual de caché.
