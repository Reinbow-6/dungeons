import type { UIDataTypes, UIMessage } from "ai";

export interface ModifierBreakdownItem {
  slug: string;
  labelEs: string;
  value: number;
  diceExpression?: string;
  diceRolls?: number[];
  type: "untyped" | "status" | "circumstance" | "item" | "spell";
  ignored?: boolean;
}

export interface ExpiredEffectSummary {
  targetId: string;
  targetName: string;
  effectId: string;
  slug: string;
  labelEs: string;
  linkedConditionRemoved?: string;
}

export interface ResolveCheckToolInput {
  sceneId: string;
  actorId: string;
  skill: string;
  dc?: number;
  dcRef?: string;
  mode?: "normal" | "advantage" | "disadvantage";
  requiresSight?: boolean;
}

export interface ResolveCheckToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  checkId?: string;
  skill?: string;
  dc?: number;
  dcRef?: string;
  autoFailed?: boolean;
  rolls?: number[];
  naturalRoll?: number;
  modifier?: number;
  breakdown?: ModifierBreakdownItem[];
  total?: number;
  success?: boolean;
  margin?: number;
  seq?: number;
}

export interface ResolveSaveToolInput {
  sceneId: string;
  actorId: string;
  ability: string;
  dc?: number;
  dcRef?: string;
  mode?: "normal" | "advantage" | "disadvantage";
}

export interface ResolveSaveToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  checkId?: string;
  ability?: string;
  dc?: number;
  dcRef?: string;
  autoFailed?: boolean;
  rolls?: number[];
  naturalRoll?: number;
  modifier?: number;
  breakdown?: ModifierBreakdownItem[];
  total?: number;
  success?: boolean;
  margin?: number;
  seq?: number;
}

export interface DeclareCheckToolInput {
  sceneId: string;
  actorId: string;
  skill?: string;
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
  targetId?: string;
  attackId?: string;
  spellId?: string;
  slotLevel?: number;
  hitDiceToSpend?: number;
  diceExpression?: string;
  damageType?: string;
  actionCost?: "action" | "bonus_action" | "reaction" | "free";
  keepTurn?: boolean;
  dc?: number;
  dcRef?: string;
  mode?: "normal" | "advantage" | "disadvantage";
  promptEs: string;
}

export interface DeclareCheckToolOutput {
  ok?: boolean;
  code?: string;
  cancelled?: boolean;
  cancelReason?: "cancelled" | "timeout" | "aborted_on_error";
  messageEs?: string;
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
  diceExpression?: string;
  checkId: string;
  skill: string;
  dc: number;
  dcRef?: string;
  declaredTotal: number;
  dieResults: number[];
  naturalRoll: number;
  expectedModifier: number;
  bonusDieRoll?: number;
  breakdown?: ModifierBreakdownItem[];
  success: boolean;
  margin: number;
  targetId?: string;
  targetName?: string;
  attackNameEs?: string;
  spellNameEs?: string;
  hit?: boolean;
  isCritical?: boolean;
  damageApplied?: number;
  damageType?: string;
  damageRolls?: number[];
  healingApplied?: number;
  targetHpAfter?: number;
  targetDefeated?: boolean;
  nextActiveCombatantName?: string;
  unlockedClues?: Array<{
    id: string;
    dc: number;
    titleEs: string;
    descriptionEs: string;
    tacticalEffectEs: string;
  }>;
}

export interface InvestigateToolInput {
  sceneId: string;
  actorId: string;
  skill?: "investigation" | "perception";
  mode?: "normal" | "advantage" | "disadvantage";
}

export interface InvestigateToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  total?: number;
  naturalRoll?: number;
  modifier?: number;
  breakdown?: ModifierBreakdownItem[];
  unlockedClues?: Array<{
    id: string;
    dc: number;
    titleEs: string;
    descriptionEs: string;
    tacticalEffectEs: string;
  }>;
  allUnlockedClueIds?: string[];
  seq?: number;
}

export interface TransitionSceneToolInput {
  targetSceneId: string;
  actorId?: string;
  reason: string;
}

export interface TransitionSceneToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  fromSceneId?: string;
  toSceneId?: string;
  titleEs?: string;
  summaryEs?: string;
  narrativeHookEs?: string;
  readAloudEs?: string;
  allowedTransitions?: string[];
  seq?: number;
}

export interface InventoryToolInput {
  sceneId: string;
  actorId: string;
  itemId: string;
  itemName?: string;
  qtyDelta: number;
  reason: string;
}

export interface InventoryToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  itemId?: string;
  itemName?: string;
  quantityBefore?: number;
  quantityAfter?: number;
  seq?: number;
}

export interface RollbackToolInput {
  targetSeq: number;
  reason: string;
}

export interface RollbackToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  targetSeq?: number;
  newSceneId?: string;
  lastSeq?: number;
}

export interface LookupRulesToolInput {
  query?: string;
  index?: string;
  category?: "condition" | "skill" | "equipment" | "spell" | "monster";
  mode?: "summary" | "full";
  limit?: number;
  reason?: string;
}

export interface LookupRulesToolOutput {
  ok: boolean;
  results: Array<{
    category: string;
    index: string;
    name: string;
    nameEs: string;
    summaryEs: string;
    detailsEs?: string;
    rulesetVersion: string;
  }>;
  /** Sugerencia cuando no hubo resultados (typo o término desconocido). */
  hintEs?: string;
}

export type AguasQuietasCreatureId =
  | "explorador_espesura"
  | "necrofago_de_rio"
  | "comandante_mireia";

export interface CombatStartToolInput {
  sceneId: string;
  enemies: Array<{
    creatureId: string;
    count: number;
  }>;
}

export interface CombatStartToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  round?: number;
  activeCombatant?: {
    id: string;
    name: string;
    kind: "pc" | "enemy" | "ally" | "neutral";
    initiative: number;
  };
  initiativeOrder?: Array<{
    id: string;
    name: string;
    kind: "pc" | "enemy" | "ally" | "neutral";
    initiative: number;
    hp: { current: number; max: number };
    ac: number;
    attacks: Array<{
      id: string;
      nameEs: string;
      attackBonus: number;
      damageDice: string;
      damageType: string;
    }>;
    attacksPerAction?: number;
    attacksRemaining?: number;
  }>;
  seq?: number;
}

export interface CombatAttackToolInput {
  sceneId: string;
  attackerId: string;
  targetId: string;
  attackId?: string;
  mode?: "normal" | "advantage" | "disadvantage";
  keepTurn?: boolean;
}

export interface CombatAttackToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  attackerId?: string;
  attackerName?: string;
  targetId?: string;
  targetName?: string;
  attackId?: string;
  attackNameEs?: string;
  attackRolls?: number[];
  naturalRoll?: number;
  attackBonus?: number;
  attackBreakdown?: ModifierBreakdownItem[];
  attackTotal?: number;
  targetBaseAc?: number;
  targetAc?: number;
  acBreakdown?: ModifierBreakdownItem[];
  hit?: boolean;
  isCritical?: boolean;
  isCriticalMiss?: boolean;
  /** Ataques por acción de Atacar (Ataque adicional / Multiattack). */
  attacksPerAction?: number;
  /** Ataques restantes de la Acción en este turno (0 = Acción agotada). */
  attacksRemaining?: number;
  damageType?: string;
  damageExpressionUsed?: string | null;
  damageRolls?: number[];
  rawDamage?: number;
  damageRelation?: "normal" | "resistant" | "vulnerable" | "immune";
  damageApplied?: number;
  targetHpBefore?: number;
  targetHpAfter?: number;
  targetDefeated?: boolean;
  allEnemiesDefeated?: boolean;
  allPcsDefeated?: boolean;
  nextActiveCombatantName?: string;
  turnAutoAdvanced?: boolean;
  concentrationCheck?: {
    spell: string;
    dc: number;
    naturalRoll: number | null;
    modifier: number;
    total: number | null;
    maintained: boolean;
  };
  seq?: number;
}

export interface CombatDispositionToolInput {
  sceneId: string;
  combatantId: string;
  disposition: "ally" | "neutral" | "enemy";
  reasonEs?: string;
}

export interface CombatDispositionToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  combatantId?: string;
  combatantName?: string;
  previousKind?: "pc" | "enemy" | "ally" | "neutral";
  disposition?: "ally" | "neutral" | "enemy";
  allEnemiesDefeated?: boolean;
  seq?: number;
}

export interface ApplyConditionToolInput {
  sceneId: string;
  actorId: string;
  addConditions?: string[];
  removeConditions?: string[];
  exhaustionDelta?: number;
  concentratingOn?: string | null;
  reason: string;
  durationRounds?: number;
  expiryTiming?:
    | "start_of_owner_turn"
    | "end_of_owner_turn"
    | "start_of_source_turn"
    | "end_of_source_turn";
}

export interface ApplyConditionToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  actorId?: string;
  conditionsAfter?: string[];
  exhaustionLevelAfter?: number;
  concentratingOnAfter?: string | null;
  immuneConditions?: string[];
  seq?: number;
}

export interface RememberFactToolInput {
  category: "npc" | "promise" | "milestone" | "scene" | "item";
  content: string;
  importance?: number;
}

export interface RememberFactToolOutput {
  ok: boolean;
  messageEs: string;
  category?: string;
  content?: string;
  importance?: number;
  eventSeq?: number;
}

export interface UpdateNpcToolInput {
  npcId?: string;
  name?: string;
  roleEs?: string;
  affinity?: number;
  affinityDelta?: number;
  disposition?: "friendly" | "neutral" | "hostile";
  voiceArchetype?: "authority" | "elder" | "rogue" | "creature" | "merchant";
  addSceneId?: string;
  addMemory?: string;
  encountered?: boolean;
}

export interface UpdateNpcToolOutput {
  ok: boolean;
  code?: string;
  messageEs?: string;
  npcId?: string;
  name?: string;
  created?: boolean;
  previousAffinity?: number;
  affinity?: number;
  affinityLabelEs?: string;
  disposition?: "friendly" | "neutral" | "hostile";
  memories?: string[];
  seq?: number;
}

export interface CombatNextTurnToolInput {
  sceneId: string;
}

export interface CombatNextTurnToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  round?: number;
  roundAdvanced?: boolean;
  turnIndex?: number;
  previousCombatantId?: string;
  activeCombatant?: {
    id: string;
    name: string;
    kind: "pc" | "enemy" | "ally" | "neutral";
    hp: { current: number; max: number };
    ac: number;
  };
  expiredEffects?: ExpiredEffectSummary[];
  seq?: number;
}

export interface CombatEndToolInput {
  sceneId: string;
  outcome: "victory" | "fled" | "truce";
  reason: string;
}

export interface CombatEndToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  outcome?: "victory" | "fled" | "truce";
  reason?: string;
  roundsElapsed?: number;
  enemyXpTotal?: number;
  xpAwards?: XpAwardEntryOutput[];
  xpSeq?: number;
  expiredEffects?: ExpiredEffectSummary[];
  seq?: number;
}

export interface XpAwardEntryOutput {
  actorId: string;
  actorName: string;
  xpBefore: number;
  xpGained: number;
  xpAfter: number;
  canLevelUp: boolean;
  nextLevelXp: number | null;
}

export interface AwardXpToolInput {
  sceneId: string;
  amount: number;
  actorIds?: string[];
  splitAcrossParty?: boolean;
  reason: string;
}

export interface AwardXpToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  amount?: number;
  splitAcrossParty?: boolean;
  reason?: string;
  awards?: XpAwardEntryOutput[];
  seq?: number;
}

export interface EconomyTransactionToolInput {
  sceneId: string;
  actorId: string;
  kind: "currency" | "buy" | "sell" | "equip" | "unequip";
  goldDelta?: number;
  itemId?: string;
  itemName?: string;
  quantity?: number;
  unitPriceGold?: number;
  merchantName?: string;
  reason?: string;
}

export interface EconomyTransactionToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  kind?: "currency" | "buy" | "sell" | "equip" | "unequip";
  actorId?: string;
  actorName?: string;
  goldBefore?: number;
  goldAfter?: number;
  goldDelta?: number;
  itemId?: string;
  itemName?: string;
  quantity?: number;
  unitPriceGold?: number;
  totalGold?: number;
  equipped?: boolean;
  acBefore?: number;
  acAfter?: number;
  seq?: number;
}

export interface CastSpellToolInput {
  sceneId: string;
  casterId: string;
  spellId: string;
  slotLevel?: number;
  targetId?: string;
  targetIds?: string[];
  aoeCoord?: string;
  aoeDirectionCoord?: string;
  mode?: "normal" | "advantage" | "disadvantage";
}

export interface CastSpellToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  spellId?: string;
  spellNameEs?: string;
  slotLevelUsed?: number;
  kind?: "attack" | "save" | "auto_hit" | "heal" | "utility";
  concentration?: boolean;
  spellAttackBonus?: number;
  spellSaveDc?: number;
  targetId?: string;
  targetName?: string;
  targets?: Array<{
    targetId: string;
    targetName: string;
    savingThrow?: {
      ability: string;
      dc: number;
      rolls: number[];
      naturalRoll: number;
      modifier: number;
      total: number;
      saved: boolean;
    };
    attackRoll?: {
      rolls: number[];
      naturalRoll: number;
      total: number;
      targetAc: number;
      hit: boolean;
      isCritical: boolean;
    };
    damageApplied?: number;
    damageRelation?: string;
    conditionApplied?: string;
    hpBefore: number;
    hpAfter: number;
  }>;
  aoeCells?: Array<{ x: number; y: number }>;
  attackRoll?: {
    rolls: number[];
    naturalRoll: number;
    total: number;
    targetAc: number;
    hit: boolean;
    isCritical: boolean;
    effectiveMode: "normal" | "advantage" | "disadvantage";
  };
  beamAttacks?: Array<{
    rolls: number[];
    naturalRoll: number;
    total: number;
    hit: boolean;
    isCritical: boolean;
  }>;
  savingThrow?: {
    ability: string;
    dc: number;
    rolls: number[];
    naturalRoll: number;
    modifier: number;
    total: number;
    saved: boolean;
  };
  damageApplied?: number;
  damageType?: string;
  healingApplied?: number;
  healingBlocked?: boolean;
  aidApplied?: Array<{
    targetId: string;
    targetName: string;
    hpMaxBefore: number;
    hpMaxAfter: number;
    hpBefore: number;
    hpAfter: number;
  }>;
  targetHpAfter?: number;
  targetDefeated?: boolean;
  allEnemiesDefeated?: boolean;
  slotPoolAfter?: { current: number; max: number };
  seq?: number;
}

export interface TakeRestToolInput {
  sceneId: string;
  actorId?: string;
  applyToParty?: boolean;
  restType: "short" | "long";
  hitDiceToSpend?: number;
}

export interface TakeRestToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  actorId?: string;
  restType?: "short" | "long";
  hpBefore?: number;
  hpAfter?: number;
  hpHealed?: number;
  hitDiceSpent?: number;
  hitDiceAfter?: { die: string; current: number; max: number };
  slotsRestored?: boolean;
  exhaustionAfter?: number;
  seq?: number;
}

export interface DeathSaveToolInput {
  sceneId: string;
  actorId: string;
  mode?: "normal" | "advantage" | "disadvantage";
}

export interface DeathSaveToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  actorId?: string;
  naturalRoll?: number;
  total?: number;
  outcome?:
    | "critical_recovery"
    | "success"
    | "stabilized"
    | "failure"
    | "critical_failure"
    | "dead";
  deathSavesAfter?: { successes: number; failures: number; stable: boolean };
  hpAfter?: number;
  seq?: number;
}

export interface HealToolInput {
  sceneId: string;
  actorId: string;
  targetId: string;
  source: "potion" | "medicine_stabilize" | "feature";
  itemId?: string;
  diceExpression?: string;
  reason: string;
}

export interface HealToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  targetId?: string;
  targetName?: string;
  source?: "potion" | "medicine_stabilize" | "feature";
  hpBefore?: number;
  hpAfter?: number;
  hpHealed?: number;
  stabilized?: boolean;
  itemConsumed?: string;
  seq?: number;
}

export type SuggestedActionTone =
  | "blue"
  | "crimson"
  | "violet"
  | "emerald"
  | "amber";

export interface SuggestedActionItem {
  skill: string;
  tone?: SuggestedActionTone;
  label: string;
}

export interface SuggestActionsToolInput {
  sceneLabel?: string;
  actions: SuggestedActionItem[];
}

export interface SuggestActionsToolOutput {
  ok: boolean;
  sceneLabel?: string;
  actions: SuggestedActionItem[];
}

export interface UseFeatureToolInput {
  sceneId: string;
  actorId: string;
  featureId:
    | "second_wind"
    | "bardic_inspiration"
    | "arcane_recovery"
    | "breath_weapon"
    | "rage"
    | "lay_on_hands"
    | "innate_sorcery"
    | "action_surge"
    | "tactical_mind"
    | "steady_aim"
    | "uncanny_dodge"
    | "reckless_attack"
    | "channel_divinity"
    | "monks_focus"
    | "uncanny_metabolism"
    | "deflect_attacks"
    | "wild_shape"
    | "font_of_magic"
    | "magical_cunning"
    | "lucky"
    | "cutting_words"
    | "lands_aid";
  targetId?: string;
  mode?: string;
  beastForm?: "wolf" | "brown_bear" | "cat" | "hawk";
  slotLevel?: number;
  slotLevels?: number[];
  amount?: number;
  damageType?: string;
  actionCost?: "action" | "bonus_action" | "reaction" | "free";
}

export interface UseFeatureToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  featureId?: string;
  featureNameEs?: string;
  actorId?: string;
  actorName?: string;
  targetId?: string;
  targetName?: string;
  usesBefore?: number;
  usesAfter?: number;
  usesMax?: number;
  hpHealed?: number;
  hpBefore?: number;
  hpAfter?: number;
  recoveredSlots?: Record<string, number>;
  appliedEffectLabelEs?: string;
  damageReduced?: number;
  tempHpGained?: number;
  beastForm?: "wolf" | "brown_bear" | "cat" | "hawk";
  breathSave?: {
    dc: number;
    total: number;
    saved: boolean;
    damageApplied: number;
    damageType: string;
    damageRelation: "normal" | "vulnerable" | "resistant" | "immune";
  };
  seq?: number;
}

export interface CombatActionToolInput {
  sceneId: string;
  actorId: string;
  action:
    | "dodge"
    | "dash"
    | "disengage"
    | "help"
    | "hide"
    | "ready"
    | "grapple"
    | "shove";
  targetId?: string;
  actionCost?: "action" | "bonus_action" | "reaction" | "free";
  helpKind?: "attack" | "ability_check";
  dc?: number;
  readyTriggerEs?: string;
  shoveMode?: "prone" | "push";
  saveAbility?: "str" | "dex";
  keepTurn?: boolean;
  reason?: string;
}

export interface CombatActionToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  action?: string;
  actorId?: string;
  actorName?: string;
  targetId?: string;
  targetName?: string;
  movementAddedFeet?: number;
  movementRemainingAfter?: number;
  checkResult?: {
    skill: "stealth";
    dc: number;
    rolls: number[];
    naturalRoll: number;
    modifier: number;
    total: number;
    success: boolean;
  };
  saveResult?: {
    ability: "str" | "dex";
    dc: number;
    rolls: number[];
    naturalRoll: number;
    modifier: number;
    total: number;
    saved: boolean;
  };
  conditionApplied?: string;
  pushedToCoord?: string;
  pushedFeet?: number;
  effectLabelEs?: string;
  attacksPerAction?: number;
  attacksRemaining?: number;
  nextActiveCombatantName?: string;
  turnAutoAdvanced?: boolean;
  seq?: number;
}

export interface MoveCombatantToolInput {
  combatantId: string;
  coord: string;
  forced?: boolean;
}

export interface MoveCombatantToolOutput {
  ok: boolean;
  code?: string;
  messageEs: string;
  combatantId?: string;
  combatantName?: string;
  fromCoord?: string;
  toCoord?: string;
  squares?: number;
  metersLabelEs?: string;
  costFeet?: number;
  difficultSquares?: number;
  movementRemainingAfter?: number;
  opportunityAttackTriggers?: Array<{
    attackerId: string;
    attackerName: string;
    attackerKind: "pc" | "enemy" | "ally" | "neutral";
    targetId: string;
    targetName: string;
    reachFeet: number;
  }>;
  seq?: number;
}

export type DmToolSetTypes = {
  resolve_check: {
    input: ResolveCheckToolInput;
    output: ResolveCheckToolOutput;
  };
  resolve_save: {
    input: ResolveSaveToolInput;
    output: ResolveSaveToolOutput;
  };
  declare_check: {
    input: DeclareCheckToolInput;
    output: DeclareCheckToolOutput;
  };
  investigate: {
    input: InvestigateToolInput;
    output: InvestigateToolOutput;
  };
  transition_scene: {
    input: TransitionSceneToolInput;
    output: TransitionSceneToolOutput;
  };
  inventory: {
    input: InventoryToolInput;
    output: InventoryToolOutput;
  };
  rollback_to_event: {
    input: RollbackToolInput;
    output: RollbackToolOutput;
  };
  lookup_rules: {
    input: LookupRulesToolInput;
    output: LookupRulesToolOutput;
  };
  combat_start: {
    input: CombatStartToolInput;
    output: CombatStartToolOutput;
  };
  combat_attack: {
    input: CombatAttackToolInput;
    output: CombatAttackToolOutput;
  };
  combat_action: {
    input: CombatActionToolInput;
    output: CombatActionToolOutput;
  };
  combat_next_turn: {
    input: CombatNextTurnToolInput;
    output: CombatNextTurnToolOutput;
  };
  combat_end: {
    input: CombatEndToolInput;
    output: CombatEndToolOutput;
  };
  combat_disposition: {
    input: CombatDispositionToolInput;
    output: CombatDispositionToolOutput;
  };
  move_combatant: {
    input: MoveCombatantToolInput;
    output: MoveCombatantToolOutput;
  };
  apply_condition: {
    input: ApplyConditionToolInput;
    output: ApplyConditionToolOutput;
  };
  remember_fact: {
    input: RememberFactToolInput;
    output: RememberFactToolOutput;
  };
  update_npc: {
    input: UpdateNpcToolInput;
    output: UpdateNpcToolOutput;
  };
  cast_spell: {
    input: CastSpellToolInput;
    output: CastSpellToolOutput;
  };
  take_rest: {
    input: TakeRestToolInput;
    output: TakeRestToolOutput;
  };
  death_save: {
    input: DeathSaveToolInput;
    output: DeathSaveToolOutput;
  };
  heal: {
    input: HealToolInput;
    output: HealToolOutput;
  };
  award_xp: {
    input: AwardXpToolInput;
    output: AwardXpToolOutput;
  };
  economy_transaction: {
    input: EconomyTransactionToolInput;
    output: EconomyTransactionToolOutput;
  };
  use_feature: {
    input: UseFeatureToolInput;
    output: UseFeatureToolOutput;
  };
  suggest_actions: {
    input: SuggestActionsToolInput;
    output: SuggestActionsToolOutput;
  };
  ask_user: {
    input: {
      questions: Array<{
        question: string;
        choices: string[];
      }>;
    };
    output: Array<{ question: string; answer: string }>;
  };
};

export interface ContextUsageMetadata {
  contextTokens: number;
  outputTokens: number;
  totalTurnTokens: number;
  cachedTokens?: number;
  cacheHitRate?: number;
  windowMessages: number;
  maxWindowMessages: number;
  trimmedMessages: number;
  systemPromptTokensEst: number;
  isExact: boolean;
}

export type DmChatUIMessage = UIMessage<
  {
    reasoningDurations?: Record<number, number>;
    contextUsage?: ContextUsageMetadata;
  },
  UIDataTypes,
  DmToolSetTypes
>;

export type DmChatMessagePart = DmChatUIMessage["parts"][number];
