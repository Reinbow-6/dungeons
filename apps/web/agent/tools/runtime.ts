import type { AdventurePack, GameEvent, GameState, Rng } from "@dungeons/rules";
import { z } from "zod";

import type { StoreRollbackResult } from "@/lib/game/store";

export const AbilityZod = z.enum(["str", "dex", "con", "int", "wis", "cha"]);

export const CheckTargetZod = z.enum([
  "acrobatics",
  "animal_handling",
  "arcana",
  "athletics",
  "deception",
  "history",
  "insight",
  "intimidation",
  "investigation",
  "medicine",
  "nature",
  "perception",
  "performance",
  "persuasion",
  "religion",
  "sleight_of_hand",
  "stealth",
  "survival",
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha",
]);

export const RollModeZod = z.enum(["normal", "advantage", "disadvantage"]);

export const Condition5eZod = z.enum([
  "blinded",
  "charmed",
  "deafened",
  "exhaustion",
  "frightened",
  "grappled",
  "incapacitated",
  "invisible",
  "paralyzed",
  "petrified",
  "poisoned",
  "prone",
  "restrained",
  "stunned",
  "unconscious",
]);

export interface DmToolRuntime {
  campaignId: string;
  sessionId: string;
  guestId: string;
  /** Request id del turno, para logs estructurados de tools. */
  requestId?: string;
  adventurePack?: AdventurePack;
  getState: () => GameState;
  getInitialState: () => GameState;
  getEvents: () => GameEvent[];
  getLogHeadSeq?: () => number;
  commitEvent: (
    event: GameEvent,
    nextState: GameState,
    expectedSeq?: number,
  ) => Promise<void>;
  commitRollback: (
    targetSeq: number,
    reason?: string,
  ) => Promise<StoreRollbackResult>;
  saveMemoryFact?: (fact: {
    category: "npc" | "promise" | "milestone" | "scene" | "item";
    content: string;
    importance: number;
    eventSeq: number;
  }) => Promise<void>;
  rng: Rng;
  createId: () => string;
  now: () => string;
}
