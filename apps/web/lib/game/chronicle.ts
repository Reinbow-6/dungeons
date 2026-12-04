import {
  AGUAS_QUIETAS_PACK,
  getAdventureProgress,
  type AdventurePack,
  type AdventureProgress,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";

import { stripModelControlTokens } from "@/lib/ai/sanitize-output";
import { parsePartyMessage } from "@/lib/game/party-messages";
import type { SessionSummaryItem, StoredMemoryFact } from "@/lib/game/store";
import type { ChatUIMessage } from "@/tools";

export interface ChronicleRouteStep {
  sceneId: string;
  titleEs: string;
  shortLabelEs: string;
  reason?: string;
}

export interface ChronicleDecisionItem {
  id: string;
  kind: "route" | "combat" | "memory";
  label: string;
  detail?: string;
}

export interface ChronicleClueItem {
  id: string;
  sceneTitleEs: string;
  titleEs: string;
  descriptionEs: string;
}

export interface ChroniclePartyMemberStatus {
  id: string;
  name: string;
  playerName?: string;
  species: string;
  className: string;
  level: number;
  hpCurrent: number;
  hpMax: number;
  status: "vivo" | "estable" | "moribundo" | "muerto";
}

export interface ChronicleStats {
  scenesVisited: number;
  combatsCount: number;
  checksResolved: number;
  checksSucceeded: number;
  spellsCast: number;
  restsTaken: number;
}

export interface CampaignEpilogueSummary {
  progress: AdventureProgress;
  route: ChronicleRouteStep[];
  keyDecisions: ChronicleDecisionItem[];
  discoveredClues: ChronicleClueItem[];
  partyStatus: ChroniclePartyMemberStatus[];
  stats: ChronicleStats;
}

function readString(
  obj: Record<string, unknown>,
  key: string,
): string | undefined {
  const val = obj[key];
  return typeof val === "string" && val.trim().length > 0
    ? val.trim()
    : undefined;
}

function resolveSceneLabels(
  sceneId: string,
  state: GameState,
  pack: AdventurePack,
): { titleEs: string; shortLabelEs: string } {
  const scene = state.scenes[sceneId] ?? pack.scenes[sceneId];
  const titleEs = scene?.titleEs ?? sceneId;
  const shortLabelEs = scene?.shortLabelEs ?? titleEs;
  return { titleEs, shortLabelEs };
}

function formatDispositionEs(disposition: string | undefined): string {
  if (disposition === "ally") return "Aliado";
  if (disposition === "neutral") return "Neutral";
  return "Enemigo";
}

function formatCombatOutcomeEs(outcome: string | undefined): string {
  if (outcome === "victory") return "Victoria";
  if (outcome === "fled") return "Retirada";
  if (outcome === "truce") return "Tregua";
  return "Finalizado";
}

export function buildCampaignEpilogueSummary(input: {
  state: GameState;
  adventurePack?: AdventurePack | null;
  events?: readonly GameEvent[];
  memoryFacts?: readonly StoredMemoryFact[];
}): CampaignEpilogueSummary {
  const { state, events = [], memoryFacts = [] } = input;
  const pack = input.adventurePack ?? AGUAS_QUIETAS_PACK;
  const progress = getAdventureProgress(state, pack);

  const activeEvents = events
    .filter((e) => e.revertedByEventId === null && e.type !== "ROLLBACK")
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const activeFacts = memoryFacts.filter((f) => f.revertedBySeq === null);

  const route: ChronicleRouteStep[] = [];
  const pushRouteStep = (sceneId: string, reason?: string) => {
    const prev = route.at(-1);
    if (prev && prev.sceneId === sceneId) return;
    const labels = resolveSceneLabels(sceneId, state, pack);
    route.push({
      sceneId,
      titleEs: labels.titleEs,
      shortLabelEs: labels.shortLabelEs,
      ...(reason ? { reason } : {}),
    });
  };

  pushRouteStep(pack.initialSceneId);

  const keyDecisions: ChronicleDecisionItem[] = [];
  const seenLabels = new Set<string>();
  const pushDecision = (item: ChronicleDecisionItem) => {
    const key = `${item.kind}:${item.label}`;
    if (seenLabels.has(key)) return;
    seenLabels.add(key);
    keyDecisions.push(item);
  };

  let startedCount = 0;
  let endedCount = 0;
  let checksResolved = 0;
  let checksSucceeded = 0;
  let spellsCast = 0;
  let restsTaken = 0;

  for (const ev of activeEvents) {
    const payload = (ev.payload ?? {}) as Record<string, unknown>;

    switch (ev.type) {
      case "SCENE_TRANSITION": {
        const toSceneId =
          readString(payload, "toSceneId") ?? ev.stateDelta?.sceneId;
        const reason = readString(payload, "reason");
        if (toSceneId) {
          pushRouteStep(toSceneId, reason);
          if (reason) {
            const labels = resolveSceneLabels(toSceneId, state, pack);
            pushDecision({
              id: ev.id,
              kind: "route",
              label: labels.titleEs,
              detail: reason,
            });
          }
        }
        break;
      }

      case "COMBAT_STARTED":
        startedCount += 1;
        break;

      case "COMBAT_DISPOSITION_CHANGED": {
        const combatantName =
          readString(payload, "combatantName") ?? "Combatiente";
        const dispositionEs = formatDispositionEs(
          readString(payload, "disposition"),
        );
        const reasonEs = readString(payload, "reasonEs");
        pushDecision({
          id: ev.id,
          kind: "combat",
          label: `${combatantName} → ${dispositionEs}`,
          ...(reasonEs ? { detail: reasonEs } : {}),
        });
        break;
      }

      case "COMBAT_ENDED": {
        endedCount += 1;
        const sceneId = readString(payload, "sceneId") ?? state.sceneId;
        const sceneTitle = resolveSceneLabels(sceneId, state, pack).shortLabelEs;
        const outcomeEs = formatCombatOutcomeEs(readString(payload, "outcome"));
        const reason = readString(payload, "reason");
        const rounds =
          typeof payload.roundsElapsed === "number"
            ? `${payload.roundsElapsed} ronda${payload.roundsElapsed === 1 ? "" : "s"}`
            : undefined;
        pushDecision({
          id: ev.id,
          kind: "combat",
          label: `Combate en ${sceneTitle}: ${outcomeEs}`,
          ...(reason ?? rounds ? { detail: reason ?? rounds } : {}),
        });
        break;
      }

      case "CHECK_RESOLVED":
      case "SAVE_RESOLVED":
        checksResolved += 1;
        if (payload.success === true) checksSucceeded += 1;
        break;

      case "CLUES_UNLOCKED": {
        checksResolved += 1;
        const newly = Array.isArray(payload.newlyUnlockedIds)
          ? payload.newlyUnlockedIds
          : [];
        if (newly.length > 0) checksSucceeded += 1;
        break;
      }

      case "SPELL_CAST":
        spellsCast += 1;
        break;

      case "REST_TAKEN":
        restsTaken += 1;
        break;
    }
  }

  pushRouteStep(state.sceneId);

  const prioritizedFacts = activeFacts.filter(
    (f) =>
      f.category === "promise" ||
      f.category === "milestone" ||
      f.importance >= 4,
  );
  const selectedFacts =
    prioritizedFacts.length > 0
      ? prioritizedFacts
      : activeFacts
          .slice()
          .sort((a, b) => b.importance - a.importance || b.eventSeq - a.eventSeq)
          .slice(0, 4);

  for (const fact of selectedFacts) {
    const content = fact.content.trim();
    if (!content) continue;
    pushDecision({
      id: fact.id,
      kind: "memory",
      label: content,
    });
  }

  const discoveredSet = new Set(progress.discoveredClueIds);
  const discoveredClues: ChronicleClueItem[] = [];
  for (const scene of Object.values(state.scenes)) {
    for (const clue of scene.clues) {
      if (discoveredSet.has(clue.id)) {
        discoveredClues.push({
          id: clue.id,
          sceneTitleEs: scene.titleEs,
          titleEs: clue.titleEs,
          descriptionEs: clue.descriptionEs,
        });
      }
    }
  }

  const partyStatus: ChroniclePartyMemberStatus[] = Object.values(
    state.characters,
  ).map((char) => {
    let status: ChroniclePartyMemberStatus["status"] = "vivo";
    if (char.hp.current <= 0) {
      if ((char.deathSaves?.failures ?? 0) >= 3) {
        status = "muerto";
      } else if (char.deathSaves?.stable) {
        status = "estable";
      } else {
        status = "moribundo";
      }
    }
    return {
      id: char.id,
      name: char.name,
      ...(char.playerName ? { playerName: char.playerName } : {}),
      species: char.species,
      className: char.className,
      level: char.level,
      hpCurrent: char.hp.current,
      hpMax: char.hp.max,
      status,
    };
  });

  const scenesVisited = new Set(route.map((step) => step.sceneId)).size;

  return {
    progress,
    route,
    keyDecisions,
    discoveredClues,
    partyStatus,
    stats: {
      scenesVisited,
      combatsCount: Math.max(startedCount, endedCount),
      checksResolved,
      checksSucceeded,
      spellsCast,
      restsTaken,
    },
  };
}

export function buildChronicleFilename(
  title: string,
  date: Date = new Date(),
): string {
  const slug =
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48)
      .replace(/-+$/g, "") || "campana";
  const dateStr = date.toISOString().slice(0, 10);
  return `cronica-${slug}-${dateStr}.md`;
}

function getActorDisplayName(
  actorId: string,
  state: GameState,
): string {
  return state.characters[actorId]?.name ?? actorId;
}

function formatChronicleMessage(
  msg: ChatUIMessage,
  state: GameState,
): string | null {
  if (msg.role === "system") return null;

  if (msg.role === "user") {
    const rawText = msg.parts
      .filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text")
      .map((p) => p.text)
      .join("\n");
    if (!rawText.trim()) return null;

    const parsed = parsePartyMessage(rawText);
    if (parsed.kind === "round") {
      return parsed.entries
        .map(
          (entry) =>
            `**${getActorDisplayName(entry.actorId, state)}:** ${entry.text}`,
        )
        .join("\n\n");
    }
    if (parsed.kind === "single") {
      return `**${getActorDisplayName(parsed.actorId, state)}:** ${parsed.text}`;
    }
    return `**Jugador:** ${parsed.text.trim()}`;
  }

  let sceneHeading: string | null = null;
  const textChunks: string[] = [];

  for (const part of msg.parts) {
    if (
      part.type === "tool-transition_scene" &&
      part.state === "output-available" &&
      part.output.ok &&
      part.output.titleEs
    ) {
      sceneHeading = `### ${part.output.titleEs}`;
    } else if (part.type === "text") {
      const trimmed = stripModelControlTokens(part.text).trim();
      if (trimmed) {
        textChunks.push(trimmed);
      }
    }
  }

  if (!sceneHeading && textChunks.length === 0) return null;

  const blocks = [...(sceneHeading ? [sceneHeading] : []), ...textChunks];
  return blocks.join("\n\n");
}

const PARTY_STATUS_LABELS: Record<
  Exclude<ChroniclePartyMemberStatus["status"], "vivo">,
  string
> = {
  estable: "ESTABLE · INCONSCIENTE",
  moribundo: "MORIBUNDO",
  muerto: "MUERTO",
};

export function buildChronicleMarkdown(input: {
  title?: string | null;
  state: GameState;
  adventurePack?: AdventurePack | null;
  events?: readonly GameEvent[];
  messages?: readonly ChatUIMessage[];
  sessionSummaries?: readonly SessionSummaryItem[];
  memoryFacts?: readonly StoredMemoryFact[];
  sessionNumber?: number;
  exportedAt?: Date;
}): string {
  const {
    state,
    events = [],
    messages = [],
    sessionSummaries = [],
    memoryFacts = [],
    sessionNumber = 1,
    exportedAt = new Date(),
  } = input;
  const pack = input.adventurePack ?? AGUAS_QUIETAS_PACK;
  const summary = buildCampaignEpilogueSummary({
    state,
    adventurePack: pack,
    events,
    memoryFacts,
  });
  const { progress, route, keyDecisions, discoveredClues, partyStatus, stats } =
    summary;

  const headingTitle = input.title?.trim() || pack.titleEs;
  const currentSceneTitle = resolveSceneLabels(
    state.sceneId,
    state,
    pack,
  ).titleEs;

  const lines: string[] = [];
  lines.push(`# Crónica: ${headingTitle}`);
  if (headingTitle !== pack.titleEs) {
    lines.push("", `> *${pack.titleEs}*`);
  }

  lines.push("");
  lines.push(`- **Fecha:** ${exportedAt.toISOString().slice(0, 10)}`);
  lines.push(
    `- **Estado:** ${progress.completed ? "Completada" : `En curso — ${currentSceneTitle}`}`,
  );
  lines.push(`- **Reglas:** ${state.ruleset}`);
  lines.push(`- **Sesión:** #${sessionNumber}`);
  lines.push(
    `- **Pistas:** ${progress.discoveredCount}/${progress.totalClues}`,
  );
  lines.push(`- **Combates:** ${stats.combatsCount}`);
  lines.push(`- **Pruebas:** ${stats.checksResolved}`);

  if (partyStatus.length > 0) {
    lines.push("", "## Grupo de aventureros", "");
    for (const member of partyStatus) {
      const playerTag = member.playerName ? ` (${member.playerName})` : "";
      const statusTag =
        member.status !== "vivo"
          ? ` — ${PARTY_STATUS_LABELS[member.status]}`
          : "";
      lines.push(
        `- **${member.name}**${playerTag} — ${member.species} · ${member.className} Nv. ${member.level} · PG ${member.hpCurrent}/${member.hpMax}${statusTag}`,
      );
    }
  }

  if (progress.completed) {
    const standardEnding = progress.endings.find((e) => e.isStandard);
    const altEndings = progress.unlockedAlternativeEndings;
    if (standardEnding || altEndings.length > 0) {
      lines.push("", "## Desenlace");
      if (standardEnding) {
        lines.push("", `### ${standardEnding.titleEs}`, "", standardEnding.summaryEs);
      }
      for (const ending of altEndings) {
        lines.push(
          "",
          `### Final secreto: ${ending.titleEs}`,
          "",
          ending.summaryEs,
        );
      }
    }
  }

  if (route.length > 0 || keyDecisions.length > 0) {
    lines.push("", "## Ruta y decisiones clave", "");
    if (route.length > 0) {
      lines.push(route.map((step) => step.shortLabelEs).join(" → "));
    }
    if (keyDecisions.length > 0) {
      if (route.length > 0) lines.push("");
      for (const item of keyDecisions) {
        lines.push(
          item.detail
            ? `- **${item.label}:** ${item.detail}`
            : `- ${item.label}`,
        );
      }
    }
  }

  if (discoveredClues.length > 0) {
    lines.push("", "## Pistas descubiertas", "");
    for (const clue of discoveredClues) {
      lines.push(
        `- **${clue.titleEs}** *(${clue.sceneTitleEs})*: ${clue.descriptionEs}`,
      );
    }
  }

  const closedRecaps = sessionSummaries.filter(
    (s) => s.summary.trim().length > 0,
  );
  if (closedRecaps.length > 0) {
    lines.push("", "## Resúmenes de sesiones", "");
    for (const recap of closedRecaps) {
      lines.push(
        `- **Sesión #${recap.sessionNumber}:** ${recap.summary.trim()}`,
      );
    }
  }

  const formattedMessages = messages
    .map((m) => formatChronicleMessage(m, state))
    .filter((entry): entry is string => entry !== null);
  if (formattedMessages.length > 0) {
    lines.push("", "## Relato de la campaña", "");
    lines.push(formattedMessages.join("\n\n"));
  }

  return `${lines.join("\n")}\n`;
}
