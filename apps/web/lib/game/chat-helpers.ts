import type { AdventurePack, GameEvent, GameState } from "@dungeons/rules";

import type { DeclareCheckToolOutput } from "@/agent/types";
import type { RoomState } from "@/lib/game/permissions";
import type { CharacterPresetInfo } from "@/lib/game/presets";
import type { SessionSummaryItem, StoredMemoryFact } from "@/lib/game/store";
import type { ChatUIMessage } from "@/tools";

export interface PausedQueueDraft {
  id: string;
  actorId: string;
  text: string;
  displayName?: string | null;
  isMine?: boolean;
}

export interface CampaignApiPayload {
  campaignId: string | null;
  sessionId: string | null;
  sessionNumber?: number;
  title?: string | null;
  adventureId?: string | null;
  adventurePack?: AdventurePack | null;
  ruleset?: "5e-lite" | "5e-full";
  engine?: "v1" | "v2";
  worldSummary?: string;
  state: GameState | null;
  events: GameEvent[];
  messages: Array<{
    id: string;
    role: "user" | "assistant" | "system";
    parts: ChatUIMessage["parts"];
    eventSeq?: number | null;
  }>;
  sessionSummaries?: SessionSummaryItem[];
  memoryFacts?: StoredMemoryFact[];
  room?: RoomState | null;
  presets: CharacterPresetInfo[];
}

export function extractAssistantSpeechText(
  message: ChatUIMessage | undefined,
): string {
  if (!message || message.role !== "assistant") {
    return "";
  }
  const chunks: string[] = [];
  let pending = "";
  for (const part of message.parts) {
    if (part.type === "text") {
      pending += part.text;
    } else if (part.type !== "source-url") {
      if (pending.trim()) {
        chunks.push(pending.trim());
      }
      pending = "";
    }
  }
  if (pending.trim()) {
    chunks.push(pending.trim());
  }
  return chunks.join("\n\n");
}

export function extractMaxSeqFromParts(
  parts: readonly ChatUIMessage["parts"][number][],
): number | null {
  let maxSeq: number | null = null;
  for (const part of parts) {
    if (
      typeof part.type === "string" &&
      part.type.startsWith("tool-") &&
      "state" in part &&
      part.state === "output-available" &&
      "output" in part &&
      part.output &&
      typeof part.output === "object" &&
      "seq" in part.output &&
      typeof part.output.seq === "number" &&
      Number.isInteger(part.output.seq) &&
      part.output.seq >= 0
    ) {
      maxSeq = maxSeq === null ? part.output.seq : Math.max(maxSeq, part.output.seq);
    }
  }
  return maxSeq;
}

export function buildSeqMapFromApiMessages(
  apiMessages: CampaignApiPayload["messages"],
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const msg of apiMessages) {
    if (typeof msg.eventSeq === "number" && Number.isInteger(msg.eventSeq)) {
      next[msg.id] = msg.eventSeq;
    } else if (msg.role === "assistant") {
      const partSeq = extractMaxSeqFromParts(msg.parts);
      if (partSeq !== null) {
        next[msg.id] = partSeq;
      }
    }
  }
  return next;
}

const SIDEBAR_PREFS_STORAGE_KEY = "dungeons:sidebar-prefs:v1";
const SIDEBAR_PREFS_CHANGED_EVENT = "dungeons:sidebar-prefs-changed";

export type WorkspaceSurface = "ficha" | "diario" | "registro" | "tablero";

export const RIGHT_SIDEBAR_MIN_WIDTH = 320;
export const RIGHT_SIDEBAR_MAX_WIDTH = 720;

export function clampRightSidebarWidth(
  width: number,
  viewportWidth?: number,
): number {
  const dynamicMax =
    typeof viewportWidth === "number" && Number.isFinite(viewportWidth)
      ? Math.max(
          RIGHT_SIDEBAR_MIN_WIDTH,
          Math.min(RIGHT_SIDEBAR_MAX_WIDTH, Math.floor(viewportWidth - 360)),
        )
      : RIGHT_SIDEBAR_MAX_WIDTH;
  if (!Number.isFinite(width)) {
    return RIGHT_SIDEBAR_MIN_WIDTH;
  }
  return Math.round(
    Math.min(dynamicMax, Math.max(RIGHT_SIDEBAR_MIN_WIDTH, width)),
  );
}

export interface SidebarPrefs {
  hudOpen: boolean;
  leftNavCollapsed: boolean;
  rightSurface: WorkspaceSurface | null;
  rightWidth: number | null;
}

const DEFAULT_SIDEBAR_PREFS: SidebarPrefs = Object.freeze({
  hudOpen: false,
  leftNavCollapsed: false,
  rightSurface: "ficha",
  rightWidth: null,
});

let cachedSidebarRaw: string | null | undefined = undefined;
let cachedSidebarPrefs: SidebarPrefs = DEFAULT_SIDEBAR_PREFS;
let sidebarMemoryOverride = false;

export function getSidebarServerSnapshot(): SidebarPrefs {
  return DEFAULT_SIDEBAR_PREFS;
}

function normalizeSidebarPrefs(raw: unknown): SidebarPrefs {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_SIDEBAR_PREFS;
  }
  const obj = raw as Record<string, unknown>;
  const hudOpen = typeof obj.hudOpen === "boolean" ? obj.hudOpen : false;
  const leftNavCollapsed =
    typeof obj.leftNavCollapsed === "boolean" ? obj.leftNavCollapsed : false;
  const rightSurface: WorkspaceSurface | null =
    obj.rightSurface === "ficha" ||
    obj.rightSurface === "diario" ||
    obj.rightSurface === "registro" ||
    obj.rightSurface === "tablero"
      ? obj.rightSurface
      : obj.rightSurface === null
        ? null
        : "ficha";
  const rightWidth =
    typeof obj.rightWidth === "number" && Number.isFinite(obj.rightWidth)
      ? clampRightSidebarWidth(obj.rightWidth)
      : null;
  return {
    hudOpen,
    leftNavCollapsed,
    rightSurface,
    rightWidth,
  };
}

export function getSidebarSnapshot(): SidebarPrefs {
  if (typeof window === "undefined") {
    return DEFAULT_SIDEBAR_PREFS;
  }
  if (sidebarMemoryOverride) {
    return cachedSidebarPrefs;
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SIDEBAR_PREFS_STORAGE_KEY);
  } catch {
    return cachedSidebarPrefs;
  }

  if (raw === cachedSidebarRaw) {
    return cachedSidebarPrefs;
  }

  cachedSidebarRaw = raw;
  if (!raw) {
    cachedSidebarPrefs = DEFAULT_SIDEBAR_PREFS;
    return cachedSidebarPrefs;
  }

  try {
    cachedSidebarPrefs = normalizeSidebarPrefs(JSON.parse(raw));
  } catch {
    cachedSidebarPrefs = DEFAULT_SIDEBAR_PREFS;
  }
  return cachedSidebarPrefs;
}

export function subscribeSidebarPrefs(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_PREFS_STORAGE_KEY) {
      sidebarMemoryOverride = false;
      callback();
    }
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(SIDEBAR_PREFS_CHANGED_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SIDEBAR_PREFS_CHANGED_EVENT, callback);
  };
}

export function writeSidebarPrefs(
  updater: (prev: SidebarPrefs) => SidebarPrefs,
): void {
  const prev = getSidebarSnapshot();
  const next = normalizeSidebarPrefs(updater(prev));
  const serialized = JSON.stringify(next);

  if (!sidebarMemoryOverride && serialized === cachedSidebarRaw) {
    return;
  }

  cachedSidebarPrefs = next;
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(SIDEBAR_PREFS_STORAGE_KEY, serialized);
    cachedSidebarRaw = serialized;
    sidebarMemoryOverride = false;
  } catch {
    sidebarMemoryOverride = true;
  }

  window.dispatchEvent(new Event(SIDEBAR_PREFS_CHANGED_EVENT));
}

export type DeclareCheckPurpose = NonNullable<DeclareCheckToolOutput["purpose"]>;

const VALID_DECLARE_CHECK_PURPOSES = new Set<string>([
  "check",
  "investigate",
  "save",
  "attack",
  "initiative",
  "damage",
  "death_save",
  "spell",
  "short_rest",
]);

export function normalizeDeclareCheckPurpose(
  value: unknown,
): DeclareCheckPurpose | undefined {
  return typeof value === "string" && VALID_DECLARE_CHECK_PURPOSES.has(value)
    ? (value as DeclareCheckPurpose)
    : undefined;
}

export type DeclareCheckCancelReason =
  | "cancelled"
  | "timeout"
  | "aborted_on_error";

export function buildCancelledDeclareCheckOutput(params: {
  checkId: string;
  skill?: string;
  dc?: number;
  purpose?:
    | "check"
    | "investigate"
    | "save"
    | "attack"
    | "initiative"
    | "damage"
    | "death_save"
    | "spell"
    | "short_rest";
  reason: DeclareCheckCancelReason;
  messageEs?: string;
}): DeclareCheckToolOutput {
  const { checkId, skill = "check", dc = 0, purpose, reason, messageEs } = params;
  const code =
    reason === "timeout"
      ? "TIMEOUT"
      : reason === "aborted_on_error"
        ? "ABORTED_ON_TOOL_ERROR"
        : "CANCELLED";
  const defaultMsg =
    reason === "timeout"
      ? "El pedido de tirada física venció tras 2 minutos sin respuesta."
      : reason === "aborted_on_error"
        ? "Pedido de tirada descartado porque una resolución previa falló."
        : "Tirada física cancelada por el jugador.";
  return {
    ok: false,
    code,
    cancelled: true,
    cancelReason: reason,
    messageEs: messageEs ?? defaultMsg,
    ...(purpose ? { purpose } : {}),
    checkId,
    skill,
    dc,
    declaredTotal: 0,
    dieResults: [],
    naturalRoll: 0,
    expectedModifier: 0,
    success: false,
    margin: 0,
  };
}

export function hasFailedResolutionInParts(
  parts: readonly { type?: unknown; state?: unknown; output?: unknown }[],
): boolean {
  return parts.some((part) => {
    if (
      typeof part.type !== "string" ||
      !part.type.startsWith("tool-") ||
      part.type === "tool-declare_check" ||
      part.state !== "output-available" ||
      !part.output ||
      typeof part.output !== "object"
    ) {
      return false;
    }
    const out = part.output as { ok?: unknown; code?: unknown };
    if (out.code === "WRONG_MODE") {
      return false;
    }
    return out.ok === false;
  });
}

export function shouldAutoSendInteractiveTurn(
  messages: readonly ChatUIMessage[],
): boolean {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") {
    return false;
  }

  const hasPendingInteractiveTool = last.parts.some(
    (part) =>
      (part.type === "tool-declare_check" || part.type === "tool-ask_user") &&
      (part.state === "input-streaming" || part.state === "input-available"),
  );
  if (hasPendingInteractiveTool) {
    return false;
  }

  let lastStepStart = -1;
  for (let i = last.parts.length - 1; i >= 0; i -= 1) {
    if (last.parts[i]?.type === "step-start") {
      lastStepStart = i;
      break;
    }
  }
  const lastStepParts =
    lastStepStart >= 0 ? last.parts.slice(lastStepStart + 1) : last.parts;

  const hasCancelledDeclareCheck = lastStepParts.some(
    (part) =>
      part.type === "tool-declare_check" &&
      part.state === "output-available" &&
      Boolean(part.output?.cancelled),
  );
  if (hasCancelledDeclareCheck) {
    return false;
  }

  if (lastStepParts.some((part) => part.type === "tool-suggest_actions")) {
    return false;
  }

  return lastStepParts.some(
    (part) =>
      (part.type === "tool-declare_check" &&
        part.state === "output-available" &&
        !part.output?.cancelled) ||
      (part.type === "tool-ask_user" && part.state === "output-available"),
  );
}

export function formatInlineSpellMarkdown(spellName: string): string {
  const clean = spellName.trim().replace(/`/g, "'");
  return clean ? `\`${clean}\`` : "";
}

export function insertDraftSnippet(
  current: string,
  snippet: string,
  selection?: { start: number; end: number },
): { text: string; caret: number } {
  const clean = snippet.trim();
  if (!clean) {
    const pos = selection?.end ?? current.length;
    return { text: current, caret: pos };
  }

  const rawStart = selection?.start ?? current.length;
  const rawEnd = selection?.end ?? current.length;
  const start = Math.max(0, Math.min(current.length, rawStart));
  const end = Math.max(start, Math.min(current.length, rawEnd));
  const before = current.slice(0, start);
  const after = current.slice(end);
  const prefix = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const suffix = after.length === 0 || !/^\s/.test(after) ? " " : "";
  const inserted = `${prefix}${clean}${suffix}`;

  return {
    text: `${before}${inserted}${after}`,
    caret: before.length + inserted.length,
  };
}

export function removeTrailingDraftToken(
  current: string,
  token: string,
): string {
  const clean = token.trim();
  if (!clean) return current;
  const trimmed = current.replace(/\s+$/, "");
  if (!trimmed.endsWith(clean)) return current;
  const before = trimmed.slice(0, trimmed.length - clean.length);
  if (before.length > 0 && !/\s$/.test(before)) return current;
  return before;
}

