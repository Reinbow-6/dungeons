import {
  CORE_SPELLS_521,
  type Character,
  type CoreSpellSpec,
  type GameEvent,
  type GameState,
} from "@dungeons/rules";
import { getSpell, resolveSpellQuery, type SrdSpell } from "@dungeons/srd";

import type { DeclareCheckToolOutput } from "@/agent/types";

export type VerifiedCheck = {
  result: DeclareCheckToolOutput;
  state: GameState;
  event: GameEvent;
  stateVersion?: number;
};

export const CHECK_STEPS = ["Desafío", "Dados físicos", "Resultado"] as const;

export const SKILL_LABELS: Record<string, string> = {
  acrobatics: "Acrobacias",
  animal_handling: "Trato con animales",
  arcana: "Arcanos",
  athletics: "Atletismo",
  deception: "Engaño",
  history: "Historia",
  insight: "Perspicacia",
  intimidation: "Intimidación",
  investigation: "Investigación",
  medicine: "Medicina",
  nature: "Naturaleza",
  perception: "Percepción",
  performance: "Interpretación",
  persuasion: "Persuasión",
  religion: "Religión",
  sleight_of_hand: "Juego de manos",
  stealth: "Sigilo",
  survival: "Supervivencia",
  str: "Fuerza",
  dex: "Destreza",
  con: "Constitución",
  int: "Inteligencia",
  wis: "Sabiduría",
  cha: "Carisma",
};

export function resolveCardSpell(
  spellId?: string,
  skill?: string,
): { core: CoreSpellSpec | undefined; srd: SrdSpell | undefined } {
  const raw = (spellId ?? skill ?? "").trim();
  if (!raw) return { core: undefined, srd: undefined };
  const norm = raw.toLowerCase().replace(/[\s_]+/g, "-");
  const directCore = CORE_SPELLS_521[norm];
  const directSrd = getSpell(norm);
  if (directCore || directSrd) {
    return { core: directCore, srd: directSrd };
  }
  const queried = resolveSpellQuery(raw);
  if (queried.ok) {
    return {
      core: CORE_SPELLS_521[queried.spell.index],
      srd: queried.spell,
    };
  }
  return { core: undefined, srd: undefined };
}

/**
 * Parses standard dice expressions (`2d6`, `1d8+3`) and multi-ray expressions
 * (`3×(2d6)`, `3x(1d4+1)`) into total dice count, sides, and a clean label.
 */
export function parseDiceSpec(rawExpr: string): {
  count: number;
  sides: number;
  label: string;
} {
  const expr = rawExpr.trim();
  const multiMatch =
    /^\s*(\d+)\s*[×x*]\s*\(\s*(\d+)?\s*d(\d+)(?:\s*[+-]\s*\d+)?\s*\)\s*$/i.exec(
      expr,
    );
  if (multiMatch) {
    const projectiles = Math.max(1, Number(multiMatch[1]));
    const perCount = multiMatch[2] ? Math.max(1, Number(multiMatch[2])) : 1;
    const sides = Math.max(2, Math.min(100, Number(multiMatch[3])));
    const totalCount = Math.max(1, Math.min(40, projectiles * perCount));
    return { count: totalCount, sides, label: `${totalCount}d${sides}` };
  }

  const m = /^\s*(\d+)?\s*d(\d+)/i.exec(expr);
  const count = m && m[1] ? Math.max(1, Math.min(40, Number(m[1]))) : 1;
  const sides = m ? Math.max(2, Math.min(100, Number(m[2]))) : 6;
  return { count, sides, label: `${count}d${sides}` };
}

export function scaleCantripDiceExpr(
  baseDice: string,
  casterLevel: number,
): string {
  const tier =
    casterLevel >= 17 ? 4 : casterLevel >= 11 ? 3 : casterLevel >= 5 ? 2 : 1;
  if (tier === 1) return baseDice;
  const match = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(baseDice.trim());
  if (!match) return baseDice;
  const count = Number(match[1]) * tier;
  return `${count}d${match[2]}${match[3] ?? ""}`;
}

export function addUpcastDiceExpr(
  baseDice: string,
  upcastDicePerLevel: string | undefined,
  extraLevels: number,
): string {
  if (!upcastDicePerLevel || extraLevels <= 0) return baseDice;
  const baseMatch = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(baseDice.trim());
  const upMatch = /^(\d+)d(\d+)$/i.exec(upcastDicePerLevel.trim());
  if (baseMatch && upMatch && baseMatch[2] === upMatch[2]) {
    const totalCount = Number(baseMatch[1]) + Number(upMatch[1]) * extraLevels;
    return `${totalCount}d${baseMatch[2]}${baseMatch[3] ?? ""}`;
  }
  return baseDice;
}

export function findActiveBonusDie(
  actor: Character | null | undefined,
  purpose:
    | "check"
    | "investigate"
    | "save"
    | "attack"
    | "initiative"
    | "damage"
    | "death_save"
    | "spell"
    | "short_rest"
    | undefined,
  spellId?: string,
  skill?: string,
): { label: string; dice: string; maxSides: number } | null {
  if (
    !actor?.activeEffects?.length ||
    purpose === "damage" ||
    purpose === "short_rest"
  ) {
    return null;
  }
  let targetKind: "save" | "attack" | "check" =
    purpose === "save" ? "save" : purpose === "attack" ? "attack" : "check";
  if (purpose === "spell") {
    const { core, srd } = resolveCardSpell(spellId, skill);
    const isSpellAttack = core
      ? core.kind === "attack"
      : Boolean(srd?.attackType);
    if (!isSpellAttack) {
      return null;
    }
    targetKind = "attack";
  }
  for (const eff of actor.activeEffects) {
    for (const mod of eff.modifiers) {
      if (!mod.dice) continue;
      const matches = mod.target === "d20" || mod.target === targetKind;
      if (!matches) continue;
      const m = /^\s*[+-]?\s*\d*d(\d+)\s*$/i.exec(mod.dice);
      const sides = m ? Number(m[1]) : 4;
      return {
        label: eff.labelEs || mod.labelEs,
        dice: mod.dice,
        maxSides: Number.isFinite(sides) && sides >= 2 ? sides : 4,
      };
    }
  }
  return null;
}

export function rollDie(sides: number): number {
  const safeSides = Math.max(2, Math.trunc(sides));
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0]! % safeSides) + 1;
  }
  return Math.floor(Math.random() * safeSides) + 1;
}
