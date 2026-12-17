# LLM local como Pass 2 (Narrador) de Dice v2

Alcance decidido (2026-12-14): el modelo local se usa **solo como Pass 2** (Narrador) del motor
**Dice v2**. Pass 1 (Árbitro Mecánico) sigue en OpenRouter (`deepseek/deepseek-v4.1-flash-1017`).
v1 (Whale/Free), el selector de modelos y TTS no cambian: `LLM_PROVIDER` sigue siendo `"openrouter"`.

Mediciones del 2026-12-14 en la máquina de desarrollo (AMD RX 6600 XT 8 GB, i5-14400F, 16 GB RAM),
una corrida cada una: tratar como orientativas (±5-10%), no como benchmark con controles.

## 1. Qué ya está instalado y verificado

| Pieza | Valor |
| --- | --- |
| Binario | `C:\Users\Ezequiel\Documents\Eze\dev\local IA\llama-cpp\llama-server.exe` (build b12458, Vulkan) |
| Modelo | `...\local IA\models\Qwen3.5-text-9B-NSFW-RP-RolePlay.Q4_K_M.gguf` (5.23 GiB, 8.95B params, arch `qwen35`, Q4_K_M) |
| Lanzador | `...\local IA\run-qwen3.5-9b-rp.bat` |
| API | OpenAI-compatible en `http://127.0.0.1:8080/v1` (`/v1/models` → id `qwen3.5-9b-rp`; `/health`; UI web en la raíz) |

Flags del bat: `--alias qwen3.5-9b-rp -ngl 99 -c 32768 -fa on -ctk q8_0 -ctv q8_0 -t 10
--parallel 1 --jinja --reasoning-budget 0 --host 127.0.0.1 --port 8080`.
`start-server.bat` (ya existente) corre el 4B con MTP en el mismo puerto: **son excluyentes**.

Medido con KV q8_0 y `-fa on` (obligatorios: `-fa off` no crea contexto en esta GPU):

| Prueba | Resultado |
| --- | --- |
| pp512 / pp4096 / pp8192 | 618 / 406 / 295 t/s |
| Prompt de 10.906 tokens (system = `apps/web/agent/instructions.md`, 20.2 KB + 20 KB de contexto) | prefill 43,9 s en frío (248 t/s) |
| Mismo prompt repetido (prefijo idéntico, `--parallel 1`) | `cache_n` 10.902/10.906 → 68 ms de prefill, 1,2 s totales (32 tokens) |
| Decode (tg) | 38,7–42,3 t/s (techo ≈45 t/s = 256 GB/s ÷ 5,6 GB; sin MTP en este GGUF) |
| Carga del modelo | 6,8 s |
| VRAM con ctx 32K | ~6,5 GB de 8 GB usados en total (desktop incluido); Q5_K_M no entra a 32K |
| `-ub` 512/1024/2048 | 406/404/403 t/s → no tunear |
| Slots | `--parallel 1` → `n_slots=1`, `n_ctx_slot=32768`. Sin el flag: `n_slots=4` con `kv_unified=true` (pool de 32K compartido y sin afinidad de caché) |

## 2. Cómo encaja en Dice v2

```
POST /api/chat (model "dice:v2")
  └─ Pass 1  (OpenRouter deepseek-v4.1-flash-1017)   generateText + tools de mecánica, hasta 6 steps, 1024 tok salida
       └─ Pass 1.5  buildPass15Validation → <turn_resolution>
            └─ Pass 2  (LOCAL qwen3.5-9b-rp)          streamText: narración + tool opcional suggest_actions
```

- `apps/web/agent/dice-engine.ts`: `buildDicePass1SystemPrompt` (L71), `buildDicePass2SystemPrompt`
  (L123, plantilla ~3,6 KB), `selectDicePass2Tools` (L234, devuelve **solo** `suggest_actions`, o
  `undefined` si hay interacción bloqueante).
- `apps/web/app/api/chat/route.ts`: Pass 1 en `generateText` (~L1203), `buildPass15Validation`
  (~L1229), system de Pass 2 (~L1271), `streamText` de Pass 2 (~L1308-L1345) con
  `stopWhen: [isStepCount(2), (text + suggest_actions)]`, `maxOutputTokens:
  chatSpendCap.config.maxOutputTokens` (default 2048), `timeout: { firstChunkMs: 20_000 }` (L1329),
  `maxDuration = 60` (L110).
- Por qué Pass 2 es un buen lugar para este modelo y Pass 1 no: Pass 1 exige tool calling
  multi-paso con JSON estricto (ahí un fine-tune RP falla; queda en DeepSeek). Pass 2 solo
  narra en español y, como mucho, llama a `suggest_actions`.
- Si el modelo no llama a `suggest_actions`, `streamText` **termina después del step 1** (en
  `ai@7`: `shouldStartNextStep` devuelve false cuando `clientToolCalls.length === 0`; ver
  `apps/web/node_modules/ai/dist/index.js` ~L1823). Es decir: se pierden los chips de acciones
  sugeridas, no hay narración duplicada ni un step extra.

## 3. Contrato verificado del endpoint

- **Chat + streaming:** `/v1/chat/completions` con `stream: true` y
  `stream_options: { include_usage: true }` → chunks SSE y un chunk final con `usage` y `timings`
  (`cache_n`, `prompt_n`, `prompt_ms`, `predicted_per_second`).
- **Tool calling:** el template Qwen3.5 usa XML (`<function=...>`); con `--jinja` el server lo
  parsea y devuelve `tool_calls` con `arguments` JSON válido. Verificado con
  `tool_choice: {"type":"function","function":{"name":"declare_check"}}` → `finish_reason:
  "tool_calls"`, argumentos correctos. **Con `tool_choice: "auto"` y con `"required"` el fine-tune
  narró la escena e ignoró la tool (0 `tool_calls`).** Solo el named choice fuerza; `"required"`
  no funciona en este build/template.
- **Thinking:** apagado por defecto (el template Qwen3.5 solo abre `<think>` si
  `enable_thinking=true`) y además `--reasoning-budget 0`. No hace falta mandar
  `chat_template_kwargs`. `/props.chat_template_caps`: `supports_tools: true`,
  `supports_parallel_tool_calls: true`, `supports_reasoning_effort: false`.
- **Prefijo:** con `--parallel 1` el slot conserva el KV y reutiliza el prefijo común
  (`cache_n`); mantener el system de Pass 2 estable (ya lo es) y el estado dinámico inyectado
  en el último mensaje (ya se hace).

## 4. Spec de implementación (solo Pass 2)

No requiere tocar el selector de modelos ni `LLM_PROVIDER`: la selección `dice:v2` y
`resolveLanguageModel` (v1) quedan iguales.

1. **Dependencia:** `pnpm --filter @dungeons/web add @ai-sdk/openai-compatible` (verificar que la
   versión instalada declare peer `ai` compatible con `ai@^7.1.0`).
2. **`apps/web/lib/models.ts`:** `LLMProviderId = "openrouter" | "local"` (solo tipos; las
   entradas de `MODELS` no cambian; `Dice v2 · Beta` sigue con `modelId:
   DICE_PASS2_MODEL_ID` para que pase `tests/dice-engine.test.ts` L55).
3. **`apps/web/lib/ai/provider.ts`:**
   - `buildLocalChatModel({ baseURL, modelId })`:
     `createOpenAICompatible({ name: "local", baseURL, apiKey: "local" }).chatModel(modelId)`.
   - En `resolveDiceEngineModels(params, env)`: leer
     `const pass2Provider = parsePass2ProviderEnv(env.DICE_PASS2_PROVIDER)` (acepta
     `"openrouter"` —default si vacío— y `"local"`; otro valor → `ProviderConfigError
     ("INVALID_PROVIDER")` igual que `parseProviderEnv`).
     - `pass1`: sin cambios (`buildOpenRouterChatModel`, `DICE_PASS1_MODEL_ID`, `reasoningEffort:
       "none"`, `sessionId` `dice-p1`).
     - `pass2` si `"openrouter"`: exactamente el comportamiento actual (model
       `DICE_PASS2_MODEL_ID`, `reasoningEffort` pedido, `sessionId` `dice-p2`).
     - `pass2` si `"local"`: modelo local con
       `env.DICE_PASS2_MODEL?.trim() || "qwen3.5-9b-rp"` y base
       `env.DICE_PASS2_BASE_URL?.trim() || env.LOCAL_LLM_BASE_URL?.trim() || "http://127.0.0.1:8080/v1"`;
       `provider: "local"`, `reasoningEffort: "none"`, **sin** `sessionId` ni `providerOptions`
       (no mandar `reasoning`/`extraBody.session_id` de OpenRouter). `selectionId` queda
       `DICE_ENGINE_MODEL_ID`.
   - La verificación de `OPENROUTER_API_KEY` sigue igual: Pass 1 la necesita siempre.
   - `resolveLanguageModel` y el resto de v1: sin cambios.
4. **`.env.local` / `.env.example`:** `DICE_PASS2_PROVIDER="local"` para activarlo. Sin la
   variable (o con `"openrouter"`) todo queda como hoy — indispensable para no romper Dice v2 en
   producción/invitados.
5. **Timeout de primer chunk (obligatorio):** en `route.ts` L1329 usar
   `timeout: { firstChunkMs: diceModels.pass2.provider === "local" ? 90_000 : 20_000 }`.
   Fundamento: el prompt de Pass 2 ronda 5-8K tokens (system ~4,3 KB ≈ 1,2K tok + bloque
   dinámico + últimos mensajes ≤ 12K caracteres) y el prefill frío medido a 250-300 t/s da
   ~20-30 s; con prefijo cacheado baja a ~1-2 s. No tocar el `timeout` de v1 (L1572).
6. **Observabilidad:** `provider` en `logServerEvent` / `recordProviderHealth` / `recordModelUsage`
   ya es `string`; `"local"` entra sin cambios de tipos. El spend-cap sigue estimando costo por
   tokens (tarifa plana): Pass 2 local va a contar como si costara; si molesta, excluirlo cuando
   `provider === "local"` (opcional, no bloqueante).
7. **Tests:** con `env = { OPENROUTER_API_KEY: "test-key" }` (sin `DICE_PASS2_PROVIDER`) el test
   existente `pins Pass 1 & Pass 2 to deepseek...` debe seguir pasando. Agregar:
   - `DICE_PASS2_PROVIDER: "local"` → `pass1.provider === "openrouter"`, `pass2.provider ===
     "local"`, `pass2.modelId === "qwen3.5-9b-rp"`, `pass2.reasoningEffort === "none"`,
     `pass2.sessionId === undefined`, `pass2.providerOptions === undefined`.
   - `DICE_PASS2_PROVIDER: "groq"` → `ProviderConfigError` `INVALID_PROVIDER`.
   - `DICE_PASS2_PROVIDER: "local"` sin `OPENROUTER_API_KEY` → sigue tirando `MISSING_API_KEY`
     (Pass 1 es OpenRouter).
   - `DICE_PASS2_MODEL` y `DICE_PASS2_BASE_URL` sobreescriben defaults.
8. **Smoke (recomendado):** script `apps/web/scripts/smoke-dice-pass2-local.mjs` que levante
   `createOpenAICompatible` contra `http://127.0.0.1:8080/v1`, mande el system de
   `buildDicePass2SystemPrompt`-equivalente con `suggest_actions` como tool y reporte: llamó o
   no la tool, `finish_reason`, si el texto sale en español sin voseo y sin `<think>`/`<function=`
   filtrados. Criterio: `calledTool: true` o al menos texto limpio y sin leak.

## 5. Riesgos y límites (con evidencia)

1. **`suggest_actions` puede no llamarse.** Evidencia: con una tool y un system prompt
   explícito, `tool_choice: "auto"` → el modelo narró e ignoró la tool (0 `tool_calls`). Es un
   fine-tune RP en inglés; `instructions` de Pass 2 pide `suggest_actions`, pero hay que medirlo.
   Consecuencia si falla: el turno sale igual y termina en el step 1; solo desaparecen los chips
   de acciones sugeridas. Mitigación posible: en `prepareStep` de Pass 2 devolver
   `toolChoice: { type: "tool", toolName: "suggest_actions" }` para el step 2 (soportado por
   `PrepareStepResult` de `ai@7`; el server honra el named choice — verificado).
2. **Adherencia de estilo.** Pass 2 exige español neutro en segunda persona, presente, **sin
   voseo ni vosotros**, citas con « » y blockquote con hablante, 1-3 párrafos cortos, sin
   diálogo/acciones de los PJs, distancias en metros. El finetune es RP en inglés: validar 10
   turnos reales contra DeepSeek (idioma, voseo, formato, invención de mecánicas) antes de
   dejarlo fijo. El modelo respondió bien en español en las pruebas, pero no con el prompt de
   Pass 2 completo.
3. **TTFT en frío vs `firstChunkMs: 20_000`** (ver paso 5). El primer turno tras arrancar el
   server o cambiar de campaña (prefijo distinto) es el caso lento; los siguientes reutilizan
   caché.
4. **`maxDuration = 60`:** Pass 1 + Pass 2 frío pueden superar 60 s. Solo importa si el route
   corre en serverless; con el server en `127.0.0.1` esto es dev/LAN de todos modos (si el route
   está deployado, no puede alcanzar tu `127.0.0.1`: dejá `DICE_PASS2_PROVIDER` sin setear).
5. **Concurrencia:** 1 slot (`--parallel 1`): dos turnos simultáneos (p. ej. sala remota con
   varios jugadores) se encolan en el server. No subir `--parallel` sin bajar `-c` (el pool KV
   es de 32K tokens compartidos).
6. **Salida:** `MAX_OUTPUT_TOKENS` default 2048 → a 40 t/s son ~50 s peor caso; una narración
   típica (250-400 tokens) son 6-10 s.
7. **Sin MTP:** no hay `--spec-type draft-mtp` para este GGUF; ~40 t/s ya es ~90% del techo de
   ancho de banda. No perder tiempo con flags de speculative decoding.
8. **VRAM:** no correr el 4B y el 9B a la vez; Q5_K_M no entra con 32K.
9. **Red:** el bat escucha en `127.0.0.1`; si Next deja de correr en esta máquina, cambiar a
   `--host 0.0.0.0` (queda expuesto en la LAN).
10. **Contenido:** es un finetune RP/NSFW; el tono puede derivar. Aceptable para mesa entre
    amigos (narrativa oscura), pero revisar salidas.

## 6. Verificación

```bash
# 1. Arrancar el modelo
cmd.exe /c "C:\Users\Ezequiel\Documents\Eze\dev\local IA\run-qwen3.5-9b-rp.bat"
# 2. Sanidad
curl -s http://127.0.0.1:8080/health
curl -s http://127.0.0.1:8080/v1/models          # id: qwen3.5-9b-rp
# 3. Provider local
pnpm --filter @dungeons/web test tests/dice-engine.test.ts
pnpm --filter @dungeons/web typecheck
# 4. Con DICE_PASS2_PROVIDER=local en .env.local
pnpm --filter @dungeons/web smoke:dice-pass2-local   # si se agrega el script del paso 8
pnpm dev
```
Aceptación: partida Dice v2 en modo híbrido → Pass 1 sigue logueando `provider:"openrouter"`,
Pass 2 loguea `provider:"local"`; la narración sale en español neutro sin voseo con el formato
de « »; el primer turno del DM responde dentro del timeout y el segundo turno del mismo proceso
baja a ~1-3 s de TTFT; sin `<think>` ni `<function=` filtrándose en la burbuja.

## 7. Estado

- No se modificó código de la app. Creados: este doc y
  `...\local IA\run-qwen3.5-9b-rp.bat`. Servidor apagado al cerrar la sesión.
- Pendiente: pasos 1-8 de la sección 4 y la validación de la sección 6.
