# AGENTS.md — Guía de Arquitectura y Convenciones

Este documento define las invariantes técnicas y convenciones de trabajo para este monorepo (UI `apps/web/components` → Agente/API `apps/web/agent` + `app/api` → Reglas puras `packages/rules` / `packages/srd`).  
*(Nota: [apps/web/AGENTS.md](apps/web/AGENTS.md) contiene reglas internas autogeneradas por Next.js 16 y debe preservarse sin conflictos.)*

---

## 1. Invariantes de arquitectura

1. **Separación estricta entre narrativa y reglas (`packages/rules` ↔ LLM):**
   - El agente DM (`apps/web/agent/`) **nunca muta el estado ni inventa resultados de dados**.
   - Toda mutación de campaña (checks, salvaciones, pistas, combate, inventario, conjuros, descansos, miembros del grupo, rollback) ocurre dentro de funciones puras deterministas en `packages/rules` y genera un `GameEvent` en `event_log`.
   - Toda escritura persistida pasa por `appendEvent` en `apps/web/lib/game/store.ts` con verificación optimista contra `logHeadSeq` (`StaleSeqError`). Nunca derives `expectedSeq` únicamente del estado revertido tras un rollback; usá siempre `logHeadSeq`.

2. **Frontera Digital vs Híbrido (`rollAuthority`):**
   - Si toda la mesa tiene `rollAuthority === "player-declared"` (`!hasEngineRolled`), `selectActiveDmTools` (`apps/web/agent/agent.ts`) excluye `resolve_check`, `resolve_save` e `investigate` del toolset enviado al modelo. En ejecución, `resolveCheck`, `resolveSave` y `resolveInvestigate` (`packages/rules/src/resolvers.ts`) validan por personaje y devuelven `WRONG_MODE` si un actor `player-declared` carece de `declared`.
   - Todo pedido de tirada o búsqueda de pistas para actores `player-declared` debe ir por `declare_check` (con `purpose: "investigate"` para investigar escenas) y validarse vía `POST /api/game/declare-check`.

3. **Precedencia de reglas SRD 5.2.1:**
   - Según [ATTRIBUTION.md](ATTRIBUTION.md), **SRD 5.2.1 prevalece siempre** sobre material legado 5.1 (incluido *Exhaustion* acumulado `-2` por nivel a pruebas de d20 y reglas vigentes en `packages/srd/src/overrides-521.ts`).

4. **Consistencia UI ↔ Estado:**
   - Cada transición de escena, combate, creación/eliminación de campaña y rollback debe reflejarse inmediatamente en el cliente sin estados huérfanos. Si un usuario queda con `0` campañas tras borrar partidas, `GET /api/game/campaigns` no crea una campaña fantasma en automático; el cliente crea bajo demanda vía `ensureCampaignId()`.

5. **Límite Zod v3 ↔ Zod v4 y contenido con copyright:**
   - `@dungeons/rules` usa **Zod v3** y `@dungeons/web` usa **Zod v4**: nunca anides un esquema de `@dungeons/rules` dentro de un `z.object(...)` de `apps/web` (validalos por separado con `AdventurePackSchema.safeParse(...)`).
   - Los PDFs fuente (`*.pdf`) y los packs compilados localmente (`data/packs/`) están excluidos en `.gitignore` y **nunca** deben subirse al repositorio.

---

## 2. Convenciones de UI/UX y Frontend

- **Contrato visual:** [DESIGN.md](DESIGN.md) es la fuente de verdad de tipografía, escala, color, geometría, motion y copy. Leerlo antes de tocar cualquier componente; este apartado solo resume lo estructural.
- **Geometría arquitectónica recta:** `--radius: 0rem` en `apps/web/app/globals.css` y `rounded-none` en componentes, botones, tarjetas, modales, inputs y toasts, con bordes finos de `1px`. Única excepción permitida: micro-indicadores de estado circulares mínimos (`size-1.5` en pulso en vivo/grabación o el toggle de burbuja de avatares).
- **Shell unificado:** Un único `<header>` (`44px`) en `apps/web/components/chat.tsx` sin cabeceras ni footers duplicados; `CampaignSidebar` como drawer hamburguesa modal (`@base-ui/react/dialog`) en todos los tamaños de pantalla, `WelcomeScreen` multipaso sin chatbox cuando `messages.length === 0`, y `GameSidebar` como HUD derecho colapsable (`Ficha | Diario`, más `Log` opcional en modo desarrollador) acoplado en `lg+` y overlay drawer bajo `1024px`.
- **Reglas estrictas de React / ESLint:**
  - `eslint --max-warnings 0` está exigido en `@dungeons/web`: **cero** imports, props o variables sin usar.
  - Nunca llames a `setState` de forma síncrona dentro de `useEffect` (`react-hooks/set-state-in-effect`). Para `localStorage` o snapshots externos usá `useSyncExternalStore` con `getServerSnapshot` estable/cacheado, o callbacks asíncronos.
- **Formato narrativo del DM:** Diálogos literarios en markdown blockquote (`>`) con comillas latinas `« »` y nombre opcional del hablante conocido (ver `apps/web/agent/instructions.md` y `apps/web/components/parts/narrative-text.tsx`).

---

## 3. Mapa de carpetas clave

| Ruta | Responsabilidad |
| --- | --- |
| `packages/rules/src/` | Tipos (`types.ts`), `AdventurePack` (`adventure-pack.ts`), eventos/rollback (`events.ts`), resolvers (`resolvers.ts`), combate (`combat.ts`), conjuros (`spells.ts`), descansos (`rest-and-death.ts`), grupo (`party.ts`), lorebook (`lorebook.ts`), narrativa (`narrative-engine.ts`) y campaña integrada (`adventures/aguas-quietas.ts`). |
| `packages/srd/src/` | Carga/validación SRD (`catalog.ts`, `schemas.ts`), `overrides-521.ts`, `translations-es.ts` y bestiario base (`aguas-quietas-bestiary.ts`). |
| `apps/web/agent/` | Prompt en capas + filtrado de tools (`agent.ts`), reglas del DM (`instructions.md`), `tools/*`, subagente de memoria (`subagents/memory/`). |
| `apps/web/app/api/` | Endpoints `chat`, `game/campaigns` (`GET`/`POST`/`DELETE`), `game/campaigns/intro`, `game/packs` (`GET`/`POST`/`DELETE`), `game/declare-check`, `game/mode`, `game/party`, `game/rollback`, `game/sessions`, `auth/status`, `stt`, `tts`, `usage`. |
| `apps/web/lib/` | Store Postgres/InMemory (`game/store.ts`), packs (`game/adventure-packs.ts`), presets e intros (`game/presets.ts`, `game/intro.ts`), Drizzle (`db/schema.ts`), auth/whitelist (`auth/`), guardrails/provider (`ai/`, `guardrails/`). |
| `packages/pdf2pack/src/` | Extractor híbrido PDF → páginas estructuradas (`extract.mjs`), reconstrucción posicional de tablas y statblocks (`layout.mjs`), CLI (`cli.mjs`). |
| `scripts/` | Compilador CLI `compile-adventure-pdf.mjs` (`PDF → AdventurePack JSON`), síntesis por capítulo (`chapter-synthesis.mjs`), comparador de packs (`compare-packs.mjs`) y listado de modelos (`list-openrouter-models.mjs`). |
| `apps/web/components/` | `chat.tsx`, `chat-message.tsx`, `prompt-form.tsx`, `settings-panel.tsx`, `auth-dialog.tsx`, `game/*` (`welcome-screen`, `welcome-dialogs`, `campaign-sidebar`, `game-sidebar`, `dice-roll-card`, `hybrid-check-card`, `suggested-actions`, `epilogue-card`, `combat-tracker`, `party-builder`) y primitivos `ui/*`. |

**Pipeline de packs:** `PDF → pdf2pack → síntesis por capítulo (M2) → validador`. Antes de tocar
`scripts/compile-adventure-pdf.mjs`, `scripts/chapter-synthesis.mjs` o `packages/pdf2pack/`, leer
[docs/pdf2pack-hybrid.md](docs/pdf2pack-hybrid.md): ahí están las decisiones, las mediciones y las
seis trampas que ya costaron un bug cada una.

**LLM local (Pass 2 de Dice v2):** [docs/local-llm.md](docs/local-llm.md) — usar llama.cpp local
(Qwen3.5-text-9B RP en `:8080`) solo como Pass 2 (Narrador) de Dice v2, con Pass 1 en OpenRouter:
rama en `resolveDiceEngineModels` (`apps/web/lib/ai/provider.ts`), contrato verificado del
endpoint y riesgos medidos (`suggest_actions`, `firstChunkMs` 20 s vs prefill en frío). Leerlo
antes de tocar el proveedor o `apps/web/agent/dice-engine.ts`.

---

## 4. Flujo de verificación obligatorio

Antes de dar por terminado cualquier cambio (en Windows PowerShell usá `pnpm.cmd` y evitá `&&`):

1. Si editaste `packages/rules` o `packages/srd`, compilalos antes de probar `web`:
   ```powershell
   pnpm.cmd --filter @dungeons/rules build
   pnpm.cmd --filter @dungeons/srd build
   ```
2. Verificación completa:
   ```powershell
   pnpm.cmd typecheck
   pnpm.cmd --filter @dungeons/web exec eslint --max-warnings 0 .
   pnpm.cmd test
   pnpm.cmd --filter @dungeons/web build
   ```
   *(En Windows, si `next build` falla con `os error 5` por enlaces junction de Turbopack en sandbox, ejecutalo fuera del sandbox.)*
3. Si `apps/web/.env.local` define `DATABASE_URL`, corré **además** la suite de contrato del store
   antes de cerrar la tanda. El archivo la lee de `.env.local`: **no la exportes** al entorno, porque
   entonces el resto de la suite deja de usar `InMemoryGameStore` y falla en masa. Sólo ese archivo.
   Sin `.env.local` el bloque de contrato se saltea en silencio (`describe.skipIf`) y ya ocultó dos
   fallos reales de `SupabaseGameStore` (AUD-05, BUG-07).
   ```powershell
   pnpm.cmd --filter @dungeons/web exec vitest run tests/supabase-store-contract.test.ts
   ```
4. Mantené `apps/web/.env.local` y archivos temporales locales fuera de commits.
