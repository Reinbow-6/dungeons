"use client";

import * as React from "react";

import {
  DEFAULT_MODEL,
  MODELS,
  type ReasoningEffort,
} from "@/lib/models";
import {
  DEFAULT_NARRATIVE_STYLE,
  normalizeNarrativeStyle,
  type NarrativeStyle,
} from "@/lib/ai/narrative-style";
import {
  DEFAULT_FISH_NARRATOR_VOICE_ID,
  DEFAULT_TTS_MODEL,
  TTS_MODELS,
  VOICE_ARCHETYPES,
  type TtsModelId,
  type VoiceArchetype,
} from "@/lib/tts-models";

export const APP_SETTINGS_STORAGE_KEY = "dungeons:app-settings:v2";
export const APP_SETTINGS_CHANGED_EVENT = "dungeons:settings-changed";

export type StreamSpeed = "slow" | "normal" | "fast" | "instant";

export interface TtsVoiceCastSettings {
  narrator: string;
  archetypes: Record<VoiceArchetype, string>;
  npcs: Record<string, string>;
}

export const DEFAULT_TTS_VOICE_CAST: TtsVoiceCastSettings = Object.freeze({
  narrator: DEFAULT_FISH_NARRATOR_VOICE_ID,
  archetypes: Object.freeze({
    authority: "",
    elder: "",
    rogue: "",
    creature: "",
    merchant: "",
  }),
  npcs: Object.freeze({}),
});

export interface AppSettings {
  textModel: string;
  reasoningEffort: ReasoningEffort;
  narrativeStyle: NarrativeStyle;
  streamSpeed: StreamSpeed;
  ttsEnabled: boolean;
  ttsModel: TtsModelId;
  ttsVoice: string;
  ttsAutoPlay: boolean;
  ttsSpeed: number;
  ttsVoiceCast: TtsVoiceCastSettings;
  showDevContextMeter: boolean;
  showDevTensionMeter: boolean;
  showDevLatencyTimer: boolean;
  showDevReasoningView: boolean;
  showDevEventLog: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = Object.freeze({
  textModel: DEFAULT_MODEL,
  reasoningEffort: "none",
  narrativeStyle: DEFAULT_NARRATIVE_STYLE,
  streamSpeed: "normal",
  ttsEnabled: true,
  ttsModel: DEFAULT_TTS_MODEL,
  ttsVoice: "default",
  ttsAutoPlay: false,
  ttsSpeed: 1.0,
  ttsVoiceCast: DEFAULT_TTS_VOICE_CAST,
  showDevContextMeter: false,
  showDevTensionMeter: false,
  showDevLatencyTimer: false,
  showDevReasoningView: false,
  showDevEventLog: false,
});

const VALID_REASONING_EFFORTS = new Set<ReasoningEffort>([
  "none",
  "low",
  "medium",
  "high",
]);

const VALID_STREAM_SPEEDS = new Set<StreamSpeed>([
  "slow",
  "normal",
  "fast",
  "instant",
]);

function normalizeReasoningEffortValue(raw: unknown): ReasoningEffort {
  if (
    typeof raw === "string" &&
    VALID_REASONING_EFFORTS.has(raw as ReasoningEffort)
  ) {
    return raw as ReasoningEffort;
  }
  return DEFAULT_APP_SETTINGS.reasoningEffort;
}

function normalizeStreamSpeedValue(raw: unknown): StreamSpeed {
  if (
    typeof raw === "string" &&
    VALID_STREAM_SPEEDS.has(raw as StreamSpeed)
  ) {
    return raw as StreamSpeed;
  }
  return DEFAULT_APP_SETTINGS.streamSpeed;
}

function normalizeTtsModelValue(raw: unknown): TtsModelId {
  if (raw === "fish-audio/s2.1-pro-free:free") {
    return "fish-audio/s3-pro:free";
  }
  if (typeof raw === "string" && TTS_MODELS.some((m) => m.id === raw)) {
    return raw as TtsModelId;
  }
  return DEFAULT_APP_SETTINGS.ttsModel;
}

function normalizeTextModelValue(raw: unknown): string {
  if (typeof raw === "string" && MODELS.some((m) => m.id === raw)) {
    return raw;
  }
  return DEFAULT_APP_SETTINGS.textModel;
}

function normalizeSpeedValue(raw: unknown): number {
  if (
    typeof raw === "number" &&
    Number.isFinite(raw) &&
    raw >= 0.5 &&
    raw <= 2.0
  ) {
    return Math.round(raw * 100) / 100;
  }
  return DEFAULT_APP_SETTINGS.ttsSpeed;
}

function normalizeVoiceCastValue(raw: unknown): TtsVoiceCastSettings {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_TTS_VOICE_CAST;
  }
  const obj = raw as Record<string, unknown>;
  const narrator =
    typeof obj.narrator === "string" && obj.narrator.trim().length > 0
      ? obj.narrator.trim().slice(0, 64)
      : DEFAULT_FISH_NARRATOR_VOICE_ID;

  const rawArchetypes =
    obj.archetypes && typeof obj.archetypes === "object"
      ? (obj.archetypes as Record<string, unknown>)
      : {};
  const archetypes: Record<VoiceArchetype, string> = {
    authority: "",
    elder: "",
    rogue: "",
    creature: "",
    merchant: "",
  };
  for (const opt of VOICE_ARCHETYPES) {
    const val = rawArchetypes[opt.id];
    if (typeof val === "string") {
      archetypes[opt.id] = val.trim().slice(0, 64);
    }
  }

  const rawNpcs =
    obj.npcs && typeof obj.npcs === "object"
      ? (obj.npcs as Record<string, unknown>)
      : {};
  const npcs: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawNpcs)) {
    if (typeof v === "string" && v.trim().length > 0) {
      npcs[k] = v.trim().slice(0, 64);
    }
  }

  return {
    narrator,
    archetypes,
    npcs,
  };
}

export function buildSpeakerVoiceMap(
  npcs:
    | Record<
        string,
        {
          id: string;
          name: string;
          voiceArchetype?: VoiceArchetype;
          voiceId?: string;
        }
      >
    | undefined,
  voiceCast: TtsVoiceCastSettings,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!npcs) return result;
  for (const npc of Object.values(npcs)) {
    const campaignOverride = npc.voiceId?.trim();
    const globalOverride =
      voiceCast.npcs[npc.id]?.trim() ||
      voiceCast.npcs[npc.name.trim().toLowerCase()]?.trim();
    const archetypeVoice = npc.voiceArchetype
      ? voiceCast.archetypes[npc.voiceArchetype]?.trim()
      : "";
    const resolved = campaignOverride || globalOverride || archetypeVoice;
    if (resolved) {
      result[npc.name] = resolved;
    }
  }
  return result;
}

export function normalizeAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_APP_SETTINGS;
  }
  const obj = raw as Record<string, unknown>;

  return {
    textModel: normalizeTextModelValue(obj.textModel),
    reasoningEffort: normalizeReasoningEffortValue(obj.reasoningEffort),
    narrativeStyle: normalizeNarrativeStyle(obj.narrativeStyle),
    streamSpeed: normalizeStreamSpeedValue(obj.streamSpeed),
    ttsEnabled:
      typeof obj.ttsEnabled === "boolean"
        ? obj.ttsEnabled
        : DEFAULT_APP_SETTINGS.ttsEnabled,
    ttsModel: normalizeTtsModelValue(obj.ttsModel),
    ttsVoice:
      typeof obj.ttsVoice === "string" && obj.ttsVoice.trim().length > 0
        ? obj.ttsVoice.trim()
        : DEFAULT_APP_SETTINGS.ttsVoice,
    ttsAutoPlay:
      typeof obj.ttsAutoPlay === "boolean"
        ? obj.ttsAutoPlay
        : DEFAULT_APP_SETTINGS.ttsAutoPlay,
    ttsSpeed: normalizeSpeedValue(obj.ttsSpeed),
    ttsVoiceCast: normalizeVoiceCastValue(obj.ttsVoiceCast),
    showDevContextMeter:
      typeof obj.showDevContextMeter === "boolean"
        ? obj.showDevContextMeter
        : DEFAULT_APP_SETTINGS.showDevContextMeter,
    showDevTensionMeter:
      typeof obj.showDevTensionMeter === "boolean"
        ? obj.showDevTensionMeter
        : DEFAULT_APP_SETTINGS.showDevTensionMeter,
    showDevLatencyTimer:
      typeof obj.showDevLatencyTimer === "boolean"
        ? obj.showDevLatencyTimer
        : DEFAULT_APP_SETTINGS.showDevLatencyTimer,
    showDevReasoningView:
      typeof obj.showDevReasoningView === "boolean"
        ? obj.showDevReasoningView
        : DEFAULT_APP_SETTINGS.showDevReasoningView,
    showDevEventLog:
      typeof obj.showDevEventLog === "boolean"
        ? obj.showDevEventLog
        : DEFAULT_APP_SETTINGS.showDevEventLog,
  };
}

// Module-level snapshot cache so useSyncExternalStore gets referential stability
// when localStorage hasn't changed (required in React 19 to prevent loops).
let cachedRawJson: string | null | undefined = undefined;
let cachedSnapshot: AppSettings = DEFAULT_APP_SETTINGS;
let memoryOnlyOverride = false;

function getServerSnapshot(): AppSettings {
  return DEFAULT_APP_SETTINGS;
}

function getSnapshot(): AppSettings {
  if (typeof window === "undefined") {
    return DEFAULT_APP_SETTINGS;
  }
  if (memoryOnlyOverride) {
    return cachedSnapshot;
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(APP_SETTINGS_STORAGE_KEY);
  } catch {
    return cachedSnapshot;
  }

  if (raw === cachedRawJson) {
    return cachedSnapshot;
  }

  cachedRawJson = raw;
  if (!raw) {
    cachedSnapshot = DEFAULT_APP_SETTINGS;
    return cachedSnapshot;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    cachedSnapshot = normalizeAppSettings(parsed);
  } catch {
    cachedSnapshot = DEFAULT_APP_SETTINGS;
  }
  return cachedSnapshot;
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === APP_SETTINGS_STORAGE_KEY) {
      memoryOnlyOverride = false;
      callback();
    }
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(APP_SETTINGS_CHANGED_EVENT, callback);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(APP_SETTINGS_CHANGED_EVENT, callback);
  };
}

export function updateAppSettings(patch: Partial<AppSettings>): void {
  const current = getSnapshot();
  const next = normalizeAppSettings({ ...current, ...patch });
  const serialized = JSON.stringify(next);

  if (!memoryOnlyOverride && serialized === cachedRawJson) {
    return;
  }

  cachedSnapshot = next;

  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(APP_SETTINGS_STORAGE_KEY, serialized);
    cachedRawJson = serialized;
    memoryOnlyOverride = false;
  } catch {
    memoryOnlyOverride = true;
  }

  window.dispatchEvent(new Event(APP_SETTINGS_CHANGED_EVENT));
}

export function resetAppSettings(): void {
  memoryOnlyOverride = false;
  cachedSnapshot = DEFAULT_APP_SETTINGS;

  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.removeItem(APP_SETTINGS_STORAGE_KEY);
    cachedRawJson = null;
  } catch {
    cachedRawJson = null;
  }

  window.dispatchEvent(new Event(APP_SETTINGS_CHANGED_EVENT));
}

export interface UseAppSettingsResult {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

export function useAppSettings(): UseAppSettingsResult {
  const settings = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  return {
    settings,
    updateSettings: updateAppSettings,
    resetSettings: resetAppSettings,
  };
}
