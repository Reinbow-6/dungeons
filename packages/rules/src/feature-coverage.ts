import { CLASS_PROGRESSION_SPECS, SRD_FEATS_521 } from './progression.js';
import { SUBCLASS_SPECS } from './subclasses.js';

export type FeatureCoverageStatus =
  | 'implemented'
  | 'passive'
  | 'narrative'
  | 'deferred';

export type FeatureCoverageTier =
  | 'lv1'
  | 'lv2_5'
  | 'lv6_20'
  | 'feat'
  | 'subclass';

export interface FeatureCoverageEntry {
  status: FeatureCoverageStatus;
  tier: FeatureCoverageTier;
  where?: string;
  noteEs?: string;
}

/**
 * Explicit registry classifying every class feature (Lv. 1–20), subclass
 * feature (Lv. 3), and SRD 5.2.1 feat. Enforced by `feature-coverage.test.ts`
 * so no feature can silently stay as unimplemented prose.
 */
export const FEATURE_COVERAGE_REGISTRY: Record<string, FeatureCoverageEntry> = {
  // ---------- Nivel 1 ----------
  fighting_style: { status: 'passive', tier: 'lv1', where: 'combat.ts / economy.ts' },
  second_wind: { status: 'implemented', tier: 'lv1', where: 'features.ts' },
  weapon_mastery: { status: 'implemented', tier: 'lv1', where: 'combat.ts' },
  favored_enemy: { status: 'implemented', tier: 'lv1', where: 'spells.ts (hunters-mark)' },
  ranger_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  expertise: { status: 'passive', tier: 'lv1', where: 'modifiers.ts / progression.ts' },
  sneak_attack: { status: 'implemented', tier: 'lv1', where: 'combat.ts' },
  thieves_cant: { status: 'narrative', tier: 'lv1', noteEs: 'Idioma/rol narrativo.' },
  cleric_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  divine_order: { status: 'passive', tier: 'lv1', where: 'modifiers.ts / character-builder.ts' },
  wizard_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  arcane_recovery: { status: 'implemented', tier: 'lv1', where: 'features.ts' },
  ritual_adept: { status: 'implemented', tier: 'lv1', where: 'spells.ts (asRitual)' },
  bardic_inspiration: { status: 'implemented', tier: 'lv1', where: 'features.ts' },
  bard_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  rage: { status: 'implemented', tier: 'lv1', where: 'features.ts / combat.ts' },
  unarmored_defense: { status: 'passive', tier: 'lv1', where: 'economy.ts' },
  druid_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  druidic: { status: 'narrative', tier: 'lv1', noteEs: 'Idioma secreto druídico.' },
  primal_order: { status: 'passive', tier: 'lv1', where: 'character-builder.ts' },
  martial_arts: { status: 'passive', tier: 'lv1', where: 'combat.ts' },
  lay_on_hands: { status: 'implemented', tier: 'lv1', where: 'features.ts' },
  paladin_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  sorcerer_spellcasting: { status: 'implemented', tier: 'lv1', where: 'spells.ts' },
  innate_sorcery: { status: 'implemented', tier: 'lv1', where: 'features.ts' },
  eldritch_invocations: { status: 'passive', tier: 'lv1', where: 'progression.ts / spells.ts' },
  pact_magic: { status: 'implemented', tier: 'lv1', where: 'spells.ts / rest-and-death.ts' },

  // ---------- Niveles 2–5 (Tanda 10 Fase 1) ----------
  action_surge: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  tactical_mind: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  tactical_shift: { status: 'implemented', tier: 'lv2_5', where: 'features.ts (second_wind)' },
  asi_4: { status: 'implemented', tier: 'lv2_5', where: 'progression.ts' },
  extra_attack: { status: 'passive', tier: 'lv2_5', where: 'combat.ts (RUL-01)' },
  deft_explorer: { status: 'passive', tier: 'lv2_5', where: 'progression.ts (expertiseSkills)' },
  ranger_fighting_style: { status: 'passive', tier: 'lv2_5', where: 'progression.ts / combat.ts' },
  cunning_action: { status: 'implemented', tier: 'lv2_5', where: 'combat.ts (resolveCombatAction)' },
  steady_aim: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  uncanny_dodge: { status: 'implemented', tier: 'lv2_5', where: 'features.ts / combat.ts' },
  channel_divinity: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  sear_undead: { status: 'implemented', tier: 'lv2_5', where: 'features.ts (turn_undead)' },
  scholar: { status: 'passive', tier: 'lv2_5', where: 'progression.ts (expertiseSkills)' },
  jack_of_all_trades: { status: 'passive', tier: 'lv2_5', where: 'modifiers.ts / combat.ts' },
  font_of_inspiration: { status: 'passive', tier: 'lv2_5', where: 'progression.ts (short rest recharge)' },
  danger_sense: { status: 'passive', tier: 'lv2_5', where: 'modifiers.ts' },
  reckless_attack: { status: 'implemented', tier: 'lv2_5', where: 'features.ts / combat.ts' },
  primal_knowledge: { status: 'narrative', tier: 'lv2_5', noteEs: 'Habilidad adicional de clase y uso de FUE en pruebas (siguiente iteración).' },
  fast_movement: { status: 'passive', tier: 'lv2_5', where: 'effects.ts (getEffectiveSpeed)' },
  wild_shape: { status: 'implemented', tier: 'lv2_5', where: 'features.ts (4 formas)' },
  wild_companion: { status: 'narrative', tier: 'lv2_5', noteEs: 'Invocar familiar vía Forma salvaje (sin hoja de mascota).' },
  monks_focus: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  unarmored_movement: { status: 'passive', tier: 'lv2_5', where: 'effects.ts (getEffectiveSpeed)' },
  uncanny_metabolism: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  deflect_attacks: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  stunning_strike: { status: 'implemented', tier: 'lv2_5', where: 'features.ts (monks_focus)' },
  paladin_fighting_style: { status: 'passive', tier: 'lv2_5', where: 'progression.ts / combat.ts' },
  paladins_smite: { status: 'implemented', tier: 'lv2_5', where: 'progression.ts / spells.ts' },
  faithful_steed: { status: 'narrative', tier: 'lv2_5', noteEs: 'Conjuro Find Steed narrativo sin combate montado.' },
  font_of_magic: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },
  metamagic: { status: 'implemented', tier: 'lv2_5', where: 'progression.ts / features.ts' },
  magical_cunning: { status: 'implemented', tier: 'lv2_5', where: 'features.ts' },

  // Placeholders de subclase en tablas de clase (reemplazados al subir a Nv. 3)
  fighter_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  ranger_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  rogue_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  cleric_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  wizard_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  bard_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  barbarian_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  druid_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  monk_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  paladin_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  sorcerer_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },
  warlock_subclass: { status: 'implemented', tier: 'subclass', where: 'subclasses.ts / progression.ts' },

  // ---------- 12 Subclases SRD 5.2.1 Nv. 3 ----------
  improved_critical: { status: 'passive', tier: 'subclass', where: 'combat.ts' },
  remarkable_athlete: { status: 'passive', tier: 'subclass', where: 'modifiers.ts / combat.ts' },
  frenzy: { status: 'passive', tier: 'subclass', where: 'combat.ts' },
  fast_hands: { status: 'implemented', tier: 'subclass', where: 'combat.ts (resolveCombatAction)' },
  second_story_work: { status: 'narrative', tier: 'subclass', noteEs: 'Trepar y saltar ágil (sin regla de escalada 3D).' },
  hunters_prey_colossus_slayer: { status: 'passive', tier: 'subclass', where: 'combat.ts' },
  open_hand_technique: { status: 'implemented', tier: 'subclass', where: 'features.ts (monks_focus)' },
  sacred_weapon: { status: 'implemented', tier: 'subclass', where: 'features.ts (channel_divinity)' },
  disciple_of_life: { status: 'passive', tier: 'subclass', where: 'spells.ts' },
  preserve_life: { status: 'implemented', tier: 'subclass', where: 'features.ts (channel_divinity)' },
  potent_cantrip: { status: 'passive', tier: 'subclass', where: 'spells.ts' },
  sculpt_spells: { status: 'passive', tier: 'subclass', where: 'spells.ts (AoE)' },
  bonus_proficiencies: { status: 'passive', tier: 'subclass', where: 'progression.ts' },
  cutting_words: { status: 'implemented', tier: 'subclass', where: 'features.ts' },
  lands_aid: { status: 'implemented', tier: 'subclass', where: 'features.ts' },
  draconic_resilience: { status: 'passive', tier: 'subclass', where: 'progression.ts / economy.ts' },
  dark_ones_blessing: { status: 'passive', tier: 'subclass', where: 'combat.ts / spells.ts' },

  // ---------- Dotes SRD 5.2.1 ----------
  alert: { status: 'passive', tier: 'feat', where: 'combat.ts (iniciativa)' },
  tough: { status: 'passive', tier: 'feat', where: 'character-builder.ts / progression.ts' },
  lucky: { status: 'implemented', tier: 'feat', where: 'features.ts / character-builder.ts / progression.ts' },
  savage_attacker: { status: 'passive', tier: 'feat', where: 'combat.ts' },
  skilled: { status: 'narrative', tier: 'feat', noteEs: 'Competencia en herramientas/habilidades adicionales (manual).' },
  magic_initiate: { status: 'narrative', tier: 'feat', noteEs: 'Selector de conjuros de origen (manual).' },
  musician: { status: 'narrative', tier: 'feat', noteEs: 'Inspiración heroica en descansos.' },
  war_caster: { status: 'passive', tier: 'feat', where: 'modifiers.ts (concentración)' },
  observant: { status: 'passive', tier: 'feat', where: 'progression.ts (expertiseSkills)' },
  athlete: { status: 'passive', tier: 'feat', where: 'combat.ts (levantarse de prone)' },

  // ---------- Niveles 6–20 (RUL-06 Fase 2) ----------
  roving: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  aura_of_protection: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  evasion: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  indomitable: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  divine_intervention: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  magical_secrets: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  two_extra_attacks: { status: 'passive', tier: 'lv6_20', where: 'combat.ts (RUL-01)' },
  reliable_talent: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  vanish: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  spell_mastery: { status: 'deferred', tier: 'lv6_20', noteEs: 'Tanda 10 Fase 2 (Nv. 6–20).' },
  three_extra_attacks: { status: 'passive', tier: 'lv6_20', where: 'combat.ts (RUL-01)' },
};

export interface FeatureCoverageAudit {
  totalTracked: number;
  missingIds: string[];
  deferredLowTierIds: string[];
}

export function auditFeatureCoverage(): FeatureCoverageAudit {
  const catalogIds = new Set<string>();

  for (const spec of Object.values(CLASS_PROGRESSION_SPECS)) {
    for (const features of Object.values(spec.featuresByLevel)) {
      for (const f of features) {
        catalogIds.add(f.id);
      }
    }
  }
  for (const sub of Object.values(SUBCLASS_SPECS)) {
    for (const features of Object.values(sub.featuresByLevel)) {
      for (const f of features) {
        catalogIds.add(f.id);
      }
    }
  }
  for (const feat of Object.values(SRD_FEATS_521)) {
    catalogIds.add(feat.id);
  }

  const missingIds: string[] = [];
  const deferredLowTierIds: string[] = [];
  for (const id of catalogIds) {
    const entry = FEATURE_COVERAGE_REGISTRY[id];
    if (!entry) {
      missingIds.push(id);
      continue;
    }
    if (
      entry.status === 'deferred' &&
      (entry.tier === 'lv1' || entry.tier === 'lv2_5' || entry.tier === 'subclass')
    ) {
      deferredLowTierIds.push(id);
    }
  }

  return {
    totalTracked: catalogIds.size,
    missingIds: missingIds.sort(),
    deferredLowTierIds: deferredLowTierIds.sort(),
  };
}
