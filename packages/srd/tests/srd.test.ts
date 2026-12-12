import { CORE_SPELLS_521, Condition5eSchema, SkillSchema } from '@dungeons/rules';
import { describe, expect, it } from 'vitest';
import {
  getCondition,
  getMonster,
  listAguasQuietasCreatures,
  listConditions,
  listEquipment,
  listMonsters,
  listPurchasableSrdEquipment,
  listSkills,
  listSpells,
  lookupRules,
  lookupRulesDetailed,
  parseSrdCostToGold,
  type PurchasableSrdItem,
  resolveSpellQuery,
  resolveSrdConflict,
  SPELL_TRANSLATIONS_ES,
  spellDisplayName,
  SRD_MANIFEST,
} from '../src/index.js';

describe('@dungeons/srd catalog & SRD 5.2.1 precedence', () => {
  it('loads pinned SRD 5.2.1 datasets with expected record counts', () => {
    expect(SRD_MANIFEST.srdVersion).toBe('5.2.1');
    expect(SRD_MANIFEST.license).toBe('CC-BY-4.0');
    expect(listConditions()).toHaveLength(15);
    expect(listSkills()).toHaveLength(18);
    expect(listEquipment().length).toBeGreaterThan(100);
    expect(listSpells().length).toBeGreaterThan(300);
    expect(listMonsters().length).toBeGreaterThan(300);
  });

  it('aligns all 15 conditions and 18 skills with @dungeons/rules schemas and Spanish text', () => {
    for (const cond of listConditions()) {
      expect(Condition5eSchema.safeParse(cond.index).success).toBe(true);
      expect(cond.nameEs.length).toBeGreaterThan(0);
      expect(cond.descriptionEs.length).toBeGreaterThan(0);
      expect(cond.rulesetVersion).toBe('5.2.1');
    }

    for (const skill of listSkills()) {
      expect(SkillSchema.safeParse(skill.ruleSkill).success).toBe(true);
      expect(skill.nameEs.length).toBeGreaterThan(0);
      expect(skill.descriptionEs.length).toBeGreaterThan(0);
      expect(skill.rulesetVersion).toBe('5.2.1');
    }
  });

  it('enforces SRD 5.2.1 precedence over conflicting 5.1 rules', () => {
    const exhaustion = getCondition('exhaustion');
    expect(exhaustion).toBeDefined();
    expect(exhaustion?.mechanicalMeta.d20TestPenaltyPerLevel).toBe(-2);
    expect(exhaustion?.descriptionEs).toContain('-2');

    const conflict = resolveSrdConflict(
      { rule: 'Exhaustion -2 per level (SRD 5.2.1)' },
      { rule: 'Exhaustion disadvantage table (SRD 5.1)' },
    );
    expect(conflict.rulesetVersion).toBe('5.2.1');
    expect(conflict.supersededLegacy51).toBe(true);
    expect(conflict.resolved.rule).toContain('SRD 5.2.1');
  });

  it('supports accent-insensitive Spanish and English lookupQueries', () => {
    const agot = lookupRules({ query: 'agotamiento' });
    expect(agot[0]?.index).toBe('exhaustion');

    const sigilo = lookupRules({ query: 'sigilo', category: 'skill' });
    expect(sigilo[0]?.index).toBe('stealth');

    const necro = lookupRules({ query: 'necrofago', category: 'monster' });
    expect(necro.some((r) => r.index === 'necrofago_de_rio')).toBe(true);

    const curar = lookupRules({ query: 'curar heridas', category: 'spell' });
    expect(curar[0]?.index).toBe('cure-wounds');

    const enExhaustion = lookupRules({ query: 'exhaustion' });
    expect(enExhaustion[0]?.index).toBe('exhaustion');

    const enScout = lookupRules({ query: 'scout', category: 'monster' });
    expect(enScout.some((r) => r.index === 'scout')).toBe(true);

    const enFireball = lookupRules({ query: 'fireball', category: 'spell' });
    expect(enFireball[0]?.index).toBe('fireball');
  });

  it('validates that every Aguas Quietas bestiary entry links to a real SRD 5.2.1 monster', () => {
    const creatures = listAguasQuietasCreatures();
    expect(creatures.length).toBeGreaterThanOrEqual(3);
    for (const c of creatures) {
      expect(c.srdBaseIndex, `Criatura sin srdBaseIndex: ${c.id}`).toBeDefined();
      const base = getMonster(c.srdBaseIndex!);
      expect(base, `Missing SRD base monster: ${c.srdBaseIndex}`).toBeDefined();
      expect(c.rulesetVersion).toBe('5.2.1');
    }
  });

  it('parses SRD cost strings into integer gold pieces (po) with >= 1 po floor', () => {
    expect(parseSrdCostToGold('50 gp')).toBe(50);
    expect(parseSrdCostToGold('1 pp')).toBe(10);
    expect(parseSrdCostToGold(' 25  GP ')).toBe(25);
    expect(parseSrdCostToGold('20 sp')).toBe(2);
    expect(parseSrdCostToGold('15 sp')).toBe(2);
    expect(parseSrdCostToGold('5 sp')).toBe(1);
    expect(parseSrdCostToGold('1 sp')).toBe(1);
    expect(parseSrdCostToGold('2 cp')).toBe(1);
    expect(parseSrdCostToGold('150 cp')).toBe(2);
    expect(parseSrdCostToGold('0.5 gp')).toBe(1);

    expect(parseSrdCostToGold(null)).toBeNull();
    expect(parseSrdCostToGold('')).toBeNull();
    expect(parseSrdCostToGold('   ')).toBeNull();
    expect(parseSrdCostToGold('0 gp')).toBeNull();
    expect(parseSrdCostToGold('-5 gp')).toBeNull();
    expect(parseSrdCostToGold('0 sp')).toBeNull();
    expect(parseSrdCostToGold('-1 pp')).toBeNull();
    expect(parseSrdCostToGold('free')).toBeNull();
    expect(parseSrdCostToGold('50')).toBeNull();
    expect(parseSrdCostToGold('50 gems')).toBeNull();
  });

  it('lists purchasable SRD equipment with Spanish names, categories, integer goldPrice, and combat metadata', () => {
    const allItems: PurchasableSrdItem[] = listPurchasableSrdEquipment();
    expect(allItems.length).toBeGreaterThan(100);
    expect(allItems.length).toBe(listEquipment().length);

    for (const item of allItems) {
      expect(Number.isInteger(item.goldPrice)).toBe(true);
      expect(item.goldPrice).toBeGreaterThanOrEqual(1);
      expect(item.nameEs.length).toBeGreaterThan(0);
      expect(item.categoryEs.length).toBeGreaterThan(0);
      expect(item.categoriesEs.length).toBeGreaterThan(0);
      expect(item.descriptionEs.length).toBeGreaterThan(0);
      expect(item.descriptionEs).not.toContain('Base AC:');
      expect(item.descriptionEs).not.toContain('Damage:');
      expect(item.rulesetVersion).toBe('5.2.1');
    }

    const longsword = allItems.find((i) => i.index === 'longsword');
    expect(longsword).toMatchObject({
      index: 'longsword',
      nameEs: 'Espada larga',
      categoryEs: 'Armas cuerpo a cuerpo marciales',
      goldPrice: 15,
      damageDice: '1d8',
      damageType: 'slashing',
      damageTypeEs: 'cortante',
      armorClassBase: null,
    });

    const plateArmor = allItems.find((i) => i.index === 'plate-armor');
    expect(plateArmor).toMatchObject({
      index: 'plate-armor',
      nameEs: 'Armadura de placas',
      categoryEs: 'Armadura pesada',
      goldPrice: 1500,
      armorClassBase: 18,
      damageDice: null,
    });

    const shield = allItems.find((i) => i.index === 'shield');
    expect(shield).toMatchObject({
      index: 'shield',
      nameEs: 'Escudo',
      categoryEs: 'Escudos',
      goldPrice: 10,
      armorClassBase: 2,
    });

    const torch = allItems.find((i) => i.index === 'torch');
    expect(torch).toMatchObject({
      index: 'torch',
      nameEs: 'Antorcha',
      categoryEs: 'Equipo de aventura',
      costText: '1 cp',
      goldPrice: 1,
    });

    const rations = allItems.find((i) => i.index === 'rations');
    expect(rations).toMatchObject({
      index: 'rations',
      nameEs: 'Raciones de viaje',
      costText: '5 sp',
      goldPrice: 1,
    });
  });

  it('respects limit bounds and returns a fresh array in listPurchasableSrdEquipment', () => {
    const topFive = listPurchasableSrdEquipment(5);
    expect(topFive).toHaveLength(5);

    expect(listPurchasableSrdEquipment(0)).toEqual([]);
    expect(listPurchasableSrdEquipment(-3)).toEqual([]);
    expect(listPurchasableSrdEquipment(Number.NaN)).toEqual([]);

    topFive.pop();
    expect(listPurchasableSrdEquipment(5)).toHaveLength(5);
  });

  it('has 100% unique Spanish translations for all SRD spells and aligns with CORE_SPELLS_521 (BUG-03)', () => {
    const spells = listSpells();
    const seenNames = new Map<string, string>();
    for (const sp of spells) {
      const tr = SPELL_TRANSLATIONS_ES[sp.index];
      expect(tr, `Missing SPELL_TRANSLATIONS_ES for ${sp.index}`).toBeDefined();
      expect(tr?.nameEs.trim().length, `Empty nameEs for ${sp.index}`).toBeGreaterThan(0);
      expect(sp.nameEs).toBe(tr!.nameEs);

      const lower = sp.nameEs.toLowerCase();
      expect(
        seenNames.has(lower),
        `Duplicate Spanish spell name "${sp.nameEs}" (${seenNames.get(lower)} vs ${sp.index})`,
      ).toBe(false);
      seenNames.set(lower, sp.index);
    }

    for (const core of Object.values(CORE_SPELLS_521)) {
      expect(SPELL_TRANSLATIONS_ES[core.id]?.nameEs).toBe(core.nameEs);
      expect(spellDisplayName(core.id)).toBe(core.nameEs);
    }

    expect(spellDisplayName('faerie-fire')).toBe('Fuego feérico');
    expect(spellDisplayName('fireball')).toBe('Bola de fuego');
    expect(spellDisplayName('detect-magic')).toBe('Detectar magia');
    expect(spellDisplayName('custom-unknown-spell')).toBe('custom-unknown-spell');
  });

  it('resolves English, Spanish, unaccented, article-stripped, prefix, and fuzzy spell queries (BUG-02)', () => {
    const okCases: Array<[string, string]> = [
      ['faerie-fire', 'faerie-fire'],
      ['fuego feerico', 'faerie-fire'],
      ['Fuego Feérico', 'faerie-fire'],
      ['fuego', 'faerie-fire'],
      ['Faerie Fire', 'faerie-fire'],
      ['fuego ferico', 'faerie-fire'],
      ['escudo de fe', 'shield-of-faith'],
      ['misil magico', 'magic-missile'],
      ['bola de fuego', 'fireball'],
      ['curar heridas', 'cure-wounds'],
    ];

    for (const [query, expectedIndex] of okCases) {
      const res = resolveSpellQuery(query);
      expect(res.ok, `Expected "${query}" to resolve to ${expectedIndex}`).toBe(true);
      if (res.ok) {
        expect(res.spell.index).toBe(expectedIndex);
      }
    }

    const unknownNear = resolveSpellQuery('fueguito fericooo');
    expect(unknownNear.ok).toBe(false);
    if (!unknownNear.ok) {
      expect(unknownNear.suggestions[0]?.index).toBe('faerie-fire');
    }
  });
});

describe('LOOK-01: lookup_rules endurecido', () => {
  it('encuentra por sinónimo en español ("veneno" -> poisoned)', () => {
    const res = lookupRulesDetailed({ query: 'veneno', category: 'condition' });
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0]?.index).toBe('poisoned');
    expect(res.hintEs).toBeUndefined();
  });

  it('resuelve frases naturales ("salvar contra miedo" -> frightened)', () => {
    const res = lookupRulesDetailed({ query: 'salvar contra miedo' });
    expect(res.results[0]?.index).toBe('frightened');
  });

  it('exige AND de tokens y descarta palabras vacías', () => {
    // Ambos tokens deben aparecer en la misma entrada (sinónimos + descripción).
    const res = lookupRulesDetailed({ query: 'veneno desventaja' });
    expect(res.results[0]?.index).toBe('poisoned');
    // Una combinación imposible no devuelve basura.
    const none = lookupRulesDetailed({ query: 'veneno bola de fuego' });
    expect(none.results).toHaveLength(0);
  });

  it('devuelve hintEs con el nombre más parecido ante un typo', () => {
    const res = lookupRulesDetailed({ query: 'frightend' });
    expect(res.results).toHaveLength(0);
    expect(res.hintEs).toBeTruthy();
    expect(res.hintEs).toContain('frightened');
  });

  it('resuelve por índice exacto sin pasar por el scoring', () => {
    const res = lookupRulesDetailed({ query: 'cualquier cosa', index: 'poisoned' });
    expect(res.results).toHaveLength(1);
    expect(res.results[0]?.index).toBe('poisoned');
    expect(res.results[0]?.nameEs).toBe('Envenenado');

    const fake = lookupRulesDetailed({ query: '', index: 'no-existe' });
    expect(fake.results).toHaveLength(0);
    expect(fake.hintEs).toBeTruthy();
  });

  it('mode "full" agrega detalles y los ataques del monstruo SRD; "summary" no', () => {
    const summary = lookupRulesDetailed({ query: 'goblin-warrior', index: 'goblin-warrior', mode: 'summary' });
    expect(summary.results[0]?.summaryEs.length).toBeLessThanOrEqual(261);
    expect(summary.results[0]?.detailsEs).toBeUndefined();

    const full = lookupRulesDetailed({ query: 'goblin-warrior', index: 'goblin-warrior', mode: 'full' });
    const details = full.results[0]?.detailsEs ?? '';
    expect(details.length).toBeGreaterThan(0);
    expect(details).toContain('Ataques:');
    expect(details).toContain('CR');
    // El resumen corto sigue disponible y acotado.
    expect((full.results[0]?.summaryEs ?? '').length).toBeLessThanOrEqual(261);
  });

  it('usa el bestiario inyectado del pack en vez de hardcodear criaturas (PACK-03)', () => {
    const custom = [
      {
        id: 'sombra_de_prueba',
        nameEs: 'Sombra de Prueba',
        srdBaseIndex: 'shadow',
        cr: 0.5,
        ac: 12,
        hp: 16,
        speedTextEs: '30 pies',
        abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
        skills: {},
        vulnerabilities: [],
        immunities: [],
        traitsEs: [],
        attacks: [
          {
            nameEs: 'Garra',
            kind: 'melee' as const,
            attackBonus: 4,
            damageDice: '1d6+2',
            damageType: 'slashing',
            rangeText: '5 pies',
          },
        ],
        rulesetVersion: '5.2.1',
      },
    ];

    const res = lookupRules(
      { query: 'sombra de prueba', category: 'monster' },
      { campaignCreatures: custom },
    );
    expect(res[0]?.index).toBe('sombra_de_prueba');

    // Con un pack inyectado, las criaturas de campaña del built-in no se mezclan
    // (el ghoul del SRD, cuyo nameEs es "Necrófago", sí sigue existiendo).
    const noCampaign = lookupRules(
      { query: 'necrofago', category: 'monster' },
      { campaignCreatures: custom },
    ).map((r) => r.index);
    expect(noCampaign).not.toContain('necrofago_de_rio');
    expect(noCampaign).toContain('ghoul');

    // Sin opciones, el default sale del AdventurePack built-in (una sola fuente).
    expect(
      lookupRules({ query: 'necrofago', category: 'monster' }).map((r) => r.index),
    ).toContain('necrofago_de_rio');
  });
});
