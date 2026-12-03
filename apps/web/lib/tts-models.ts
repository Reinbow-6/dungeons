export type TtsModelId =
  | "heygen/heygen-voice-1-turbo:free"
  | "fish-audio/s2.1-pro-free:free"
  | "fish-audio/drama-3";

export const DEFAULT_FISH_NARRATOR_VOICE_ID =
  "bcc53d68b3d1409386d7b4e081a761de";

export type VoiceArchetype =
  | "authority"
  | "elder"
  | "rogue"
  | "creature"
  | "merchant";

export interface VoiceArchetypeOption {
  id: VoiceArchetype;
  labelEs: string;
  hintEs: string;
}

export const VOICE_ARCHETYPES: VoiceArchetypeOption[] = [
  {
    id: "authority",
    labelEs: "Autoridad / Guardia",
    hintEs: "Comandantes, capitanas, caballeros y oficiales",
  },
  {
    id: "elder",
    labelEs: "Sabio / Anciano",
    hintEs: "Ancianos, druidas, sacerdotes y eruditos",
  },
  {
    id: "rogue",
    labelEs: "Pícaro / Explorador",
    hintEs: "Batidores, ladrones, espías y bandidos",
  },
  {
    id: "creature",
    labelEs: "Criatura / Monstruo",
    hintEs: "Bestias, trasgos, espectros o voces guturales",
  },
  {
    id: "merchant",
    labelEs: "Pueblo / Mercader",
    hintEs: "Aldeanos, posaderos, artesanos y mercaderes",
  },
];

export interface TtsModelOption {
  id: TtsModelId;
  name: string;
  provider: "openrouter" | "fish";
  description: string;
  supportsSpeed: boolean;
  supportsAudioTags: boolean;
  defaultVoice: string;
}

export const TTS_MODELS: TtsModelOption[] = [
  {
    id: "heygen/heygen-voice-1-turbo:free",
    name: "HeyGen",
    provider: "openrouter",
    description: "Voz rápida y limpia de baja latencia (gratis en OpenRouter).",
    supportsSpeed: false,
    supportsAudioTags: false,
    defaultVoice: "vincent",
  },
  {
    id: "fish-audio/s2.1-pro-free:free",
    name: "Fish",
    provider: "openrouter",
    description:
      "Voz expresiva S2.1 con [etiquetas] emocionales para pruebas (gratis temporal en OpenRouter).",
    supportsSpeed: true,
    supportsAudioTags: true,
    defaultVoice: DEFAULT_FISH_NARRATOR_VOICE_ID,
  },
  {
    id: "fish-audio/drama-3",
    name: "Drama",
    provider: "openrouter",
    description:
      "Actuación dramática multi-voz con dirección escénica en [etiquetas] (OpenRouter).",
    supportsSpeed: true,
    supportsAudioTags: true,
    defaultVoice: DEFAULT_FISH_NARRATOR_VOICE_ID,
  },
];

export const DEFAULT_TTS_MODEL: TtsModelId = "heygen/heygen-voice-1-turbo:free";

export function findTtsModelOption(id: string): TtsModelOption | undefined {
  return TTS_MODELS.find((model) => model.id === id);
}

export function isTtsModelAllowed(id: unknown): id is TtsModelId {
  return (
    typeof id === "string" && TTS_MODELS.some((model) => model.id === id)
  );
}
