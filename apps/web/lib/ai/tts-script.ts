import { generateText } from "ai";

import { resolveLanguageModel } from "@/lib/ai/provider";
import {
  sanitizeTextForTts,
  stripTtsAudioTags,
  TTS_DEFAULT_MAX_CHARS,
  type TtsSpeechTurn,
} from "@/lib/ai/tts";
import { DEFAULT_MODEL } from "@/lib/models";
import {
  DEFAULT_FISH_NARRATOR_VOICE_ID,
  findTtsModelOption,
  type TtsModelId,
} from "@/lib/tts-models";

const SCRIPT_TIMEOUT_MS = 8_000;

const TTS_SCRIPT_SYSTEM_PROMPT = [
  "Sos un adaptador de guion de voz (TTS) para partidas de rol de fantasía oscura en español.",
  "Convertí el fragmento del Dungeon Master en un guion puramente narrativo, condensado y listo para ser actuado en voz alta.",
  "Reglas estrictas:",
  "1. Conservá únicamente la narración escénica y los diálogos hablados, manteniendo el registro del texto (español neutro por defecto).",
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

function findSpeakerVoiceMatch(
  rawSpeaker: string,
  speakerVoices: Record<string, string>,
): string | null {
  const needle = rawSpeaker.trim().toLowerCase();
  if (!needle) return null;

  for (const [name, voiceId] of Object.entries(speakerVoices)) {
    const cleanVoice = voiceId.trim();
    if (!cleanVoice) continue;
    if (name.trim().toLowerCase() === needle) {
      return cleanVoice;
    }
  }

  for (const [name, voiceId] of Object.entries(speakerVoices)) {
    const cleanVoice = voiceId.trim();
    if (!cleanVoice) continue;
    const keyLower = name.trim().toLowerCase();
    if (
      needle.length >= 3 &&
      (keyLower.includes(needle) || needle.includes(keyLower))
    ) {
      return cleanVoice;
    }
  }

  return null;
}

function mergeAdjacentTurns(turns: TtsSpeechTurn[]): TtsSpeechTurn[] {
  const merged: TtsSpeechTurn[] = [];
  for (const turn of turns) {
    const text = turn.text.trim();
    const voice = turn.voice.trim();
    if (!text || !voice) continue;
    const prev = merged.at(-1);
    if (prev && prev.voice === voice) {
      prev.text = `${prev.text} ${text}`;
    } else {
      merged.push({ text, voice });
    }
  }
  return merged;
}

/**
 * Splits a TTS script containing either explicit `<|speaker:N|>` markers or
 * condensed `Speaker: «Line»` dialogue lines into OpenRouter speech turns.
 * Returns `undefined` when fewer than 2 distinct voices would be used.
 */
export function parseDramaSpeakerTurns(params: {
  scriptText: string;
  speakerVoices: Record<string, string>;
  narratorVoice?: string;
  roster?: Array<{ name: string; voice: string }>;
}): TtsSpeechTurn[] | undefined {
  const narrator =
    params.narratorVoice?.trim() &&
    params.narratorVoice.trim().toLowerCase() !== "default"
      ? params.narratorVoice.trim()
      : DEFAULT_FISH_NARRATOR_VOICE_ID;

  const trimmed = params.scriptText.trim();
  if (!trimmed) return undefined;

  const speakerMarkerRe = /<\|speaker:(\d+)\|>/g;
  const hasExplicitTags = speakerMarkerRe.test(trimmed);
  speakerMarkerRe.lastIndex = 0;

  let turns: TtsSpeechTurn[] = [];

  if (hasExplicitTags && params.roster && params.roster.length > 0) {
    let lastIdx = 0;
    let currentVoice = narrator;
    let match: RegExpExecArray | null;
    while ((match = speakerMarkerRe.exec(trimmed)) !== null) {
      const before = trimmed.slice(lastIdx, match.index).trim();
      if (before) {
        turns.push({ text: before, voice: currentVoice });
      }
      const speakerNum = Number(match[1]);
      currentVoice =
        (Number.isInteger(speakerNum)
          ? params.roster[speakerNum]?.voice
          : undefined) || narrator;
      lastIdx = match.index + match[0].length;
    }
    const tail = trimmed.slice(lastIdx).trim();
    if (tail) {
      turns.push({ text: tail, voice: currentVoice });
    }
  } else {
    const speakerSegmentRe =
      /(?:^|\n|\s)([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ' -]{1,50}):\s*(«[^»]+»|"[^"]+"|[^\n]+?(?=(?:\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ' -]{1,50}:\s*(?:«|")|\n|$)))/g;

    let lastIdx = 0;
    let match: RegExpExecArray | null;
    while ((match = speakerSegmentRe.exec(trimmed)) !== null) {
      const fullMatch = match[0];
      const leadingBoundaryLen = fullMatch.length - fullMatch.trimStart().length;
      const segmentStart = match.index + leadingBoundaryLen;
      const before = trimmed.slice(lastIdx, segmentStart).trim();
      if (before) {
        turns.push({ text: before, voice: narrator });
      }

      const speakerLabel = match[1]!;
      const rawDialogue = match[2]!;
      const spokenBody = rawDialogue
        .replace(/^[«"]\s*|\s*[»"]$/g, "")
        .trim();
      const matchedVoice = findSpeakerVoiceMatch(
        speakerLabel,
        params.speakerVoices,
      );

      if (matchedVoice && spokenBody) {
        turns.push({ text: spokenBody, voice: matchedVoice });
      } else {
        turns.push({
          text: `${speakerLabel}: ${rawDialogue}`,
          voice: narrator,
        });
      }

      lastIdx = match.index + fullMatch.length;
    }

    const tail = trimmed.slice(lastIdx).trim();
    if (tail) {
      turns.push({ text: tail, voice: narrator });
    }
  }

  turns = mergeAdjacentTurns(turns);
  const distinctVoices = new Set(turns.map((turn) => turn.voice));
  return distinctVoices.size >= 2 ? turns : undefined;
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
  const res = await generateNarrativeTtsScriptWithTurns(params);
  return res.text;
}

export async function generateNarrativeTtsScriptWithTurns(params: {
  text: string;
  modelId: TtsModelId;
  narratorVoice?: string;
  speakerVoices?: Record<string, string>;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
  condenseOnly?: boolean;
}): Promise<{ text: string; turns?: TtsSpeechTurn[] }> {
  const baseNarrative = condenseNarrativeForTts(params.text);
  if (!baseNarrative) {
    return { text: "" };
  }

  const option = findTtsModelOption(params.modelId);
  if (!option?.supportsAudioTags) {
    return { text: stripTtsAudioTags(baseNarrative) };
  }

  const narrator =
    params.narratorVoice?.trim() &&
    params.narratorVoice.trim().toLowerCase() !== "default"
      ? params.narratorVoice.trim()
      : DEFAULT_FISH_NARRATOR_VOICE_ID;

  const speakerVoices = params.speakerVoices ?? {};
  const matchedRosterEntries: Array<{ name: string; voice: string }> = [
    { name: "Narrador", voice: narrator },
  ];
  const lowerNarrative = baseNarrative.toLowerCase();
  for (const [speakerName, voiceId] of Object.entries(speakerVoices)) {
    const cleanVoice = voiceId.trim();
    if (!cleanVoice || cleanVoice === narrator) continue;
    const words = speakerName
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const matchesInText =
      lowerNarrative.includes(speakerName.trim().toLowerCase()) ||
      words.some((w) => lowerNarrative.includes(w));
    if (matchesInText) {
      matchedRosterEntries.push({ name: speakerName, voice: cleanVoice });
    }
  }

  const canMultiVoice =
    params.modelId === "fish-audio/drama-3" &&
    matchedRosterEntries.length >= 2;

  const env = params.env ?? process.env;
  const hasOpenRouterKey = Boolean(env.OPENROUTER_API_KEY?.trim());
  if (params.condenseOnly || !hasOpenRouterKey) {
    const fallbackTurns = canMultiVoice
      ? parseDramaSpeakerTurns({
          scriptText: baseNarrative,
          speakerVoices,
          narratorVoice: narrator,
          roster: matchedRosterEntries,
        })
      : undefined;
    return {
      text: baseNarrative,
      ...(fallbackTurns ? { turns: fallbackTurns } : {}),
    };
  }

  try {
    const resolved = resolveLanguageModel(DEFAULT_MODEL, env, {
      reasoningEffort: "none",
    });
    const systemPrompt = canMultiVoice
      ? [
          TTS_SCRIPT_SYSTEM_PROMPT.replace(
            "ni etiquetas <|speaker:N|> ",
            "",
          ),
          "",
          "REPARTO MULTI-VOZ DISPONIBLE (usá <|speaker:N|> al inicio de cada cambio de voz):",
          ...matchedRosterEntries.map(
            (entry, idx) => `- <|speaker:${idx}|> = ${entry.name}`,
          ),
          "Cuando hable un personaje del reparto, omití repetir 'Nombre:' y abrí su parlamento directamente con <|speaker:N|>; usá <|speaker:0|> al volver a la narración.",
        ].join("\n")
      : TTS_SCRIPT_SYSTEM_PROMPT;

    const result = await generateText({
      model: resolved.model,
      system: systemPrompt,
      prompt: baseNarrative,
      maxOutputTokens: 700,
      temperature: 0.4,
      abortSignal: mergeAbortSignals(params.signal),
      ...(resolved.providerOptions
        ? { providerOptions: resolved.providerOptions }
        : {}),
    });

    const rawFormatted = result.text.trim();
    const cleanText = sanitizeTextForTts(
      rawFormatted.replace(/<\|speaker:\d+\|>/g, " "),
      TTS_DEFAULT_MAX_CHARS,
    );
    const turns = canMultiVoice
      ? parseDramaSpeakerTurns({
          scriptText: rawFormatted || baseNarrative,
          speakerVoices,
          narratorVoice: narrator,
          roster: matchedRosterEntries,
        })
      : undefined;

    return {
      text: cleanText.length > 0 ? cleanText : baseNarrative,
      ...(turns ? { turns } : {}),
    };
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    const fallbackTurns = canMultiVoice
      ? parseDramaSpeakerTurns({
          scriptText: baseNarrative,
          speakerVoices,
          narratorVoice: narrator,
          roster: matchedRosterEntries,
        })
      : undefined;
    return {
      text: baseNarrative,
      ...(fallbackTurns ? { turns: fallbackTurns } : {}),
    };
  }
}
