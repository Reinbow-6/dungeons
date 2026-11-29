export type TtsModelId =
  | "heygen/heygen-voice-1-turbo:free"
  | "fish-audio/s2.1-pro-free:free"
  | "fish-audio/drama-3";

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
    defaultVoice: "default",
  },
  {
    id: "fish-audio/drama-3",
    name: "Drama",
    provider: "openrouter",
    description:
      "Actuación dramática avanzada con dirección escénica en [etiquetas] (OpenRouter).",
    supportsSpeed: true,
    supportsAudioTags: true,
    defaultVoice: "default",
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
