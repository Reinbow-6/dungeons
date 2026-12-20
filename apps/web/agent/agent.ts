import { readFileSync } from "node:fs";
import path from "node:path";
import {
  AGUAS_QUIETAS_PACK,
  canCharacterLevelUp,
  computeMacroStoryArc,
  computePacingMetrics,
  computeTensionMeter,
  deriveTurnContext,
  getAdventureProgress,
  getCheckModifier,
  getConditionPenalty,
  getEffectiveAc,
  getNpcAffinityLabelEs,
  getSpellcastingStats,
  getXpForNextLevel,
  isNpcPresentInCurrentScene,
  selectActiveNpcMinds,
  selectLorebookEntries,
  selectMentionActivatedMemories,
  SUBCLASS_SPECS,
  summarizeBoardForPrompt,
  type AdventurePack,
  type GameEvent,
  type GameState,
  type LorebookSelectionResult,
  type Skill,
} from "@dungeons/rules";
import { getSpell, spellDisplayName } from "@dungeons/srd";

import { createApplyConditionTool } from "@/agent/tools/apply-condition";
import { createAwardXpTool } from "@/agent/tools/award-xp";
import { createCastSpellTool } from "@/agent/tools/cast-spell";
import { createCombatActionTool } from "@/agent/tools/combat-action";
import { createCombatAttackTool } from "@/agent/tools/combat-attack";
import { createCombatDispositionTool } from "@/agent/tools/combat-disposition";
import { createCombatEndTool } from "@/agent/tools/combat-end";
import { createCombatNextTurnTool } from "@/agent/tools/combat-next-turn";
import { createCombatStartTool } from "@/agent/tools/combat-start";
import { createDeathSaveTool } from "@/agent/tools/death-save";
import { declareCheckTool } from "@/agent/tools/declare-check";
import { createEconomyTransactionTool } from "@/agent/tools/economy-transaction";
import { createHealTool } from "@/agent/tools/heal";
import { createInventoryTool } from "@/agent/tools/inventory";
import { createInvestigateTool } from "@/agent/tools/investigate";
import { createLookupRulesTool } from "@/agent/tools/lookup-rules";
import { createMoveCombatantTool } from "@/agent/tools/move-combatant";
import { createRememberFactTool } from "@/agent/tools/remember-fact";
import { createResolveCheckTool } from "@/agent/tools/resolve-check";
import { createResolveSaveTool } from "@/agent/tools/resolve-save";
import { createRollbackTool } from "@/agent/tools/rollback-to-event";
import type { DmToolRuntime } from "@/agent/tools/runtime";
import { createSuggestActionsTool } from "@/agent/tools/suggest-actions";
import { createTakeRestTool } from "@/agent/tools/take-rest";
import { createTransitionSceneTool } from "@/agent/tools/transition-scene";
import { createUpdateNpcTool } from "@/agent/tools/update-npc";
import { createUseFeatureTool } from "@/agent/tools/use-feature";
import { sanitizeUntrustedText } from "@/lib/ai/prompt-safety";
import type { SessionSummaryItem, StoredMemoryFact } from "@/lib/game/store";
import { askUser } from "@/tools/ask_user";

export * from "@/agent/types";
export type { DmToolRuntime } from "@/agent/tools/runtime";

export interface DmMemoryPromptContext {
  sessionNumber?: number;
  worldSummary?: string;
  sessionSummaries?: readonly SessionSummaryItem[];
  memoryFacts?: readonly StoredMemoryFact[];
  olderTurnsDigest?: string;
  latestUserText?: string;
  recentConversationTexts?: readonly string[];
  activeActorId?: string;
}

export interface DmPromptLayers {
  staticSystemPrompt: string;
  dynamicTurnContext: string;
  lorebook: LorebookSelectionResult;
}

const KEY_SKILLS: Skill[] = [
  "perception",
  "investigation",
  "stealth",
  "persuasion",
  "deception",
  "intimidation",
  "insight",
  "athletics",
  "survival",
];

const FALLBACK_INSTRUCTIONS =
  "Sos el Dungeon Master de una partida D&D 5e (SRD 5.2.1) en español. El motor decide mediante tools; vos narrás el mundo y respetás el modo híbrido cuando rollAuthority es player-declared.";

let cachedInstructionsMarkdown: string | null = null;

function loadInstructionsMarkdown(): string {
  if (
    cachedInstructionsMarkdown !== null &&
    process.env.NODE_ENV !== "development"
  ) {
    return cachedInstructionsMarkdown;
  }
  try {
    const filePath = path.join(process.cwd(), "agent", "instructions.md");
    const content = readFileSync(filePath, "utf8").trim();
    if (content.length > 0) {
      cachedInstructionsMarkdown = content;
      return content;
    }
  } catch {
    // Fallback if instructions.md is unavailable in a test cwd
  }
  return FALLBACK_INSTRUCTIONS;
}

export function buildDmStaticSystemPrompt(
  state?: Pick<GameState, "ruleset" | "characters">,
  adventurePack?: AdventurePack,
): string {
  const base = loadInstructionsMarkdown();
  if (!state) {
    return base;
  }

  const pack = adventurePack ?? AGUAS_QUIETAS_PACK;
  const orderedChars = Object.values(state.characters).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const partySize = orderedChars.length;

  const rosterLines = orderedChars.map((char) => {
    const safeName = sanitizeUntrustedText(char.name, 80);
    const safePlayer = char.playerName
      ? ` · Jugador: ${sanitizeUntrustedText(char.playerName, 40)}`
      : "";
    const abilitiesText = `FUE ${char.abilities.str}, DES ${char.abilities.dex}, CON ${char.abilities.con}, INT ${char.abilities.int}, SAB ${char.abilities.wis}, CAR ${char.abilities.cha}`;
    return `- **${safeName}** (\`${char.id}\`, ${char.species}, ${char.className}${safePlayer}) — Atributos base: ${abilitiesText}`;
  });

  const staticScalingRule = `Ajustar encuentros según nivel promedio y PG actuales del grupo: en nivel 1–2 tope ${Math.min(partySize + 1, 4)} enemigos simultáneos CR ≤ 1/2 (o 1 jefe CR 1 con 1–2 esbirros CR ≤ 1/4) y PROHIBIDO inflar PG de jefes; en nivel 3–4 oleadas CR ≤ 1; en nivel 5+ economía de acciones sin superar 2× el grupo vivo. Si el grupo está bajo 50% PG o con caídos, moderá enemigos o abrí retirada/negociación.`;

  const multiplayerGuidance =
    partySize > 1
      ? `\n### Mesa multijugador local (${partySize} jugadores)
- **Acciones individuales y escenas en pausa (\`[Escena grupal]\`):** si el mensaje del jugador contiene \`[Acción de <PJ> (actorId: ...)]\` o \`[Escena grupal — acciones acumuladas en mesa]\`, resolvé **todas** las acciones declaradas en una respuesta cohesiva usando exactamente el \`actorId\` correspondiente de cada personaje.
- **Tiradas grupales:** cuando intente algo todo el grupo (p. ej. Sigilo o Percepción grupal), en D&D 5e hay éxito grupal si al menos la mitad supera la CD; en modo Digital llamá \`resolve_check\` para cada PJ vivo participante y en modo Híbrido llamá a TODOS los \`declare_check\` necesarios en el mismo paso (uno por PJ participante con su \`actorId\`) y esperá todos los resultados antes de narrar.
- **Descansos en grupo:** si el grupo descansa junto, llamá a \`take_rest\` con \`applyToParty: true\`.
- **Escalado dinámico de encuentros:** ${staticScalingRule}`
      : `\n### Escalado dinámico de encuentros
- ${staticScalingRule}`;

  const bestiaryLines =
    pack.bestiary.length > 0
      ? pack.bestiary.map(
          (c) => `- \`${c.id}\` (${c.nameEs}): CR ${c.cr} · CA ${c.ac} · PG ${c.hp}`,
        )
      : ["- (Sin criaturas predefinidas en este módulo)"];

  return `${base}

---

## Tono y campaña (${pack.titleEs})
- **Mundo:** ${pack.worldSummaryEs}
- **Tono:** ${pack.tonePromptEs}

### Bestiario de la campaña (${pack.bestiary.length})
${bestiaryLines.join("\n")}

---

## Contexto estructural de la campaña
- **Ruleset:** \`${state.ruleset}\` | **Tamaño de mesa:** ${partySize} ${partySize === 1 ? "jugador" : "jugadores"}
${rosterLines.join("\n")}${multiplayerGuidance}`;
}

export function buildDmDynamicTurnContext(
  state: GameState,
  events: readonly GameEvent[],
  memoryContext?: DmMemoryPromptContext,
  adventurePack?: AdventurePack,
): { dynamicTurnContext: string; lorebook: LorebookSelectionResult } {
  const currentScene = state.scenes[state.sceneId];
  const unlockedIds = state.unlockedClues[state.sceneId] ?? [];
  const unlockedSet = new Set(unlockedIds);

  const visitedSceneIds = new Set<string>([state.sceneId]);
  for (const ev of events) {
    if (ev.revertedByEventId !== null || ev.type !== "SCENE_TRANSITION") continue;
    const payload = ev.payload as { fromSceneId?: unknown; toSceneId?: unknown } | null;
    if (typeof payload?.fromSceneId === "string") visitedSceneIds.add(payload.fromSceneId);
    if (typeof payload?.toSceneId === "string") visitedSceneIds.add(payload.toSceneId);
  }

  const allowedTransitionsText =
    currentScene && currentScene.allowedTransitions.length > 0
      ? currentScene.allowedTransitions
          .map((id) => {
            const target = state.scenes[id];
            const visitedTag = visitedSceneIds.has(id)
              ? " [YA VISITADA]"
              : " [SIN EXPLORAR]";
            return `- \`${id}\`: ${target?.titleEs ?? id}${visitedTag}`;
          })
          .join("\n")
      : "- (Sin transiciones salientes: fin de acto)";

  const pacing = computePacingMetrics(state, events);
  const cluesHeaderNote = pacing.allSceneCluesDiscovered
    ? "\n- **[PISTAS COMPLETAS EN ESTA ESCENA — NO PEDIR MÁS INVESTIGATE/PERCEPCIÓN]**"
    : "";

  const cluesText =
    currentScene && currentScene.clues.length > 0
      ? `${currentScene.clues
          .map((clue) =>
            unlockedSet.has(clue.id)
              ? `- [DESBLOQUEADA CD ${clue.dc}] ${clue.titleEs}: ${clue.descriptionEs}`
              : `- [OCULTA CD ${clue.dc}]`,
          )
          .join("\n")}${cluesHeaderNote}`
      : "- Ninguna en esta escena.";

  const charactersText = Object.values(state.characters)
    .map((char) => {
      const proficientSkills = KEY_SKILLS.filter((sk) =>
        Boolean(char.skillProficiencies[sk]),
      );
      const skillsToShow =
        proficientSkills.length > 0 ? proficientSkills : KEY_SKILLS.slice(0, 2);
      const mods = skillsToShow
        .map((sk) => {
          const m = getCheckModifier(char, sk, state.ruleset).totalMod;
          return `${sk}: ${m >= 0 ? `+${m}` : m}`;
        })
        .join(", ");
      const perceptionCheck = getCheckModifier(
        char,
        "perception",
        state.ruleset,
      );
      const passiveDelta =
        (perceptionCheck.grantsAdvantage && !perceptionCheck.imposesDisadvantage
          ? 5
          : 0) -
        (perceptionCheck.imposesDisadvantage && !perceptionCheck.grantsAdvantage
          ? 5
          : 0);
      const passivePerception = 10 + perceptionCheck.totalMod + passiveDelta;
      const condPenalty = getConditionPenalty(char, state.ruleset);
      const passiveSightNote = condPenalty.autoFailSightChecks
        ? " (sin vista)"
        : "";
      const inv =
        char.inventory.length > 0
          ? char.inventory
              .map(
                (i) =>
                  `${sanitizeUntrustedText(i.name, 80)} [${i.itemId}] x${i.quantity}${i.equipped ? " (equipado)" : ""}`,
              )
              .join(", ")
          : "vacío";
      const cond =
        char.conditions.length > 0 ? char.conditions.join(", ") : "ninguna";
      const safeName = sanitizeUntrustedText(char.name, 80);
      const isDead =
        char.hp.current === 0 && (char.deathSaves?.failures ?? 0) >= 3;
      const safeConc = char.concentratingOn
        ? sanitizeUntrustedText(
            getSpell(char.concentratingOn)
              ? spellDisplayName(char.concentratingOn)
              : char.concentratingOn,
            80,
          )
        : null;
      const spellStats = getSpellcastingStats(char);
      const slotEntries = Object.entries(char.spellSlots)
        .map(([lvl, pool]) => `Nv.${lvl}: ${pool.current}/${pool.max}`)
        .join(", ");
      const hitDiceText = char.hitDice
        ? `${char.hitDice.current}/${char.hitDice.max} ${char.hitDice.die}`
        : `1/1`;
      const deathSavesLine =
        char.hp.current === 0
          ? isDead
            ? `  - Estado vital: [MUERTO] (3/3 fallos contra la muerte — no actúa, no habla ni puede curarse)`
            : `  - Salvaciones de muerte: éxitos ${char.deathSaves?.successes ?? 0}/3, fallos ${char.deathSaves?.failures ?? 0}/3${char.deathSaves?.stable ? " (ESTABLE — inconsciente a 0 PG, no tira salvaciones; necesita 1+ PG para despertar)" : " (MORIBUNDO — usar death_save o curación)"}`
          : null;
      const spellLine = spellStats
        ? `  - Magia (${spellStats.ability.toUpperCase()}): CD ${spellStats.spellSaveDc} | Ataque +${spellStats.spellAttackBonus} | Espacios: ${slotEntries || "ninguno"}${char.knownSpells && char.knownSpells.length > 0 ? ` | Conjuros: ${char.knownSpells.map((id) => `${spellDisplayName(id)} (${id})`).join(", ")}` : ""}`
        : null;

      const safePlayer = char.playerName
        ? ` | Jugador: ${sanitizeUntrustedText(char.playerName, 40)}`
        : "";
      const extrasHp: string[] = [];
      if (char.hp.temp > 0) extrasHp.push(`temp: ${char.hp.temp}`);
      if (char.exhaustionLevel > 0)
        extrasHp.push(`Agotamiento: ${char.exhaustionLevel}`);
      if (safeConc) extrasHp.push(`Conc: ${safeConc}`);
      if (char.activeEffects && char.activeEffects.length > 0) {
        extrasHp.push(
          `Efectos: ${char.activeEffects
            .map((e) => {
              const diceTag = e.modifiers
                .map((m) => m.dice ?? (m.value ? `${m.value > 0 ? `+${m.value}` : m.value} ${m.target.toUpperCase()}` : m.grantsAdvantage || m.grantsAdvantageAgainst ? "ventaja" : ""))
                .filter(Boolean)
                .join(", ");
              const detail = diceTag ? ` [${diceTag}, auto en motor]` : "";
              return e.remainingRounds !== null
                ? `${e.labelEs}${detail} (${e.remainingRounds}r)`
                : `${e.labelEs}${detail}`;
            })
            .join(", ")}`,
        );
      }
      const effAc = getEffectiveAc(char);
      const acLabel =
        effAc.effectiveAc !== char.ac
          ? `${effAc.effectiveAc} (base ${char.ac})`
          : `${char.ac}`;
      const extrasHpStr =
        extrasHp.length > 0 ? ` | ${extrasHp.join(" | ")}` : "";
      const xpCurrent = char.xp ?? 0;
      const nextLevelXp = getXpForNextLevel(char.level);
      const readyToLevel = canCharacterLevelUp(char);
      const xpSummary =
        nextLevelXp !== null
          ? `${xpCurrent}/${nextLevelXp} PX${readyToLevel ? " [SUBIDA DISPONIBLE]" : ""}`
          : `${xpCurrent} PX (Nv. máx)`;
      const goldSummary = `${char.gold ?? 0} po`;
      const featuresSummary =
        char.features && char.features.length > 0
          ? char.features
              .map((f) => sanitizeUntrustedText(f.nameEs, 60))
              .join(", ")
          : null;
      const featureUsesEntries = Object.entries(char.featureUses ?? {}).map(
        ([k, pool]) =>
          `${k}: ${pool.current}/${pool.max} (${pool.recharge === "short" ? "descanso corto" : "descanso largo"})`,
      );
      const featureUsesLine =
        featureUsesEntries.length > 0
          ? `  - Usos de rasgos: ${featureUsesEntries.join(" | ")}`
          : null;
      const weaponMasteriesLine =
        char.weaponMasteries && char.weaponMasteries.length > 0
          ? `  - Maestrías con armas: ${char.weaponMasteries.join(", ")}`
          : null;

      const subclassLabel =
        char.subclassId && char.subclassId in SUBCLASS_SPECS
          ? ` (${SUBCLASS_SPECS[char.subclassId as keyof typeof SUBCLASS_SPECS].nameEs})`
          : "";
      return [
        `- **${safeName}** (actorId: \`${char.id}\`, ${char.species}, ${char.className}${subclassLabel} Nv.${char.level} · ${xpSummary} · ${goldSummary}${safePlayer})`,
        `  - PG: ${char.hp.current}/${char.hp.max} | CA: ${acLabel} | DG: ${hitDiceText} | Cond: ${cond}${extrasHpStr}`,
        ...(deathSavesLine ? [deathSavesLine] : []),
        ...(spellLine ? [spellLine] : []),
        ...(featuresSummary ? [`  - Rasgos y dotes: ${featuresSummary}`] : []),
        ...(featureUsesLine ? [featureUsesLine] : []),
        ...(weaponMasteriesLine ? [weaponMasteriesLine] : []),
        `  - \`rollAuthority\`: \`${char.rollAuthority}\` (${char.rollAuthority === "player-declared" ? "MODO MANUAL: usá `declare_check` para TODA tirada física de este PJ" : "MODO AUTO: el motor tira los dados automáticamente"})`,
        `  - Competencias clave: ${mods}`,
        `  - Percepción pasiva: ${passivePerception}${passiveSightNote}`,
        `  - Inventario: ${inv}`,
      ].join("\n");
    })
    .join("\n");

  const activeCombat = state.combat?.active ? state.combat : null;
  const combatText = activeCombat
    ? (() => {
        const hasManualPc = Object.values(state.characters).some(
          (ch) => ch.rollAuthority === "player-declared",
        );
        const manualNpcRuleNote = hasManualPc
          ? " | Para PJs `player-declared` usá SIEMPRE `declare_check`; `resolve_check`/`resolve_save` son SOLO para IDs de enemigos/aliados."
          : "";
        const currentTurn = activeCombat.combatants[activeCombat.turnIndex];
        const rows = activeCombat.combatants
          .map((c, idx) => {
            const isTurn = idx === activeCombat.turnIndex && !c.defeated;
            const roleLabel =
              c.kind === "pc"
                ? "PJ"
                : c.kind === "ally"
                  ? "Aliado"
                  : "Enemigo";
            const statusTag = c.defeated
              ? " [DERROTADO]"
              : isTurn
                ? " [TURNO ACTUAL]"
                : "";
            const attacksList = c.attacks
              .map(
                (a) =>
                  `\`${a.id}\` (${a.nameEs}: ${a.attackBonus >= 0 ? `+${a.attackBonus}` : a.attackBonus}, ${a.damageDice} ${a.damageType})`,
              )
              .join("; ");
            const extras: string[] = [];
            if (c.vulnerabilities.length > 0) {
              extras.push(`Vulnerable: ${c.vulnerabilities.join(", ")}`);
            }
            if (c.resistances && c.resistances.length > 0) {
              extras.push(`Resistente: ${c.resistances.join(", ")}`);
            }
            if (c.immunities.length > 0) {
              extras.push(`Inmune: ${c.immunities.join(", ")}`);
            }
            if (c.conditions && c.conditions.length > 0) {
              extras.push(`Cond: ${c.conditions.join(", ")}`);
            }
            if (c.activeEffects && c.activeEffects.length > 0) {
              extras.push(
                `Efectos: ${c.activeEffects
                  .map((e) =>
                    e.remainingRounds !== null
                      ? `${e.labelEs} (${e.remainingRounds}r)`
                      : e.labelEs,
                  )
                  .join(", ")}`,
              );
            }
            const effAc = getEffectiveAc(c);
            const acLabel =
              effAc.effectiveAc !== c.ac
                ? `${effAc.effectiveAc} (base ${c.ac})`
                : `${c.ac}`;
            if (c.reactionUsed && !isTurn) {
              extras.push("Reacción usada");
            }
            const attacksPerActionTag =
              (c.attacksPerAction ?? 1) > 1
                ? ` — ${c.attacksRemaining ?? c.attacksPerAction}/${c.attacksPerAction} ataques por Acción (Ataque adicional/Multiattack)`
                : "";
            const typeTag = c.creatureType ? `, ${c.creatureType}` : "";
            const extrasStr = extras.length > 0 ? ` | ${extras.join(" · ")}` : "";
            return `- ${idx + 1}. **${sanitizeUntrustedText(c.name, 80)}** (id: \`${c.id}\`, ${roleLabel}${typeTag})${statusTag} — Ini ${c.initiative} | PG ${c.hp.current}/${c.hp.max} | CA ${acLabel}${extrasStr}\n  - Ataques: ${attacksList || "ninguno"}${attacksPerActionTag}`;
          })
          .join("\n");

        const currentTurnAttacksPerAction = currentTurn
          ? (currentTurn.attacksPerAction ?? 1)
          : 1;
        const currentTurnAttacksRemaining = currentTurn
          ? (currentTurn.attacksRemaining ?? currentTurnAttacksPerAction)
          : 0;
        const attacksEconomy =
          currentTurn && currentTurnAttacksPerAction > 1
            ? ` · Ataques ${currentTurnAttacksRemaining}/${currentTurnAttacksPerAction}`
            : "";
        const actionLabel = currentTurn
          ? currentTurn.actionUsed
            ? "usada"
            : currentTurnAttacksPerAction > 1 &&
                currentTurnAttacksRemaining < currentTurnAttacksPerAction
              ? "en curso"
              : "libre"
          : "libre";
        const econLine = currentTurn
          ? `\n- **Economía turno actual:** Acción ${actionLabel}${attacksEconomy} · Adicional ${currentTurn.bonusActionUsed ? "usada" : "libre"} · Reacción ${currentTurn.reactionUsed ? "usada" : "libre"} · Mov ${String(Math.round(((currentTurn.movementRemaining ?? currentTurn.speed ?? 30) / 5) * 1.5 * 10) / 10).replace(".", ",")} m`
          : "";

        const npcTurnHint =
          currentTurn && currentTurn.kind !== "pc"
            ? " — [TURNO DE NPC/ENEMIGO: resolvelo AHORA con combat_attack, combat_action o combat_next_turn hasta que vuelva a ser turno de un PJ]"
            : "";

        const pendingOaLine =
          activeCombat.pendingOpportunityAttacks &&
          activeCombat.pendingOpportunityAttacks.length > 0
            ? `\n- **Ataques de oportunidad pendientes:** ${activeCombat.pendingOpportunityAttacks
                .map((p) => {
                  const aName =
                    activeCombat.combatants.find((c) => c.id === p.attackerId)
                      ?.name ?? p.attackerId;
                  const tName =
                    activeCombat.combatants.find((c) => c.id === p.targetId)
                      ?.name ?? p.targetId;
                  return `${aName} (\`${p.attackerId}\`) → ${tName} (\`${p.targetId}\`)`;
                })
                .join(", ")} — usá \`combat_attack\` con \`actionCost: "reaction"\` si ataca.`
            : "";

        const boardSummary = summarizeBoardForPrompt(activeCombat);
        return `\n### Combate activo (Ronda ${activeCombat.round})
- **Turno actual:** ${currentTurn ? `${sanitizeUntrustedText(currentTurn.name, 80)} (\`${currentTurn.id}\`)${npcTurnHint}` : "ninguno"}${econLine}${pendingOaLine}
- **Regla de ritmo y táctica:** narrá este turno en **1 a 2 oraciones breves**; los enemigos priorizan PJs de pie y amenazantes antes que PJs inconscientes a 0 PG (salvo crueldad explícita y telegrafiada).${manualNpcRuleNote}
${rows}${boardSummary ? `\n\n${boardSummary}` : ""}
`;
      })()
    : "";

  const activeEvents = events
    .filter((e) => e.revertedByEventId === null && e.type !== "ROLLBACK")
    .slice(-3);
  const eventsText =
    activeEvents.length > 0
      ? activeEvents
          .map((e) => `- #${e.seq} ${e.type} (${e.actor})`)
          .join("\n")
      : "- Sin eventos todavía (seq 0).";

  const latestUserText = memoryContext?.latestUserText ?? "";
  const scanTexts =
    memoryContext?.recentConversationTexts &&
    memoryContext.recentConversationTexts.length > 0
      ? memoryContext.recentConversationTexts
      : latestUserText.trim().length > 0
        ? [latestUserText]
        : [];
  const combinedScanText = scanTexts.join(" ");

  const activeFacts = selectMentionActivatedMemories(
    memoryContext?.memoryFacts ?? [],
    state,
    combinedScanText,
    6,
  );
  const memoryBlock =
    activeFacts.length > 0
      ? `\n### Memoria activada (hitos y menciones relevantes)\n<memory_facts>\n${activeFacts
          .map(
            (f) =>
              `- [imp ${f.importance} · seq ${f.eventSeq} · ${sanitizeUntrustedText(f.category, 20)}] ${sanitizeUntrustedText(f.content, 180)}`,
          )
          .join("\n")}\n</memory_facts>\n`
      : "";

  const pack = adventurePack ?? AGUAS_QUIETAS_PACK;
  const lorebook = selectLorebookEntries(
    pack.lorebook,
    state,
    scanTexts,
    {
      scanDepth: 4,
      tokenBudget: 350,
      maxEntries: 5,
      recursionDepth: 1,
    },
  );
  const lorebookBlock =
    lorebook.entries.length > 0
      ? `\n### Lorebook activado (referencia contextual)\n<lorebook>\n${lorebook.entries
          .map(
            ({ entry }) =>
              `- **[${entry.category}] ${entry.titleEs}:** ${entry.contentEs}`,
          )
          .join("\n")}\n</lorebook>\n`
      : "";

  const activeNpcMinds = selectActiveNpcMinds(
    state,
    events,
    combinedScanText,
    pack,
  );
  const npcMindsBlock =
    activeNpcMinds.length > 0
      ? `\n### Mentes compartimentadas de NPCs activos/mencionados\n${activeNpcMinds
          .map(
            (npc) =>
              `- **${npc.nameEs}** (${npc.roleEs}):\n  - Sabe: ${npc.knowsEs}\n  - Ignora (NO metagamear): ${npc.doesNotKnowEs}\n  - Quiere: ${npc.wantsEs}\n  - Oculta: ${npc.hidesEs}\n  - Actitud actual: ${npc.attitudeEs}`,
          )
          .join("\n")}\n`
      : "";

  const presentSceneNpcs = Object.values(state.npcs ?? {}).filter((npc) =>
    isNpcPresentInCurrentScene(npc, state, pack),
  );
  const sceneNpcStateBlock =
    presentSceneNpcs.length > 0
      ? `\n### Vínculo y recuerdos de NPCs en la escena actual\n${presentSceneNpcs
          .map((npc) => {
            const safeName = sanitizeUntrustedText(npc.name, 80);
            const safeRole = sanitizeUntrustedText(npc.roleEs || "NPC", 80);
            const affinitySign =
              npc.affinity > 0 ? `+${npc.affinity}` : `${npc.affinity}`;
            const memoriesText =
              npc.memories.length > 0
                ? npc.memories
                    .slice(-5)
                    .map((m) => sanitizeUntrustedText(m, 140))
                    .join(" | ")
                : "Sin recuerdos específicos aún.";
            return `- **${safeName}** (${safeRole}, id: \`${npc.id}\`) · Afinidad: ${affinitySign} (${getNpcAffinityLabelEs(npc.affinity)}) · Recuerdos: ${memoriesText}`;
          })
          .join("\n")}\n`
      : "";

  const closedSessions = (memoryContext?.sessionSummaries ?? []).filter(
    (s) => s.summary.trim().length > 0,
  );
  const worldLine = memoryContext?.worldSummary?.trim()
    ? `Mundo: ${sanitizeUntrustedText(memoryContext.worldSummary, 300)}\n`
    : "";
  const recapsBlock =
    worldLine || closedSessions.length > 0
      ? `\n### Resumen de sesiones anteriores (Sesión activa #${memoryContext?.sessionNumber ?? 1})\n<session_recaps>\n${worldLine}${closedSessions
          .slice(-3)
          .map(
            (s) =>
              `- Sesión #${s.sessionNumber}: ${sanitizeUntrustedText(s.summary, 250)}`,
          )
          .join("\n")}\n</session_recaps>\n`
      : "";

  const digestBlock = memoryContext?.olderTurnsDigest?.trim()
    ? `\n### Turnos antiguos compactados\n<older_turns_digest>\n${sanitizeUntrustedText(memoryContext.olderTurnsDigest, 900)}\n</older_turns_digest>\n`
    : "";

  const progress = getAdventureProgress(state, pack);
  const storyArc = computeMacroStoryArc(state, events, pack);
  const tension = computeTensionMeter(state, events, pack);
  const turnCtx = deriveTurnContext(state, {
    activeActorId: memoryContext?.activeActorId,
  });
  const partySize = Object.keys(state.characters).length;
  const partyFocusBlock =
    partySize > 1
      ? `\n### Foco actual de mesa (${partySize} jugadores)\n- **Hablante/actor en foco:** ${turnCtx.activeActorName ?? "Grupo"} (\`${turnCtx.activeActorId ?? "party"}\`).\n`
      : "";
  const defaultEndingTitle =
    pack.scenes[pack.epilogueSceneIds[0] ?? ""]?.titleEs ?? "final estándar";
  const unlockedEndingsStr =
    progress.unlockedAlternativeEndings.length > 0
      ? progress.unlockedAlternativeEndings
          .map((e) => `${e.titleEs} (${e.summaryEs})`)
          .join("; ")
      : `ninguno todavía (solo final estándar: ${defaultEndingTitle})`;

  // El texto de lectura se ofrece solo cuando el grupo acaba de entrar a la
  // escena: repetirlo en cada turno haría que el DM recitara la misma
  // descripción una y otra vez.
  const recentEvents = events.slice(-3).reverse();
  const justEnteredScene =
    state.lastSeq === 0 ||
    recentEvents.some(
      (event) =>
        event.type === "SCENE_TRANSITION" &&
        (event.payload as { toSceneId?: string } | null)?.toSceneId === state.sceneId,
    );
  const readAloudBlock =
    justEnteredScene && currentScene?.readAloudEs?.trim()
      ? `- **Texto de lectura (narralo fiel en hechos y atmósfera, adaptado al registro de la mesa, sin datos nuevos):** ${currentScene.readAloudEs.trim()}`
      : "";

  const partyChars = Object.values(state.characters);
  const partyCount = Math.max(1, partyChars.length);
  const avgLevel = Math.max(
    1,
    Math.round(
      partyChars.reduce((sum, c) => sum + (c.level ?? 1), 0) / partyCount,
    ),
  );
  const woundedCount = partyChars.filter(
    (c) => c.hp.max > 0 && c.hp.current > 0 && c.hp.current * 2 < c.hp.max,
  ).length;
  const downedCount = partyChars.filter((c) => c.hp.current <= 0).length;
  const wearNote =
    downedCount > 0 || woundedCount >= Math.ceil(partyCount / 2)
      ? ` Grupo desgastado (${downedCount} caído(s), ${woundedCount} bajo 50% PG): reducí enemigos iniciales o abrí retirada.`
      : "";
  const liveScalingLine =
    avgLevel <= 2
      ? `Nivel promedio ${avgLevel} (${partyChars.length} PJs): tope ${Math.min(partyChars.length + 1, 4)} enemigos CR ≤ 1/2 (o 1 jefe CR 1 + 1–2 CR ≤ 1/4), sin inflar PG.${wearNote}`
      : avgLevel <= 4
        ? `Nivel promedio ${avgLevel} (${partyChars.length} PJs): 1 enemigo/PJ CR ≤ 1 o líder CR 2 + 1–2 escoltas por oleadas.${wearNote}`
        : `Nivel promedio ${avgLevel} (${partyChars.length} PJs): flanqueo/cobertura, tope ${partyChars.length * 2} enemigos.${wearNote}`;

  const dynamicTurnContext = `## Estado vivo de la campaña (fuente autoritativa)
- **Ruleset:** \`${state.ruleset}\` | **Sesión actual:** #${memoryContext?.sessionNumber ?? 1} | **Última secuencia (\`lastSeq\`):** ${state.lastSeq} | **Fase de turno (\`turnPhase\`):** \`${turnCtx.phase}\`${turnCtx.activeActorName ? ` (${turnCtx.activeActorName})` : ""}
- **Misión principal (${progress.quest.titleEs}):** ${progress.quest.objectiveEs}
- **Escalado actual:** ${liveScalingLine}
- **Arco narrativo macro:** ${storyArc.summaryLineEs}${storyArc.stagnationWarningEs ? ` | AVISO DE RITMO: ${storyArc.stagnationWarningEs}` : ""}${pacing.directiveEs ? `\n- **Director de ritmo:** ${pacing.directiveEs}` : ""}
- **Termómetro de tensión:** ${tension.score}/100 (${tension.labelEs}) — ${tension.pacingDirectiveEs}
- **Progreso de pistas:** ${progress.discoveredCount}/${progress.totalClues} totales | **Finales alternativos desbloqueados:** ${unlockedEndingsStr}
- **Escena actual (\`sceneId\`):** \`${state.sceneId}\` — **${currentScene?.titleEs ?? state.sceneId}**
- **Resumen de escena:** ${currentScene?.summaryEs ?? ""}
${state.lastSeq === 0 && currentScene?.narrativeHookEs ? `- **Gancho narrativo:** ${currentScene.narrativeHookEs}\n` : ""}${readAloudBlock}

### Transiciones permitidas desde esta escena
${allowedTransitionsText}

### Pistas en esta escena
${cluesText}

### Personajes en escena
${charactersText}
${partyFocusBlock}${combatText}${npcMindsBlock}${sceneNpcStateBlock}${lorebookBlock}${recapsBlock}${memoryBlock}${digestBlock}
### Últimos eventos activos en \`event_log\`
${eventsText}
`;

  return { dynamicTurnContext, lorebook };
}

export function buildDmPromptLayers(
  state: GameState,
  events: readonly GameEvent[],
  memoryContext?: DmMemoryPromptContext,
  adventurePack?: AdventurePack,
): DmPromptLayers {
  const staticSystemPrompt = buildDmStaticSystemPrompt(state, adventurePack);
  const { dynamicTurnContext, lorebook } = buildDmDynamicTurnContext(
    state,
    events,
    memoryContext,
    adventurePack,
  );
  return {
    staticSystemPrompt,
    dynamicTurnContext,
    lorebook,
  };
}

export function buildDmSystemPrompt(
  state: GameState,
  events: readonly GameEvent[],
  memoryContext?: DmMemoryPromptContext,
  adventurePack?: AdventurePack,
): string {
  const layers = buildDmPromptLayers(
    state,
    events,
    memoryContext,
    adventurePack,
  );
  return `${layers.staticSystemPrompt}

---

${layers.dynamicTurnContext}`;
}

/**
 * Injects the live `<game_state>` (including `<lorebook>` and memory) into the
 * latest user message without mutating earlier history messages or inserting
 * non-initial `system` messages (required by prefix caching and single-system providers).
 */
export function injectDynamicContextIntoMessages<
  T extends { role: string; content: unknown },
>(messages: readonly T[], dynamicTurnContext: string): T[] {
  const trimmed = dynamicTurnContext.trim();
  if (!trimmed) {
    return messages.slice();
  }

  let targetIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user") {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx === -1) {
    return messages.slice();
  }

  const gameStateBlock = `<game_state>\n${trimmed}\n</game_state>`;
  const target = messages[targetIdx]!;

  let updatedTarget = target;
  if (typeof target.content === "string") {
    updatedTarget = {
      ...target,
      content: `${gameStateBlock}\n\n${target.content}`,
    };
  } else if (Array.isArray(target.content)) {
    const firstTextIdx = target.content.findIndex(
      (part) =>
        Boolean(part) &&
        typeof part === "object" &&
        (part as { type?: unknown }).type === "text" &&
        typeof (part as { text?: unknown }).text === "string",
    );

    const nextContent =
      firstTextIdx >= 0
        ? target.content.map((part, idx) =>
            idx === firstTextIdx
              ? {
                  ...(part as Record<string, unknown>),
                  text: `${gameStateBlock}\n\n${(part as { text: string }).text}`,
                }
              : part,
          )
        : [{ type: "text", text: gameStateBlock }, ...target.content];

    updatedTarget = {
      ...target,
      content: nextContent,
    };
  }

  return messages.map((msg, idx) => (idx === targetIdx ? updatedTarget : msg));
}

export function createDmTools(rt: DmToolRuntime) {
  return {
    resolve_check: createResolveCheckTool(rt),
    resolve_save: createResolveSaveTool(rt),
    declare_check: declareCheckTool,
    investigate: createInvestigateTool(rt),
    transition_scene: createTransitionSceneTool(rt),
    inventory: createInventoryTool(rt),
    rollback_to_event: createRollbackTool(rt),
    lookup_rules: createLookupRulesTool(rt),
    combat_start: createCombatStartTool(rt),
    combat_attack: createCombatAttackTool(rt),
    combat_action: createCombatActionTool(rt),
    combat_next_turn: createCombatNextTurnTool(rt),
    combat_end: createCombatEndTool(rt),
    combat_disposition: createCombatDispositionTool(rt),
    move_combatant: createMoveCombatantTool(rt),
    apply_condition: createApplyConditionTool(rt),
    remember_fact: createRememberFactTool(rt),
    update_npc: createUpdateNpcTool(rt),
    cast_spell: createCastSpellTool(rt),
    take_rest: createTakeRestTool(rt),
    death_save: createDeathSaveTool(rt),
    heal: createHealTool(rt),
    award_xp: createAwardXpTool(rt),
    economy_transaction: createEconomyTransactionTool(rt),
    use_feature: createUseFeatureTool(rt),
    suggest_actions: createSuggestActionsTool(),
    ask_user: askUser,
  };
}

export type DmToolSet = ReturnType<typeof createDmTools>;
export type DmToolName = keyof DmToolSet;

/**
 * Computes the list of active DM tool names for the current game state.
 * Used both for initial filtering and dynamic per-step `prepareStep` updates.
 */
export function selectActiveDmToolNames(
  allTools: DmToolSet,
  state: GameState,
  options?: { isHost?: boolean },
): DmToolName[] {
  const inCombat = Boolean(state.combat?.active);
  const chars = Object.values(state.characters);
  const is5eFull = state.ruleset === "5e-full";
  const hasSpellcaster =
    is5eFull && chars.some((c) => getSpellcastingStats(c) !== null);
  const hasDyingPc = is5eFull && chars.some((c) => c.hp.current === 0);
  const hasEngineRolled = chars.some(
    (c) => c.rollAuthority !== "player-declared",
  );
  const hasPlayerDeclared = chars.some(
    (c) => c.rollAuthority === "player-declared",
  );
  const currentScene = state.scenes[state.sceneId];
  const unlockedSet = new Set(state.unlockedClues[state.sceneId] ?? []);
  const hasHiddenClues = (currentScene?.clues ?? []).some(
    (c) => !unlockedSet.has(c.id),
  );
  const hasTransitions = (currentScene?.allowedTransitions.length ?? 0) > 0;

  const excluded = new Set<DmToolName>();

  if (!inCombat) {
    excluded.add("combat_attack");
    excluded.add("combat_action");
    excluded.add("combat_next_turn");
    excluded.add("combat_end");
    excluded.add("combat_disposition");
    excluded.add("move_combatant");
  } else {
    excluded.add("combat_start");
    excluded.add("take_rest");
    excluded.add("transition_scene");
  }

  const hasNonPcCombatants =
    inCombat &&
    (state.combat?.combatants ?? []).some(
      (c) => c.kind !== "pc" && !c.defeated,
    );

  if (!hasSpellcaster) {
    excluded.add("cast_spell");
  }
  if (!hasDyingPc) {
    excluded.add("death_save");
  }
  if (!hasEngineRolled) {
    if (!hasNonPcCombatants) {
      excluded.add("resolve_check");
      excluded.add("resolve_save");
    }
    excluded.add("investigate");
    excluded.add("death_save");
  }
  if (!hasPlayerDeclared) {
    excluded.add("declare_check");
  }
  if (!hasHiddenClues) {
    excluded.add("investigate");
  }
  if (!hasTransitions) {
    excluded.add("transition_scene");
  }
  const hasFeatureUses = chars.some(
    (c) =>
      Object.keys(c.featureUses ?? {}).length > 0 ||
      (c.features ?? []).some((f) =>
        [
          "steady_aim",
          "uncanny_dodge",
          "reckless_attack",
          "deflect_attacks",
        ].includes(f.id),
      ),
  );
  if (!hasFeatureUses) {
    excluded.add("use_feature");
  }
  if (options?.isHost === false) {
    excluded.add("rollback_to_event");
  }

  return (Object.keys(allTools) as DmToolName[]).filter(
    (name) => !excluded.has(name),
  );
}

/**
 * Filters the DM toolset sent to the LLM based on live game state (Phase 3),
 * reducing schema token overhead and preventing invalid tool selections.
 * Note: `validateUIMessages` must still receive the full `createDmTools()` set.
 */
export function selectActiveDmTools(
  allTools: DmToolSet,
  state: GameState,
  options?: { isHost?: boolean },
): Record<string, DmToolSet[DmToolName]> {
  const active: Record<string, DmToolSet[DmToolName]> = {};
  for (const name of selectActiveDmToolNames(allTools, state, options)) {
    active[name] = allTools[name];
  }
  return active;
}
