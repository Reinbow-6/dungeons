/**
 * Síntesis por capítulo (M2).
 *
 * En vez de comprimir todo el módulo en un destilado y pedir un pack entero de
 * una vez, se parte el material por capítulos y se pide, por cada uno, sus
 * escenas con sus pistas y sus textos de lectura. La asignación de la caja de
 * lectura deja de ser una decisión del modelo sobre 60k caracteres sin marcas:
 * cada capítulo lleva sus páginas, y el párrafo se valida contra la página que
 * el modelo declara.
 *
 * Después, una llamada chica arma el "sobre" (título, mundo, intro, misión y
 * finales) a partir del índice de escenas ya construido.
 */

import { groupIntoRows } from "../packages/pdf2pack/src/layout.mjs";

const CHAPTER_TITLE = /^(?:#|##)\s*(CAP[IÍ]TULO|CHAPTER|PARTE|PART|ACT|ACTO)\b/i;
const MAX_SCENES_PER_CHAPTER = 6;
const MIN_SCENES_PER_CHAPTER = 3;

/** Detecta capítulos por encabezados; si no hay, parte por cantidad de páginas. */
export function detectChapters(pages, explicitRanges) {
  if (explicitRanges?.length) {
    return explicitRanges.map((range, index) => ({
      index,
      titleEs: range.titleEs ?? `Capítulo ${index + 1}`,
      pages: range.pages,
    }));
  }

  const starts = [];
  for (const page of pages) {
    const firstHeading = (page.text ?? page.markdown ?? "")
      .split("\n")
      .find((line) => CHAPTER_TITLE.test(line.trim()));
    if (firstHeading) {
      starts.push({ page: page.page, titleEs: firstHeading.replace(/^#+\s*/, "").trim() });
    }
  }

  if (starts.length >= 2) {
    return starts.map((start, index) => {
      const next = starts[index + 1];
      const from = start.page;
      const to = next ? next.page - 1 : pages.at(-1).page;
      return {
        index,
        titleEs: start.titleEs,
        pages: pages.filter((page) => page.page >= from && page.page <= to).map((page) => page.page),
      };
    });
  }

  // Sin capítulos reconocibles: bloques de 8 páginas.
  const chapters = [];
  for (let i = 0; i < pages.length; i += 8) {
    const slice = pages.slice(i, i + 8);
    chapters.push({
      index: chapters.length,
      titleEs: `Bloque ${chapters.length + 1} (p. ${slice[0].page}–${slice.at(-1).page})`,
      pages: slice.map((page) => page.page),
    });
  }
  return chapters;
}

const tokenize = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3);

/** Similitud por contención: qué porción de `candidate` está en `source`. */
export function overlap(candidate, source) {
  const a = new Set(tokenize(candidate));
  const b = new Set(tokenize(source));
  if (a.size === 0) return 0;
  let hits = 0;
  for (const word of a) if (b.has(word)) hits += 1;
  return hits / a.size;
}

/**
 * Verifica que el texto de lectura que devolvió el modelo exista realmente en
 * la página que declara. Si no coincide, se descarta: es preferible que falte
 * a que la escena recite la caja de otro lugar.
 */
export function verifyReadAloud(scene, readAloudEntries) {
  const text = typeof scene.readAloudEs === "string" ? scene.readAloudEs.trim() : "";
  if (!text) return null;

  // La página que declara el modelo se usa como pista, no como requisito: si
  // se equivoca de número pero el texto existe en el capítulo, vale; lo que no
  // vale es un texto que no está en ninguna caja del capítulo.
  const declared = Number(scene.readAloudPage);
  const scored = readAloudEntries
    .map((entry) => ({ ...entry, score: overlap(text, entry.text) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best || best.score < 0.5) return null;
  const trimmed = text.length > 1200 ? `${text.slice(0, 1197).trimEnd()}…` : text;
  return { text: trimmed, page: best.page, score: Number(best.score.toFixed(2)), declaredPage: Number.isFinite(declared) ? declared : null };
}

const slug = (text, fallback) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || fallback;

/* ------------------------------------------------------------------------- *
 * PACK-01 · Asignación de cajas por llamada dedicada.
 *
 * El modelo no copia el texto: recibe las escenas del capítulo y UNA caja, y
 * solo elige a cuál pertenece. El texto que se guarda sale del extractor, así
 * que es idéntico al del módulo por construcción (no hay nada que verificar).
 * ------------------------------------------------------------------------- */

export const READ_ALOUD_CLASSIFY_SYSTEM_PROMPT = `Sos un asistente de maquetación de módulos de D&D. Recibís las escenas de un capítulo (título y resumen) y UN párrafo de "lectura en voz alta" extraído del módulo.
Decidí a qué escena pertenece ese párrafo por lo que describe.

Respondé SOLO JSON con esta forma:
{"sceneNumber": <número 1-based de la lista> | null, "confidence": <0 a 1>}

Reglas:
1. El número corresponde a la lista de escenas tal como viene numerada.
2. Si el párrafo describe otro lugar, otro momento, o no encaja en ninguna escena, devolvé null.
3. No inventes escenas, títulos ni reescribas el párrafo.
4. Ante la duda entre dos escenas, elegí la de mayor confidence; si ninguna supera 0.4, devolvé null.`;

/** Arma el mensaje de usuario para clasificar una caja contra las escenas. */
export function buildReadAloudClassifyInput(scenes, box) {
  const list = scenes
    .map((scene, index) => `${index + 1}. ${scene.titleEs}: ${scene.summaryEs}`)
    .join("\n");
  return [
    "ESCENAS DEL CAPÍTULO:",
    list,
    "",
    `PÁRRAFO (página ${box.page}):`,
    box.text,
    "",
    '¿A qué escena pertenece? Respondé {"sceneNumber": <número> | null, "confidence": <0 a 1>}.',
  ].join("\n");
}

const normalizeTitle = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Traduce la elección del modelo a un índice 0-based. Acepta `sceneNumber` o
 * `sceneTitle` y valida contra la lista: una respuesta fuera de rango no asigna.
 */
export function resolveReadAloudChoice(choice, scenes) {
  if (!choice || typeof choice !== "object") {
    return { index: null, confidence: 0, reason: "respuesta vacía" };
  }
  const confidence = Number(choice.confidence);
  const safeConfidence = Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0;

  const number = Number(choice.sceneNumber);
  if (Number.isInteger(number) && number >= 1 && number <= scenes.length) {
    return { index: number - 1, confidence: safeConfidence, reason: null };
  }

  if (typeof choice.sceneTitle === "string" && choice.sceneTitle.trim()) {
    const wanted = normalizeTitle(choice.sceneTitle);
    const exact = scenes.findIndex((scene) => normalizeTitle(scene.titleEs) === wanted);
    if (exact >= 0) return { index: exact, confidence: safeConfidence, reason: null };
    // Prefijo único: "La orilla" -> "La orilla del río Brumoso".
    const prefixed = scenes
      .map((scene, index) => ({ index, title: normalizeTitle(scene.titleEs) }))
      .filter((entry) => entry.title.startsWith(wanted) || wanted.startsWith(entry.title));
    if (prefixed.length === 1) {
      return { index: prefixed[0].index, confidence: safeConfidence, reason: null };
    }
  }

  return { index: null, confidence: safeConfidence, reason: "sin coincidencia" };
}

/**
 * Asigna cada caja a una escena con `classify(box, scenes)` (una llamada por
 * caja). El texto se copia literal del extractor y cada escena recibe como
 * máximo una caja; las que no se pueden asignar se devuelven con su motivo.
 */
export async function assignReadAloudBoxes({ scenes, boxes, classify }) {
  const assigned = [];
  const unassigned = [];
  const used = new Set();

  for (const box of boxes) {
    let choice;
    try {
      choice = await classify(box, scenes);
    } catch (error) {
      unassigned.push({ box, reason: `error: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }

    const { index, confidence, reason } = resolveReadAloudChoice(choice, scenes);
    if (index === null) {
      unassigned.push({ box, reason: reason ?? "sin coincidencia" });
      continue;
    }

    const scene = scenes[index];
    const clipped = box.text.length > 1200 ? `${box.text.slice(0, 1197).trimEnd()}…` : box.text;

    // Un módulo puede traer más de una caja para la misma escena (descripción +
    // diálogo). Se concatenan literalmente: ninguna caja se pierde y el texto
    // sigue siendo el del extractor.
    if (used.has(index)) {
      scene.readAloudEs = `${scene.readAloudEs ?? ""}\n\n${clipped}`.trim();
      assigned.push({ sceneTitle: scene.titleEs, page: box.page, confidence: Number(confidence.toFixed(2)), merged: true });
      continue;
    }

    used.add(index);
    scene.readAloudEs = clipped;
    scene.readAloudPage = box.page;
    assigned.push({ sceneTitle: scene.titleEs, page: box.page, confidence: Number(confidence.toFixed(2)) });
  }

  return { assigned, unassigned };
}

function chapterMaterial(chapter, pagesByNumber) {
  const parts = [];
  for (const pageNumber of chapter.pages) {
    const page = pagesByNumber.get(pageNumber);
    if (!page) continue;
    parts.push(`--- PÁGINA ${pageNumber} ---\n${page.text ?? page.markdown ?? ""}`);
  }
  return parts.join("\n\n");
}

function statblockCaption(pages, pagesByNumber) {
  const stats = pages
    .map((pageNumber) => pagesByNumber.get(pageNumber)?.statblock)
    .filter(Boolean)
    .map((stat) => `${stat.name}: CA ${stat.ac}, PG ${stat.hp}, CR ${stat.cr}`);
  return stats.length ? stats.join("; ") : "";
}

export const CHAPTER_SYSTEM_PROMPT = `Convertís un capítulo de un módulo de D&D en escenas jugables para un motor determinista.

Devolvés SOLO JSON con esta forma:
{
  "chapterTitleEs": string,
  "scenes": [{
    "titleEs": string,
    "summaryEs": string,
    "readAloudEs": string|null,
    "readAloudPage": number|null,
    "narrativeHookEs": string,
    "clues": [{ "titleEs": string, "descriptionEs": string, "tacticalEffectEs": string, "dc": number }],
    "transitions": [{ "to": string, "requiresAnyClue": boolean }]
  }],
  "lorebook": [{ "titleEs": string, "category": "location"|"faction"|"npc"|"creature"|"world"|"item", "keywords": string[], "contentEs": string }],
  "npcs": [{ "nameEs": string, "roleEs": string, "knowsEs": string, "doesNotKnowEs": string, "wantsEs": string, "hidesEs": string, "defaultAttitudeEs": string, "triggerKeywords": string[] }]
}

Reglas:
1. Entre ${MIN_SCENES_PER_CHAPTER} y ${MAX_SCENES_PER_CHAPTER} escenas, en orden de avance. \`summaryEs\`: 2–3 oraciones concretas de lo que pasa y lo que se puede hacer.
2. \`readAloudEs\`: si este capítulo trae "TEXTOS DE LECTURA DETECTADOS", es OBLIGATORIO usarlos. Elegí el párrafo que corresponda a la escena, copialo LITERAL (recortado a 1–3 oraciones) y poné en \`readAloudPage\` la página indicada entre corchetes. Usá null solo cuando ningún párrafo de la lista pertenezca a esa escena. Nunca lo escribas por tu cuenta ni lo tomes de otra escena.
3. \`clues\`: 1–2 por escena, con \`dc\` entre 10 y 18 y \`tacticalEffectEs\` que diga qué cambia en la ficción al descubrirla.
4. \`transitions\`: destinos por título de otra escena de ESTE capítulo. Marcá \`requiresAnyClue: true\` en al menos una transición que represente un avance real (una puerta que se abre porque encontraron algo).
5. \`lorebook\` y \`npcs\`: solo lo que este capítulo presenta. No repitas entradas genéricas.
6. No inventes monstruos ni estadísticas: eso viene aparte.`;

export const ENVELOPE_SYSTEM_PROMPT = `Recibís el índice de escenas de una aventura ya dividida en capítulos. Devolvés SOLO JSON con el "sobre" del pack:

{
  "titleEs": string,
  "subtitleEs": string,
  "worldSummaryEs": string,
  "tonePromptEs": string,
  "recommendedLevels": { "min": number, "max": number },
  "recommendedRuleset": "5e-lite"|"5e-full",
  "intro": {
    "soloParagraphsEs": [string, string],
    "groupParagraphsEs": [string, string],
    "suggestedActions": [{ "skill": string, "tone": "blue"|"emerald"|"violet"|"amber", "label": string }, ...]
  },
  "quest": {
    "titleEs": string,
    "objectiveEs": string,
    "stages": [{ "titleEs": string, "goalEs": string, "actTitleEs": string, "dramaticBeatEs": string, "sceneTitles": string[] }],
    "endings": [{ "titleEs": string, "summaryEs": string, "isStandard": boolean, "hintEs": string, "requiredClueTitles": string[] }]
  }
}

Reglas:
- Una etapa de misión por capítulo, en orden, con las escenas de ese capítulo.
- Exactamente 3 \`suggestedActions\`, con \`label\` en imperativo ("Examinar la orilla").
- El final estándar es el último; las alternativas requieren títulos de pistas existentes.
- Textos en español rioplatense neutro, 2–3 oraciones por campo, sin mecánica inventada.`;

export function mergeChapters({ chapters, chapterResults, bestiary, envelope, meta }) {
  const scenes = {};
  const clueIdsByTitle = new Map();
  const sceneIdByTitle = new Map();
  const order = [];

  for (const result of chapterResults) {
    for (const scene of result.scenes) {
      const base = slug(scene.titleEs, `escena_${order.length + 1}`);
      const id = scenes[base] ? `${base}_${order.length + 1}` : base;
      sceneIdByTitle.set(`${result.index}:${scene.titleEs}`, id);
      sceneIdByTitle.set(scene.titleEs, sceneIdByTitle.get(scene.titleEs) ?? id);
      scenes[id] = {
        id,
        titleEs: scene.titleEs,
        shortLabelEs: String(scene.titleEs).slice(0, 24),
        baseTension: Math.min(90, 20 + order.length * 6),
        summaryEs: scene.summaryEs,
        ...(scene.readAloudEs ? { readAloudEs: scene.readAloudEs } : {}),
        narrativeHookEs: scene.narrativeHookEs ?? scene.summaryEs,
        allowedTransitions: [],
        clues: (scene.clues ?? []).map((clue, clueIndex) => {
          const clueId = `${id}_pista_${clueIndex + 1}`;
          clueIdsByTitle.set(clue.titleEs, clueId);
          return {
            id: clueId,
            dc: Math.min(25, Math.max(5, Math.round(Number(clue.dc) || 12))),
            titleEs: clue.titleEs,
            descriptionEs: clue.descriptionEs,
            tacticalEffectEs: clue.tacticalEffectEs,
          };
        }),
      };
      order.push({ id, chapter: result.index, title: scene.titleEs, raw: scene });
    }
  }

  // Transiciones dentro del capítulo, más una espina dorsal entre capítulos
  // para que el grafo sea alcanzable sin depender de que el modelo la declare.
  for (const entry of order) {
    const scene = scenes[entry.id];
    const chapterScenes = order.filter((other) => other.chapter === entry.chapter);
    const position = chapterScenes.findIndex((other) => other.id === entry.id);
    const next = chapterScenes[position + 1];
    const targets = new Set();
    for (const transition of entry.raw.transitions ?? []) {
      const targetId = sceneIdByTitle.get(`${entry.chapter}:${transition.to}`) ?? sceneIdByTitle.get(transition.to);
      if (targetId && targetId !== entry.id) targets.add(targetId);
      if (transition.requiresAnyClue && targetId && scene.clues.length > 0) {
        scene.transitionRequirements = {
          ...(scene.transitionRequirements ?? {}),
          [`${entry.id}>${targetId}`]: { requiredClues: [scene.clues[0].id] },
        };
      }
    }
    if (next) targets.add(next.id);
    scene.allowedTransitions = [...targets];
  }

  // Espina entre capítulos: último escena de un capítulo -> primera del siguiente.
  for (let index = 0; index < chapterResults.length - 1; index += 1) {
    const currentChapter = order.filter((entry) => entry.chapter === chapterResults[index].index);
    const nextChapter = order.filter((entry) => entry.chapter === chapterResults[index + 1].index);
    const last = currentChapter.at(-1);
    const first = nextChapter[0];
    if (last && first) {
      const scene = scenes[last.id];
      if (!scene.allowedTransitions.includes(first.id)) scene.allowedTransitions.push(first.id);
    }
  }

  const epilogue = order.at(-1)?.id ?? null;
  if (epilogue && scenes[epilogue]) scenes[epilogue].allowedTransitions = [];

  const lorebookSeen = new Set();
  const lorebook = chapterResults.flatMap((result) =>
    (result.lorebook ?? [])
      .filter((entry) => {
        const key = slug(entry.titleEs, "lore");
        if (lorebookSeen.has(key)) return false;
        lorebookSeen.add(key);
        return true;
      })
      .map((entry) => ({
        id: `lore_${slug(entry.titleEs, "entrada")}`,
        titleEs: entry.titleEs,
        category: ["location", "faction", "npc", "creature", "world", "item"].includes(entry.category)
          ? entry.category
          : "world",
        keywords: Array.isArray(entry.keywords) && entry.keywords.length > 0 ? entry.keywords.slice(0, 6) : [slug(entry.titleEs, "lore")],
        priority: 50,
        contentEs: entry.contentEs,
      })),
  );

  const npcSeen = new Set();
  const npcMinds = chapterResults.flatMap((result) =>
    (result.npcs ?? [])
      .filter((npc) => {
        const key = slug(npc.nameEs, "npc");
        if (npcSeen.has(key)) return false;
        npcSeen.add(key);
        return true;
      })
      .map((npc) => ({
        id: `npc_${slug(npc.nameEs, "npc")}`,
        nameEs: npc.nameEs,
        roleEs: npc.roleEs ?? "habitante",
        activeSceneIds: [],
        triggerKeywords: Array.isArray(npc.triggerKeywords) && npc.triggerKeywords.length > 0 ? npc.triggerKeywords.slice(0, 6) : [slug(npc.nameEs, "npc")],
        knowsEs: npc.knowsEs ?? "Lo que se ve a simple vista.",
        doesNotKnowEs: npc.doesNotKnowEs ?? "Lo que ocurre fuera de su vista.",
        wantsEs: npc.wantsEs ?? "Sobrevivir al día.",
        hidesEs: npc.hidesEs ?? "Nada relevante.",
        defaultAttitudeEs: npc.defaultAttitudeEs ?? "cauteloso",
      })),
  );

  const stages = (envelope.quest?.stages ?? []).map((stage, index) => {
    const sceneIds = (stage.sceneTitles ?? [])
      .map((title) => sceneIdByTitle.get(title))
      .filter(Boolean);
    return {
      id: `etapa_${index + 1}`,
      order: index + 1,
      titleEs: stage.titleEs ?? `Etapa ${index + 1}`,
      goalEs: stage.goalEs ?? "Avanzar.",
      sceneIds: sceneIds.length > 0 ? sceneIds : [order[Math.min(index, order.length - 1)]?.id].filter(Boolean),
      actTitleEs: stage.actTitleEs ?? chapterResults[index]?.chapterTitleEs ?? undefined,
      dramaticBeatEs: stage.dramaticBeatEs ?? undefined,
    };
  });

  const endings = (envelope.quest?.endings ?? []).map((ending, index) => ({
    id: `final_${index + 1}`,
    titleEs: ending.titleEs ?? `Final ${index + 1}`,
    summaryEs: ending.summaryEs ?? "El grupo cierra su historia.",
    isStandard: Boolean(ending.isStandard) || index === 0,
    requiredClueGroups: (ending.requiredClueTitles ?? [])
      .map((title) => clueIdsByTitle.get(title))
      .filter(Boolean)
      .map((clueId) => [clueId]),
    hintEs: ending.hintEs ?? "Reunir las pistas necesarias.",
  }));

  const standard = endings.find((ending) => ending.isStandard) ?? endings[0];
  if (standard) standard.requiredClueGroups = [];

  return {
    id: meta.id,
    titleEs: envelope.titleEs ?? meta.title,
    subtitleEs: envelope.subtitleEs,
    worldSummaryEs: envelope.worldSummaryEs ?? "",
    tonePromptEs: envelope.tonePromptEs ?? "Fantasía oscura, tensa, sin humor.",
    recommendedLevels: envelope.recommendedLevels,
    recommendedRuleset: envelope.recommendedRuleset === "5e-full" ? "5e-full" : "5e-lite",
    initialSceneId: order[0]?.id,
    epilogueSceneIds: epilogue ? [epilogue] : [],
    scenes,
    quest: {
      id: "quest_principal",
      titleEs: envelope.quest?.titleEs ?? meta.title,
      objectiveEs: envelope.quest?.objectiveEs ?? "",
      stages: stages.length > 0 ? stages : [{ id: "etapa_1", order: 1, titleEs: "Aventura", goalEs: "Llegar al final.", sceneIds: [order[0]?.id].filter(Boolean) }],
      endings: endings.length > 0 ? endings : [{ id: "final_1", titleEs: "Final", summaryEs: "La aventura termina.", isStandard: true, requiredClueGroups: [], hintEs: "Llegar al final." }],
    },
    intro: envelope.intro ?? {
      soloParagraphsEs: ["La niebla se cierra a tu espalda.", "Algo te espera adelante."],
      groupParagraphsEs: ["La niebla se cierra a sus espaldas.", "Algo los espera adelante."],
      suggestedActions: [
        { skill: "perception", tone: "blue", label: "Observar el entorno" },
        { skill: "investigation", tone: "emerald", label: "Buscar huellas" },
        { skill: "persuasion", tone: "violet", label: "Hablar con alguien" },
      ],
    },
    bestiary,
    lorebook,
    npcMinds,
    __chapterDebug: chapterResults.map((result) => ({ chapter: result.chapterTitleEs, scenes: result.scenes.length })),
  };
}

/**
 * Asigna los textos de lectura a las escenas por similitud, sin pedirle al
 * modelo que haga de contador: se puntúa cuánto de la descripción de la escena
 * (título + resumen) aparece en la caja, y se queda con la mejor si supera el
 * umbral. El modelo reescribe; esta función copia.
 */
export function attachReadAloud(pack, readAloudEntries) {
  const scenes = Object.values(pack.scenes ?? {});
  const attached = [];
  for (const entry of readAloudEntries) {
    let best = null;
    for (const scene of scenes) {
      if (scene.readAloudEs) continue;
      const score = overlap(`${scene.titleEs} ${scene.summaryEs}`, entry.text);
      if (!best || score > best.score) best = { scene, score };
    }
    if (!best || best.score < 0.3) continue;
    best.scene.readAloudEs = entry.text.length > 1200 ? `${entry.text.slice(0, 1197).trimEnd()}…` : entry.text;
    attached.push({ scene: best.scene.id, page: entry.page, score: Number(best.score.toFixed(2)) });
  }
  return attached;
}

export function buildEnvelopeInput(orderByChapter) {
  return orderByChapter
    .map((chapter) => {
      const lines = chapter.scenes.map((scene) => `- ${scene.titleEs}: ${scene.summaryEs}`);
      return `## ${chapter.titleEs}\n${lines.join("\n")}`;
    })
    .join("\n\n");
}

/** Material de un capítulo: páginas, statblocks y cajas de lectura con su página. */
export function chapterInput(chapter, pagesByNumber) {
  const pages = chapter.pages.map((pageNumber) => pagesByNumber.get(pageNumber)).filter(Boolean);
  const readAloud = pages.flatMap((page) =>
    (page.readAloud ?? []).map((text) => ({ page: page.page, text })),
  );
  return {
    material: chapterMaterial(chapter, pagesByNumber),
    stats: statblockCaption(chapter.pages, pagesByNumber),
    readAloud,
    readAloudByPage: new Map(readAloud.map((entry) => [entry.page, [entry.text]])),
  };
}

export { groupIntoRows };
