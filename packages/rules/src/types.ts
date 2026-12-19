import { z } from 'zod';

export const RulesetProfileSchema = z.enum(['5e-lite', '5e-full']);
export type RulesetProfile = z.infer<typeof RulesetProfileSchema>;

export const FieldAuthoritySchema = z.enum(['engine', 'player', 'mirrored']);
export type FieldAuthority = z.infer<typeof FieldAuthoritySchema>;

export const RollAuthoritySchema = z.enum([
  'engine-rolled',
  'player-declared',
  'hidden',
]);
export type RollAuthority = z.infer<typeof RollAuthoritySchema>;

export const VisibilitySchema = z.enum(['public', 'owner-only', 'dm-only']);
export type Visibility = z.infer<typeof VisibilitySchema>;

export const AbilitySchema = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);
export type Ability = z.infer<typeof AbilitySchema>;

export const SkillSchema = z.enum([
  'acrobatics',
  'animal_handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight_of_hand',
  'stealth',
  'survival',
]);
export type Skill = z.infer<typeof SkillSchema>;

export const SKILL_TO_ABILITY: Record<Skill, Ability> = {
  acrobatics: 'dex',
  animal_handling: 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  sleight_of_hand: 'dex',
  stealth: 'dex',
  survival: 'wis',
};

export const CheckTargetSchema = z.union([SkillSchema, AbilitySchema]);
export type CheckTarget = z.infer<typeof CheckTargetSchema>;

export const ProficiencyTierSchema = z.enum(['none', 'proficient', 'expertise']);
export type ProficiencyTier = z.infer<typeof ProficiencyTierSchema>;

export const Condition5eSchema = z.enum([
  'blinded',
  'charmed',
  'deafened',
  'exhaustion',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
]);
export type Condition5e = z.infer<typeof Condition5eSchema>;

export const ModifierTargetSchema = z.enum([
  'd20',
  'check',
  'save',
  'attack',
  'damage',
  'ac',
  'speed',
]);
export type ModifierTarget = z.infer<typeof ModifierTargetSchema>;

export const ModifierStackTypeSchema = z.enum([
  'untyped',
  'status',
  'circumstance',
  'item',
  'spell',
]);
export type ModifierStackType = z.infer<typeof ModifierStackTypeSchema>;

export const SourcedModifierSchema = z.object({
  slug: z.string().min(1),
  labelEs: z.string().min(1),
  target: ModifierTargetSchema,
  value: z.number().int().optional(),
  dice: z.string().min(1).optional(),
  type: ModifierStackTypeSchema.default('untyped'),
  predicate: z.array(z.string().min(1)).optional(),
  grantsAdvantage: z.boolean().optional(),
  imposesDisadvantage: z.boolean().optional(),
  grantsAdvantageAgainst: z.boolean().optional(),
  imposesDisadvantageAgainst: z.boolean().optional(),
});
export type SourcedModifier = z.infer<typeof SourcedModifierSchema>;

export const ResolvedModifierEntrySchema = z.object({
  slug: z.string().min(1),
  labelEs: z.string().min(1),
  value: z.number().int(),
  diceExpression: z.string().optional(),
  diceRolls: z.array(z.number().int()).optional(),
  type: ModifierStackTypeSchema,
  ignored: z.boolean().optional(),
});
export type ResolvedModifierEntry = z.infer<typeof ResolvedModifierEntrySchema>;

export const EffectExpiryTimingSchema = z.enum([
  'start_of_owner_turn',
  'end_of_owner_turn',
  'start_of_source_turn',
  'end_of_source_turn',
]);
export type EffectExpiryTiming = z.infer<typeof EffectExpiryTimingSchema>;

export const ActiveEffectSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  labelEs: z.string().min(1),
  sourceActorId: z.string().min(1).optional(),
  concentrationSpell: z.string().min(1).optional(),
  durationRounds: z.number().int().min(1).nullable(),
  remainingRounds: z.number().int().min(0).nullable(),
  expiryTiming: EffectExpiryTimingSchema.optional(),
  expiresOnCombatEnd: z.boolean().optional(),
  expiresOnRest: z.enum(['short', 'long', 'none']).optional(),
  consumeOnUse: z.boolean().optional(),
  linkedCondition: Condition5eSchema.optional(),
  /**
   * SRD 5.2.1 *Chill Touch*: mientras esté activo, el objetivo no puede recuperar PG.
   */
  blocksHealing: z.boolean().optional(),
  /**
   * SRD 5.2.1 *Disengage*: inhibe ataques de oportunidad mientras esté activo.
   */
  preventsOpportunityAttacks: z.boolean().optional(),
  /**
   * SRD 5.2.1 *Ready*: disparador declarado para la acción preparada.
   */
  readyTriggerEs: z.string().min(1).optional(),
  /**
   * SRD 5.2.1 *Sleep*: al expirar la etapa actual se hace una salvación repetida.
   * Si falla, el efecto se reemplaza por `linkedCondition = failCondition` durante
   * `failDurationRounds`; si supera, el conjuro termina sobre ese objetivo.
   */
  repeatSave: z
    .object({
      ability: AbilitySchema,
      dc: z.number().int().min(1).max(40),
      failCondition: Condition5eSchema,
      failDurationRounds: z.number().int().min(1).max(100),
    })
    .optional(),
  modifiers: z.array(SourcedModifierSchema).default([]),
});
export type ActiveEffect = z.infer<typeof ActiveEffectSchema>;

export const CharacterFieldKeySchema = z.enum([
  'abilities',
  'skills',
  'savingThrows',
  'hp',
  'ac',
  'inventory',
  'spellSlots',
  'conditions',
]);
export type CharacterFieldKey = z.infer<typeof CharacterFieldKeySchema>;

export const CharacterAuthoritySchema = z.object({
  abilities: FieldAuthoritySchema,
  skills: FieldAuthoritySchema,
  savingThrows: FieldAuthoritySchema,
  hp: FieldAuthoritySchema,
  ac: FieldAuthoritySchema,
  inventory: FieldAuthoritySchema,
  spellSlots: FieldAuthoritySchema,
  conditions: FieldAuthoritySchema,
});
export type CharacterAuthority = z.infer<typeof CharacterAuthoritySchema>;

export function createDefaultAuthority(
  mode: 'digital' | 'hybrid',
): CharacterAuthority {
  if (mode === 'digital') {
    return {
      abilities: 'engine',
      skills: 'engine',
      savingThrows: 'engine',
      hp: 'engine',
      ac: 'engine',
      inventory: 'engine',
      spellSlots: 'engine',
      conditions: 'engine',
    };
  }

  return {
    abilities: 'mirrored',
    skills: 'mirrored',
    savingThrows: 'mirrored',
    hp: 'mirrored',
    ac: 'mirrored',
    inventory: 'mirrored',
    spellSlots: 'mirrored',
    conditions: 'engine',
  };
}

export const AbilitiesBlockSchema = z.object({
  str: z.number().int().min(1).max(30),
  dex: z.number().int().min(1).max(30),
  con: z.number().int().min(1).max(30),
  int: z.number().int().min(1).max(30),
  wis: z.number().int().min(1).max(30),
  cha: z.number().int().min(1).max(30),
});
export type AbilitiesBlock = z.infer<typeof AbilitiesBlockSchema>;

export const InventoryItemSchema = z.object({
  itemId: z.string().min(1),
  name: z.string().min(1),
  quantity: z.number().int().min(0),
  equipped: z.boolean().optional(),
});
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

export const CharacterClassIdSchema = z.enum([
  'fighter',
  'ranger',
  'rogue',
  'cleric',
  'wizard',
  'bard',
  'barbarian',
  'druid',
  'monk',
  'paladin',
  'sorcerer',
  'warlock',
]);
export type CharacterClassId = z.infer<typeof CharacterClassIdSchema>;

export const CharacterSpeciesIdSchema = z.enum([
  'human',
  'elf',
  'dwarf',
  'halfling',
  'dragonborn',
  'tiefling',
  'gnome',
  'goliath',
  'orc',
  // Sub-especies / linajes 5.1 heredados solo para retrocompatibilidad con partidas/presets guardados:
  'wood_elf',
  'high_elf',
  'hill_dwarf',
  'half_elf',
]);
export type CharacterSpeciesId = z.infer<typeof CharacterSpeciesIdSchema>;

export const CharacterFeatureSourceSchema = z.enum([
  'class',
  'species',
  'feat',
  'background',
]);
export type CharacterFeatureSource = z.infer<typeof CharacterFeatureSourceSchema>;

export const CharacterFeatureSchema = z.object({
  id: z.string().min(1),
  nameEs: z.string().min(1),
  source: CharacterFeatureSourceSchema,
  level: z.number().int().min(1).max(20),
  descriptionEs: z.string().min(1),
});
export type CharacterFeature = z.infer<typeof CharacterFeatureSchema>;

export const SpellSlotPoolSchema = z.object({
  current: z.number().int().min(0),
  max: z.number().int().min(0),
});
export type SpellSlotPool = z.infer<typeof SpellSlotPoolSchema>;

export const HitDieTypeSchema = z.enum(['d6', 'd8', 'd10', 'd12']);
export type HitDieType = z.infer<typeof HitDieTypeSchema>;

export const HitDicePoolSchema = z.object({
  die: HitDieTypeSchema,
  current: z.number().int().min(0),
  max: z.number().int().min(1),
});
export type HitDicePool = z.infer<typeof HitDicePoolSchema>;

export const FeatureUsePoolSchema = z.object({
  current: z.number().int().min(0),
  max: z.number().int().min(1),
  recharge: z.enum(['short', 'long']),
});
export type FeatureUsePool = z.infer<typeof FeatureUsePoolSchema>;

export const DeathSavesSchema = z.object({
  successes: z.number().int().min(0).max(3),
  failures: z.number().int().min(0).max(3),
  stable: z.boolean(),
});
export type DeathSaves = z.infer<typeof DeathSavesSchema>;

export const CharacterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  playerName: z.string().trim().min(1).max(40).optional(),
  species: z.string().min(1),
  speciesId: CharacterSpeciesIdSchema.optional(),
  className: z.string().min(1),
  classId: CharacterClassIdSchema.optional(),
  subclassId: z.string().min(1).optional(),
  backgroundId: z.string().min(1).optional(),
  backgroundEs: z.string().min(1).optional(),
  level: z.number().int().min(1).max(20),
  xp: z.number().int().min(0).optional(),
  gold: z.number().int().min(0).optional(),
  abilities: AbilitiesBlockSchema,
  skillProficiencies: z.record(SkillSchema, ProficiencyTierSchema),
  savingThrowProficiencies: z.array(AbilitySchema),
  hp: z.object({
    current: z.number().int().min(0),
    max: z.number().int().min(1),
    temp: z.number().int().min(0),
  }),
  ac: z.number().int().min(1).max(40),
  speed: z.number().int().min(0),
  conditions: z.array(Condition5eSchema),
  exhaustionLevel: z.number().int().min(0).max(6).default(0),
  inventory: z.array(InventoryItemSchema),
  equippedArmorId: z.string().min(1).nullable().optional(),
  shieldEquipped: z.boolean().optional(),
  spellSlots: z.record(z.string(), SpellSlotPoolSchema),
  spellcastingAbility: AbilitySchema.optional(),
  knownSpells: z.array(z.string().min(1)).optional(),
  hitDice: HitDicePoolSchema.optional(),
  deathSaves: DeathSavesSchema.optional(),
  concentratingOn: z.string().nullable(),
  resistances: z.array(z.string().min(1)).optional(),
  features: z.array(CharacterFeatureSchema).optional(),
  featureUses: z.record(z.string(), FeatureUsePoolSchema).optional(),
  weaponMasteries: z.array(z.string().min(1)).optional(),
  activeEffects: z.array(ActiveEffectSchema).optional(),
  authority: CharacterAuthoritySchema,
  rollAuthority: RollAuthoritySchema,
});
export type Character = z.infer<typeof CharacterSchema>;

export const CombatActionCostSchema = z.enum([
  'action',
  'bonus_action',
  'reaction',
  'free',
]);
export type CombatActionCost = z.infer<typeof CombatActionCostSchema>;

export type ActionEconomyErrorCode =
  | 'ACTION_ALREADY_USED'
  | 'BONUS_ACTION_ALREADY_USED'
  | 'REACTION_ALREADY_USED';

export const CombatantKindSchema = z.enum(['pc', 'enemy', 'ally', 'neutral']);
export type CombatantKind = z.infer<typeof CombatantKindSchema>;

export const CombatantAttackSchema = z.object({
  id: z.string().min(1),
  nameEs: z.string().min(1),
  kind: z.enum(['melee', 'ranged']).optional(),
  attackBonus: z.number().int(),
  damageDice: z.string().min(1),
  damageType: z.string().min(1),
  reachFeet: z.number().int().min(0).max(120).optional(),
  rangeFeet: z.number().int().min(0).max(1200).optional(),
  longRangeFeet: z.number().int().min(0).max(2400).optional(),
});
export type CombatantAttack = z.infer<typeof CombatantAttackSchema>;

export const PendingOpportunityAttackSchema = z.object({
  attackerId: z.string().min(1),
  targetId: z.string().min(1),
  reachFeet: z.number().int().min(0).max(120),
});
export type PendingOpportunityAttack = z.infer<
  typeof PendingOpportunityAttackSchema
>;

export const GridPositionSchema = z.object({
  x: z.number().int().min(0).max(23),
  y: z.number().int().min(0).max(23),
});
export type GridPosition = z.infer<typeof GridPositionSchema>;

export const BoardTileKindSchema = z.enum(['obstacle', 'water', 'difficult']);
export type BoardTileKind = z.infer<typeof BoardTileKindSchema>;

export const AoeShapeSchema = z.enum(['sphere', 'cube', 'cone', 'line']);
export type AoeShape = z.infer<typeof AoeShapeSchema>;

export const AoeOriginSchema = z.object({
  origin: GridPositionSchema,
  direction: GridPositionSchema.optional(),
});
export type AoeOrigin = z.infer<typeof AoeOriginSchema>;

export const LastAoeOverlaySchema = z.object({
  spellId: z.string().min(1),
  spellNameEs: z.string().min(1),
  shape: AoeShapeSchema,
  cells: z.array(GridPositionSchema),
  round: z.number().int().min(1),
});
export type LastAoeOverlay = z.infer<typeof LastAoeOverlaySchema>;

export const CombatBoardSchema = z.object({
  cols: z.number().int().min(4).max(24).default(10),
  rows: z.number().int().min(4).max(24).default(8),
  cellFeet: z.literal(5).default(5),
  /** Clave "x,y" -> tipo de terreno / tiza (obstáculo, agua, terreno difícil). */
  tiles: z.record(z.string(), BoardTileKindSchema).optional(),
  /** Si es true, ataques y conjuros validan alcance en casillas sobre el tablero. */
  enforceRange: z.boolean().optional(),
  /** Último conjuro AoE lanzado en el turno actual (se limpia al avanzar turno). */
  lastAoeOverlay: LastAoeOverlaySchema.optional(),
});
export type CombatBoard = z.infer<typeof CombatBoardSchema>;

export const CombatantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: CombatantKindSchema,
  actorId: z.string().min(1).optional(),
  creatureId: z.string().min(1).optional(),
  cr: z.number().nonnegative().optional(),
  xp: z.number().int().min(0).optional(),
  initiative: z.number().int(),
  speed: z.number().int().min(0).optional(),
  actionUsed: z.boolean().optional(),
  bonusActionUsed: z.boolean().optional(),
  reactionUsed: z.boolean().optional(),
  movementRemaining: z.number().int().min(0).optional(),
  hp: z.object({
    current: z.number().int().min(0),
    max: z.number().int().min(1),
  }),
  ac: z.number().int().min(1).max(40),
  attacks: z.array(CombatantAttackSchema),
  vulnerabilities: z.array(z.string().min(1)),
  immunities: z.array(z.string().min(1)),
  resistances: z.array(z.string().min(1)).optional(),
  conditions: z.array(Condition5eSchema).optional(),
  activeEffects: z.array(ActiveEffectSchema).optional(),
  position: GridPositionSchema.optional(),
  sneakAttackUsedThisTurn: z.boolean().optional(),
  /** Maestría «Mellar» (Nick): el ataque extra ya no gastó la Acción Adicional este turno. */
  nickUsedThisTurn: z.boolean().optional(),
  /** Maestría «Hender» (Cleave): habilitado un ataque extra tras impactar. */
  cleaveReady: z.boolean().optional(),
  /** Id (de combatiente) golpeado con un ataque cuerpo a cuerpo en este turno. Habilita Castigo divino. */
  lastMeleeHitTargetId: z.string().min(1).optional(),
  /** Ataques permitidos por la acción de Atacar (Ataque adicional / Multiattack). Default 1. */
  attacksPerAction: z.number().int().min(1).max(10).optional(),
  /** Ataques restantes de la acción de Atacar en el turno actual. */
  attacksRemaining: z.number().int().min(0).max(10).optional(),
  abilities: AbilitiesBlockSchema.optional(),
  /** Tipo de criatura normalizado en minúsculas (p. ej. humanoid, undead, fiend, construct). */
  creatureType: z.string().min(1).optional(),
  /** Bonificadores explícitos de salvación del statblock (incluye competencia). */
  savingThrows: z.record(AbilitySchema, z.number().int()).optional(),
  /** Bonificadores explícitos de habilidad del statblock. */
  skills: z.record(SkillSchema, z.number().int()).optional(),
  /** Inmunidades a condiciones del statblock (p. ej. poisoned, unconscious). */
  conditionImmunities: z.array(z.string().min(1)).optional(),
  /** Rasgos narrativos/tácticos del statblock copiados al iniciar combate. */
  traitsEs: z.array(z.string().min(1)).optional(),
  defeated: z.boolean(),
});
export type Combatant = z.infer<typeof CombatantSchema>;

export const CombatStateSchema = z.object({
  active: z.boolean(),
  round: z.number().int().min(1),
  turnIndex: z.number().int().min(0),
  combatants: z.array(CombatantSchema),
  board: CombatBoardSchema.optional(),
  pendingOpportunityAttacks: z.array(PendingOpportunityAttackSchema).optional(),
});
export type CombatState = z.infer<typeof CombatStateSchema>;

export interface SceneClue {
  id: string;
  dc: number;
  titleEs: string;
  descriptionEs: string;
  tacticalEffectEs: string;
}

export interface TransitionRequirement {
  requiredClues?: string[];
  requiredFlags?: string[];
}

export interface SceneDefinition {
  id: string;
  titleEs: string;
  summaryEs: string;
  /**
   * Texto de lectura en voz alta (boxed text del módulo): lo que el DM narra
   * casi literal al entrar a la escena. Sin mecánica ni decisiones.
   */
  readAloudEs?: string;
  narrativeHookEs?: string;
  /** Etiqueta corta opcional para listas de partidas (p. ej. "Orilla del Río"). */
  shortLabelEs?: string;
  /** Tensión narrativa base 0-100 para computeTensionMeter. */
  baseTension?: number;
  allowedTransitions: string[];
  clues: SceneClue[];
  /** Requisitos opcionales por arista, con clave "origen>destino". */
  transitionRequirements?: Record<string, TransitionRequirement>;
}

export const TurnPhaseSchema = z.enum([
  'exploration',
  'awaiting_roll',
  'combat_turn',
  'resolving',
]);
export type TurnPhase = z.infer<typeof TurnPhaseSchema>;

export const NpcDispositionSchema = z.enum(['friendly', 'neutral', 'hostile']);
export type NpcDisposition = z.infer<typeof NpcDispositionSchema>;

export const NpcVoiceArchetypeSchema = z.enum([
  'authority',
  'elder',
  'rogue',
  'creature',
  'merchant',
]);
export type NpcVoiceArchetype = z.infer<typeof NpcVoiceArchetypeSchema>;

export const NpcProfileStateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  roleEs: z.string().default(''),
  disposition: NpcDispositionSchema.default('neutral'),
  affinity: z.number().int().min(-5).max(5).default(0),
  voiceArchetype: NpcVoiceArchetypeSchema.optional(),
  voiceId: z.string().optional(),
  sceneIds: z.array(z.string().min(1)).default([]),
  encountered: z.boolean().default(false),
  memories: z.array(z.string().min(1)).default([]),
  lastUpdatedSeq: z.number().int().nonnegative().optional(),
});
export type NpcProfileState = z.infer<typeof NpcProfileStateSchema>;

export interface GameState {
  campaignId: string;
  sessionId: string;
  /** Slug del AdventurePack asociado (p. ej. "aguas-quietas"). */
  adventureId?: string;
  ruleset: RulesetProfile;
  sceneId: string;
  lastSeq: number;
  turnPhase?: TurnPhase;
  characters: Record<string, Character>;
  flags: Record<string, boolean | string | number>;
  unlockedClues: Record<string, string[]>;
  scenes: Record<string, SceneDefinition>;
  combat?: CombatState | null;
  npcs?: Record<string, NpcProfileState>;
}
