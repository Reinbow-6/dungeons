import { generateText } from "ai";

import { resolveLanguageModel } from "@/lib/ai/provider";
import {
  sanitizeTextForTts,
  stripTtsAudioTags,
  TTS_DEFAULT_MAX_CHARS,
} from "@/lib/ai/tts";
import { DEFAULT_MODEL } from "@/lib/models";
import { findTtsModelOption, type TtsModelId } from "@/lib/tts-models";

const SCRIPT_TIMEOUT_MS = 8_000;

const TTS_SCRIPT_SYSTEM_PROMPT = [
  "Sos un adaptador de guion de voz (TTS) para partidas de rol de fantasía oscura en español.",
  "Convertí el fragmento del Dungeon Master en un guion puramente narrativo, condensado y listo para ser actuado en voz alta.",
  "Reglas estrictas:",
  "1. Conservá únicamente la narración escénica y los diálogos hablados, manteniendo el español rioplatense/neutro del texto.",
  "2. Eliminá por completo números de página, estadísticas, tiradas de dados, PV/PG, CA/AC, CD/DC, modificadores (+2, 1d20), notas de sistema o listas numeradas de opciones.",
  "3. Condensá descripciones repetitivas o relleno sin perder el clima ni los parlamentos clave.",
  "4. Insertá indicaciones de actuación en formato Fish Audio S2 / Drama 3 con corchetes en inglés exactamente antes de la frase o pausa que modifican (máximo una emoción por oración): [calm], [tense], [whispering], [angry], [sad], [scared], [urgent], [confident], [worried], [surprised], [voice breaking], [solemn], [pause], [sigh], [laugh].",
  "5. No uses paréntesis (...) para emociones ni etiquetas <|speaker:N|> ni formato Markdown (#, *, >, **). Devolvé solo el texto final del guion.",
].join("\n");

/**
 * Deterministically strips non-narrative RPG artifacts (stats, dice, page refs,
 * trailing choice menus, engine summaries) and formats quotes cleanly for TTS.
 */
export function condenseNarrativeForTts(
  markdown: string,
  maxChars: number = TTS_DEFAULT_MAX_CHARS,
): string {
  if (typeof markdown !== "string" || maxChars <= 0) {
    return "";
  }

  let text = markdown.replace(/\r\n?/g, "\n");

  // Drop internal engine summaries, tool tags, and markdown tables
  text = text.replace(/<resumen_motor>[\s\S]*?<\/resumen_motor>/gi, " ");
  text = text.replace(/\[tool\s*(?:→|->)[^\]]*\]/gi, " ");
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/~~~[\s\S]*?~~~/g, " ");
  text = text.replace(/^\s*\|.*\|\s*$/gm, "");

  // Drop explicit trailing choice prompts and option lists (e.g. "Opciones: / 1. ... 2. ...")
  text = text.replace(
    /\n+(?:¿Qué hacés\??|¿Qué hacen\??|Opciones(?:\s+sugeridas)?\s*:|Acciones(?:\s+sugeridas)?\s*:)\s*(?:\n+(?:[-*+]|\d+[.)])\s+.*)*$/i,
    "",
  );
  text = text.replace(/(?:\n+\s*\d+[.)]\s+[^\n]+){2,}\s*$/g, "");

  // Format speaker blockquote headers: "> **Name**\n> «Line»" -> "Name: «Line»"
  text = text.replace(
    /^\s*>\s*\*\*([^*\n]{1,60})\*\*\s*\n+\s*>\s*/gm,
    "$1: ",
  );

  // Strip page citations (pág. 12, página 4, p. 18-20)
  text = text.replace(
    /\(\s*(?:pág\.?|página|p\.)\s*\d+(?:\s*[-–]\s*\d+)?\s*\)/gi,
    "",
  );
  text = text.replace(/\b(?:pág\.?|página|p\.)\s*\d+(?:\s*[-–]\s*\d+)?\b/gi, "");

  // Strip parenthetical & inline RPG mechanics (CD 14, PG 12/15, CA 16, 1d20+5, +3, Ventaja)
  text = text.replace(/\[\s*(?:CD|DC)\s*\d+\s*\]/gi, "");
  text = text.replace(
    /\(\s*(?:(?:CD|DC|PG|HP|CA|AC)\s*:?\s*\d+(?:\s*\/\s*\d+)?|\d*d\d+(?:\s*[+-]\s*\d+)?|[+-]\d+|ventaja|desventaja)[^)]*\)/gi,
    "",
  );
  text = text.replace(
    /\b(?:CD|DC)\s*\d+\b|\b(?:PG|HP|CA|AC)\s*:?\s*\d+(?:\/\d+)?\b|\b\d*d(?:4|6|8|10|12|20|100)(?:\s*[+-]\s*\d+)?\b/gi,
    "",
  );

  // Strip standalone list markers while keeping narrative prose clean
  text = text.replace(/^\s*\d+[.)]\s+/gm, "");

  const sanitized = sanitizeTextForTts(text, maxChars);
  return sanitized.replace(/\s+([,.;:!?])/g, "$1").trim();
}

function mergeAbortSignals(
  outer?: AbortSignal,
  timeoutMs: number = SCRIPT_TIMEOUT_MS,
): AbortSignal | undefined {
  const hasTimeout = typeof AbortSignal.timeout === "function";
  const timeoutSignal = hasTimeout ? AbortSignal.timeout(timeoutMs) : undefined;
  if (outer && timeoutSignal && typeof AbortSignal.any === "function") {
    return AbortSignal.any([outer, timeoutSignal]);
  }
  return outer ?? timeoutSignal;
}

/**
 * Produces a condensed, purely narrative TTS script. For models that support
 * Fish Audio bracket cues (`fish-audio/s2.1-pro-free:free`, `fish-audio/drama-3`),
 * formats the narration with `[emotion]` / `[pause]` acting tags via a fast LLM
 * pass, falling back deterministically if the LLM call is unavailable.
 */
export async function generateNarrativeTtsScript(params: {
  text: string;
  modelId: TtsModelId;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
  condenseOnly?: boolean;
}): Promise<string> {
  const baseNarrative = condenseNarrativeForTts(params.text);
  if (!baseNarrative) {
    return "";
  }

  const option = findTtsModelOption(params.modelId);
  if (!option?.supportsAudioTags) {
    return stripTtsAudioTags(baseNarrative);
  }

  const env = params.env ?? process.env;
  const hasOpenRouterKey = Boolean(env.OPENROUTER_API_KEY?.trim());
  if (params.condenseOnly || !hasOpenRouterKey) {
    return baseNarrative;
  }

  try {
    const resolved = resolveLanguageModel(DEFAULT_MODEL, env, {
      reasoningEffort: "none",
    });
    const result = await generateText({
      model: resolved.model,
      system: TTS_SCRIPT_SYSTEM_PROMPT,
      prompt: baseNarrative,
      maxOutputTokens: 600,
      temperature: 0.4,
      abortSignal: mergeAbortSignals(params.signal),
      ...(resolved.providerOptions
        ? { providerOptions: resolved.providerOptions }
        : {}),
    });

    const formatted = sanitizeTextForTts(result.text, TTS_DEFAULT_MAX_CHARS);
    return formatted.length > 0 ? formatted : baseNarrative;
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    return baseNarrative;
  }
}
