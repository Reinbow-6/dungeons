# Compilador PDF → AdventurePack

Estado: **funcional** (2026-12-10). Reemplaza al extractor plano original.
Doc de referencia para cualquier agente que toque el pipeline de packs.

- Extractor: [`packages/pdf2pack/`](../packages/pdf2pack/README.md)
- Síntesis por capítulo: [`scripts/chapter-synthesis.mjs`](../scripts/chapter-synthesis.mjs)
- CLI: [`scripts/compile-adventure-pdf.mjs`](../scripts/compile-adventure-pdf.mjs)
- Comparador de packs: [`scripts/compare-packs.mjs`](../scripts/compare-packs.mjs)

## 1. Flujo

```
PDF
 └─ pdf2pack (LiteParse 2.x + reconstrucción posicional)
     └─ pages.json  { markdown, statblock, abilityTable, readAloud, signals }
         └─ detectChapters()  (encabezados CAPÍTULO/PARTE/ACTO, o bloques de 8 pág.)
             └─ 1 llamada LLM por capítulo  → escenas, pistas, transiciones, lore, NPCs
                 └─ 1 llamada LLM de "sobre" → título, mundo, intro, misión, finales
                     └─ mergeChapters()  (ids, espina entre capítulos, compuertas from>to)
                         └─ repairAdventurePackShape() → Zod + validateAdventurePackGraph()
                             └─ AdventurePack JSON
```

El pack lo consume `GET/POST /api/game/packs` y el DM lo usa vía `buildDmPromptLayers`.

## 2. Qué problema resuelve

El extractor anterior (pdfjs + heurístico de columnas con `midX = 0.48`) producía **texto plano**:
sin jerarquía, con nombres propios mutilados por small-caps (`S TRAHD V ON Z AROVICH`), tablas
aplanadas y statblocks como párrafo. El sintetizador, entonces, resumía lo que podía y el DM narraba
un resumen.

Medición sobre 41 páginas del Acto I de Strahd (mismo rango, mismo modelo):

| | viejo (pdfjs + mono) | híbrido + mono | **híbrido + M2** |
|---|---|---|---|
| encabezados jerárquicos | 0 | 213 (en pages.json) | idem |
| compuertas (`transitionRequirements`) | 0 | 0 | **6–9** |
| criaturas con CA/PG del PDF | 1/5 | 4/5 | **5/5** |
| pistas | 17 | 10 | **22–29** |
| chars por escena | 317 | 255 | 341–347 |
| costo de la corrida | — | $0,03 | $0,018 (haiku) / $0,51 (sonnet) |

## 3. Uso

```bash
# extracción y bestiario, sin gastar tokens
node scripts/compile-adventure-pdf.mjs "<pdf>" --pages "19-28,232-235" --extract-only

# pack completo (default: híbrido + M2 + haiku)
node scripts/compile-adventure-pdf.mjs "<pdf>" --pages "19-28,232-235" --out data/packs/x.json

# pack final con más calidad
... --model anthropic/claude-sonnet-5.5

# ruta vieja (monolito + destilado), para comparar
... --mode monolithic --extractor legacy

# métricas lado a lado
node scripts/compare-packs.mjs a.json b.json --pages <work>/extracted.hybrid.json
```

Caché en `<out>.work/`: `extracted.<extractor>.json` + `.meta.json` (extractor, páginas, OCR) y
`draft_pack.<mode>.json`. Con `--resume` sólo se reusa si los argumentos coinciden.

## 4. Decisiones y por qué

| decisión | motivo |
|---|---|
| **LiteParse 2.23.3** (no 1.x) | 1.5.3 no expone `blocks` ni `markdown` por API y devuelve `textItems.str` sin `fontName` real |
| **Tablas rearmadas por coordenadas** | el detector de LiteParse reparte mal las celdas (`9` y `(-1)` en columnas distintas); una tabla mal estructurada es peor que ninguna |
| **M2: una llamada por capítulo** | con 60k caracteres destilados el modelo no puede asignar cajas de lectura ni construir un grafo con compuertas; por capítulo cada escena ve su material real |
| **Sin destilado en M2** | se va la doble compresión (texto → resumen → pack) |
| **Verificación de `readAloudEs`** | el modelo **reescribe** el boxed text aunque se le pida copiar; se valida por solapamiento de tokens contra la fuente y se descarta si no coincide |
| **`readAloudEs` solo desde el módulo** | decisión de producto: si la escena no tiene caja, el campo se omite. No se deriva del resumen |
| **Cajas por llamada dedicada (PACK-01)** | el modelo clasifica una caja por vez ("¿a qué escena pertenece?") y el texto se copia del extractor; nunca lo escribe el modelo. Si dos cajas caen en la misma escena (descripción + diálogo) se concatenan |
| **haiku default / sonnet final** | 9 compuertas por 1,8¢ vs 50% más estructura por 28× el costo |
| **`reasoning: {enabled:false}` con auto-retry** | la generación actual (gemini-4, claude-sonnet-5.5) **exige** razonamiento y responde 400; el retry lo detecta y se adapta |

## 5. Reglas para no romperlo

1. **`page.text`, no `page.markdown`.** El extractor normaliza la página a `text`; `page.markdown`
   no existe en el objeto que consume el compilador (M2 falló en silencio por esto: capítulos
   vacíos y el modelo respondiendo "Lo siento").
2. **`nameEs` en el bestiario.** `compactBestiary` debe emitir `nameEs`; `repairAdventurePackShape`
   lo busca por ese campo. Si falta, las criaturas salen como "Criatura 1..5" con stats correctos.
3. **No confiar en el markdown de tablas de LiteParse** ni en `--extract-blocks` (en 2.23.3 la API
   sí expone `blocks`, pero `textItemIndices` viene vacío para tablas).
4. **Los modelos no copian literal.** Cualquier campo que deba ser textual del módulo necesita
   verificación contra la fuente.
5. **La páginas a dos columnas mezclan filas.** `splitColumns` (gutter real) antes de parsear
   statblocks; la tabla de características se busca sobre la página entera porque los statblocks
   son full-width.
6. **Caché por argumentos**, siempre: reusar un checkpoint de otro rango produce el pack equivocado.

## 6. Límites conocidos

- **`readAloudEs` depende de que el extractor detecte la caja.** `extractReadAloud` busca disparadores ("Leé/Lean el siguiente texto", "Read the following")
  y corta antes de la mecánica. Módulos en inglés con otro formato (p. ej. compendios de clases) quedan con 0 cajas y el pack sale sin textos de lectura;
  no se inventan.
- **Sin `readAloudEs` derivado**: escenas sin caja quedan sin texto de lectura. Es intencional.
- **Libro completo**: M2 asume que el rango elegido se puede partir en capítulos; rangos sueltos
  caen a bloques de 8 páginas y pierden coherencia narrativa.
- **`--extractor legacy`** sigue existiendo sólo como referencia de comparación; no tiene
  statblocks ni verificación.

## 7. Próximos pasos

Ninguno abierto en el pipeline: PACK-01 (cajas por llamada dedicada), PACK-02 (tests con
fixtures) y PACK-03 (bestiario de una sola fuente) están cerrados.

## 8. Verificación antes de dar por cerrado un cambio

```bash
pnpm --filter @dungeons/rules build     # si se tocó el schema
pnpm typecheck
pnpm --filter @dungeons/web exec eslint --max-warnings 0 .
pnpm test
pnpm --filter @dungeons/web build
```

Y una corrida real con `--extract-only` sobre 10–15 páginas para ver bestiario y textos de lectura.
