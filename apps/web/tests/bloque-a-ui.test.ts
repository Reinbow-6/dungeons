import {
  CORE_SPELLS_521,
  createAguasQuietasInitialState,
  type Character,
  type CharacterClassId,
  type CombatState,
} from "@dungeons/rules";
import { getSpell } from "@dungeons/srd";
import { ThemeProvider } from "next-themes";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  CharacterCreatorDialog,
  getMaxWeaponMasteriesForClass,
} from "@/components/game/character-creator-dialog";
import {
  CombatRibbon,
  findNextCombatantIndex,
} from "@/components/game/combat-ribbon";
import { CombatTracker } from "@/components/game/combat-tracker";
import { GameSidebar } from "@/components/game/game-sidebar";
import {
  findActiveBonusDie,
  HybridCheckCard,
  parseDiceSpec,
} from "@/components/game/hybrid-check-card";
import {
  getLearnableSpells,
  LevelUpDialog,
} from "@/components/game/level-up-dialog";
import { buildMergedShopCatalog } from "@/components/game/shop-dialog";
import { TacticalBoard } from "@/components/game/tactical-board";
import { CHANGELOG_ENTRIES } from "@/components/game/welcome-dialogs";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createPresetCharacter } from "@/lib/game/presets";

const SensoryProviderForTest = SensoryUIProvider as React.ComponentType<{
  config?: { enabled?: boolean };
  children?: React.ReactNode;
}>;

function renderWithProviders(node: React.ReactNode): string {
  return renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { attribute: "class", defaultTheme: "dark" },
      React.createElement(
        SensoryProviderForTest,
        { config: { enabled: false } },
        React.createElement(TooltipProvider, null, node),
      ),
    ),
  );
}

describe("Bloque A UI regressions", () => {
  it("1. HybridCheckCard: findActiveBonusDie scopes spells correctly, skips 1d20 for heal/auto_hit/save, and parses multi-ray dice like 3×(2d6)", () => {
    const actorWithBothBuffs: Character = {
      ...createPresetCharacter("pc_seraphina", "hybrid"),
      activeEffects: [
        {
          id: "eff_guidance",
          slug: "spell:guidance",
          labelEs: "Guía",
          sourceActorId: "pc_seraphina",
          concentrationSpell: "Guía",
          durationRounds: 10,
          remainingRounds: 10,
          modifiers: [
            {
              slug: "spell:guidance",
              labelEs: "Guía",
              target: "check",
              value: 0,
              dice: "+1d4",
              type: "spell",
            },
          ],
          consumeOnUse: true,
        },
        {
          id: "eff_bless",
          slug: "spell:bless",
          labelEs: "Bendición",
          sourceActorId: "pc_seraphina",
          concentrationSpell: "Bendición",
          durationRounds: 10,
          remainingRounds: 10,
          modifiers: [
            {
              slug: "spell:bless",
              labelEs: "Bendición",
              target: "attack",
              value: 0,
              dice: "+1d4",
              type: "spell",
            },
            {
              slug: "spell:bless",
              labelEs: "Bendición",
              target: "save",
              value: 0,
              dice: "+1d4",
              type: "spell",
            },
          ],
        },
      ],
    };

    // Spell attack gets Bless (attack), NOT Guidance (check)
    const attackBonus = findActiveBonusDie(
      actorWithBothBuffs,
      "spell",
      "fire-bolt",
    );
    expect(attackBonus?.label).toBe("Bendición");
    expect(attackBonus?.dice).toBe("+1d4");

    // Non-attack spells (heal/save/auto_hit) do not get Guidance or Bless
    expect(
      findActiveBonusDie(actorWithBothBuffs, "spell", "cure-wounds"),
    ).toBeNull();
    expect(
      findActiveBonusDie(actorWithBothBuffs, "spell", "sacred-flame"),
    ).toBeNull();

    // Skill check gets Guidance
    const checkBonus = findActiveBonusDie(actorWithBothBuffs, "check");
    expect(checkBonus?.label).toBe("Guía");

    // Rendered attack spell card shows Bendición and NOT Guía
    const attackSpellHtml = renderWithProviders(
      React.createElement(HybridCheckCard, {
        campaignId: "camp-ui",
        sceneId: "scene-1",
        actorId: actorWithBothBuffs.id,
        actor: actorWithBothBuffs,
        actorName: actorWithBothBuffs.name,
        purpose: "spell",
        spellId: "fire-bolt",
        targetId: "goblin_1",
        targetName: "Goblin",
        targetAc: 15,
        onVerified: () => {},
      }),
    );
    expect(attackSpellHtml).toContain("Dado extra (Bendición)");
    expect(attackSpellHtml).not.toContain("Dado extra (Guía)");
    expect(attackSpellHtml).toContain("Tirá 1d20");

    // Heal / auto_hit / save spells ask directly for effect/healing dice (no 1d20)
    for (const [spellId, expectedSnippet] of [
      ["cure-wounds", "Dados de curación (2d8)"],
      ["magic-missile", "Dados de efecto (3×(1d4+1))"],
      ["burning-hands", "Dados de efecto (3d6)"],
    ] as const) {
      const html = renderWithProviders(
        React.createElement(HybridCheckCard, {
          campaignId: "camp-ui",
          sceneId: "scene-1",
          actorId: actorWithBothBuffs.id,
          actor: actorWithBothBuffs,
          actorName: actorWithBothBuffs.name,
          purpose: "spell",
          spellId,
          onVerified: () => {},
        }),
      );
      expect(html).toContain(expectedSnippet);
      expect(html).not.toContain("Tirá 1d20");
      expect(html).not.toContain("Dado físico d20");
    }

    // Multi-ray dice parser handles 3×(2d6) accurately instead of falling back to 1d6
    expect(parseDiceSpec("3×(2d6)")).toEqual({
      count: 6,
      sides: 6,
      label: "6d6",
    });
    expect(parseDiceSpec("3×(4d6)")).toEqual({
      count: 12,
      sides: 6,
      label: "12d6",
    });
    expect(parseDiceSpec("3×(1d4+1)")).toEqual({
      count: 3,
      sides: 4,
      label: "3d4",
    });
  });

  it("2a. LevelUpDialog: getLearnableSpells strictly gates CORE_SPELLS_521 and SRD spells by classId", () => {
    const casterClasses: CharacterClassId[] = [
      "bard",
      "cleric",
      "druid",
      "paladin",
      "ranger",
      "sorcerer",
      "warlock",
      "wizard",
    ];

    for (const classId of casterClasses) {
      const options = getLearnableSpells({
        classId,
        maxSlotLevel: 3,
        alreadyKnown: [],
        includeCantrips: true,
        includeLeveled: true,
      });
      expect(options.length).toBeGreaterThan(0);
      for (const opt of options) {
        const srd = getSpell(opt.id);
        expect(srd).toBeDefined();
        expect(srd?.classes).toContain(classId);
      }
    }

    const clericIds = new Set(
      getLearnableSpells({
        classId: "cleric",
        maxSlotLevel: 2,
        alreadyKnown: [],
        includeCantrips: true,
        includeLeveled: true,
      }).map((o) => o.id),
    );
    expect(clericIds.has("guiding-bolt")).toBe(true);
    expect(clericIds.has("cure-wounds")).toBe(true);
    expect(clericIds.has("fire-bolt")).toBe(false);
    expect(clericIds.has("magic-missile")).toBe(false);
    expect(clericIds.has("eldritch-blast")).toBe(false);
    expect(clericIds.has("scorching-ray")).toBe(false);

    const wizardIds = new Set(
      getLearnableSpells({
        classId: "wizard",
        maxSlotLevel: 2,
        alreadyKnown: [],
        includeCantrips: true,
        includeLeveled: true,
      }).map((o) => o.id),
    );
    expect(wizardIds.has("fire-bolt")).toBe(true);
    expect(wizardIds.has("scorching-ray")).toBe(true);
    expect(wizardIds.has("cure-wounds")).toBe(false);
    expect(wizardIds.has("guiding-bolt")).toBe(false);
    expect(wizardIds.has("divine-smite")).toBe(false);
    expect(wizardIds.has("hunters-mark")).toBe(false);

    // Sanity check: every CORE_SPELLS_521 spell has a valid SRD entry
    for (const coreId of Object.keys(CORE_SPELLS_521)) {
      expect(getSpell(coreId)).toBeDefined();
    }
  });

  it("2b. LevelUpDialog & GameSidebar: Milestone checkbox is gated by canUseMilestone (host / local only)", () => {
    const kael = {
      ...createPresetCharacter("pc_kael", "digital"),
      xp: 0,
    };

    const hostHtml = renderWithProviders(
      React.createElement(LevelUpDialog, {
        open: true,
        inline: true,
        character: kael,
        canUseMilestone: true,
        onOpenChange: () => {},
        onConfirm: async () => {},
      }),
    );
    expect(hostHtml).toContain("Subir por Hito (Milestone)");

    const guestHtml = renderWithProviders(
      React.createElement(LevelUpDialog, {
        open: true,
        inline: true,
        character: kael,
        canUseMilestone: false,
        onOpenChange: () => {},
        onConfirm: async () => {},
      }),
    );
    expect(guestHtml).not.toContain("Subir por Hito (Milestone)");

    // Non-host in remote room does not see dev Hito button in GameSidebar
    const baseState = createAguasQuietasInitialState({
      campaignId: "camp-milestone",
      sessionId: "sess-1",
      ruleset: "5e-full",
    });
    const guestSidebarHtml = renderWithProviders(
      React.createElement(GameSidebar, {
        open: true,
        onClose: () => {},
        campaignId: "camp-milestone",
        state: baseState,
        events: [],
        presets: [],
        activeActorId: "pc_kael",
        showDevEventLog: true,
        isHost: false,
        isRemoteRoom: true,
        onLevelUp: async () => {},
        onStartNewSession: async () => {},
        onToggleMode: async () => {},
        onRollback: async () => {},
      }),
    );
    expect(guestSidebarHtml).not.toContain("Subir de nivel por hito narrativo");
  });

  it("3. CharacterCreatorDialog: enables weaponMasteries for fighter (3), barbarian (2), paladin (2), rogue (2), and ranger (2)", () => {
    expect(getMaxWeaponMasteriesForClass("fighter")).toBe(3);
    expect(getMaxWeaponMasteriesForClass("barbarian")).toBe(2);
    expect(getMaxWeaponMasteriesForClass("paladin")).toBe(2);
    expect(getMaxWeaponMasteriesForClass("rogue")).toBe(2);
    expect(getMaxWeaponMasteriesForClass("ranger")).toBe(2);
    expect(getMaxWeaponMasteriesForClass("wizard")).toBe(0);
    expect(getMaxWeaponMasteriesForClass("cleric")).toBe(0);

    for (const [classId, max] of [
      ["fighter", 3],
      ["barbarian", 2],
      ["paladin", 2],
      ["rogue", 2],
      ["ranger", 2],
    ] as const) {
      const html = renderWithProviders(
        React.createElement(CharacterCreatorDialog, {
          open: true,
          inline: true,
          initialStep: 3,
          initialCustom: {
            name: "Heroe",
            speciesId: "human",
            classId,
            abilityMethod: "standard-array",
            baseAbilities: {
              str: 15,
              dex: 14,
              con: 13,
              int: 10,
              wis: 12,
              cha: 8,
            },
            chosenSkills:
              classId === "rogue"
                ? ["acrobatics", "stealth", "perception", "investigation"]
                : classId === "ranger"
                  ? ["perception", "stealth", "survival"]
                  : ["athletics", "perception"],
          },
          onOpenChange: () => {},
          onConfirm: () => {},
        }),
      );
      expect(html).toContain(`Maestría con armas (elegí hasta ${max})`);
      if (classId === "fighter") {
        expect(html).toContain("Estilo de combate (Guerrero Nv. 1)");
      } else {
        expect(html).not.toContain("Estilo de combate (Guerrero Nv. 1)");
      }
    }

    const wizardHtml = renderWithProviders(
      React.createElement(CharacterCreatorDialog, {
        open: true,
        inline: true,
        initialStep: 3,
        initialCustom: {
          name: "Mago",
          speciesId: "human",
          classId: "wizard",
          abilityMethod: "standard-array",
          baseAbilities: {
            str: 8,
            dex: 14,
            con: 13,
            int: 15,
            wis: 12,
            cha: 10,
          },
          chosenSkills: ["arcana", "investigation"],
        },
        onOpenChange: () => {},
        onConfirm: () => {},
      }),
    );
    expect(wizardHtml).not.toContain("Maestría con armas");
  });

  it("4. TacticalBoard: displays effective AC and effective speed (heavy armor STR penalty, conditions, activeEffects)", () => {
    const basePc = createPresetCharacter("pc_brenna", "digital");
    const weakenedBrenna: Character = {
      ...basePc,
      abilities: { ...basePc.abilities, str: 10 }, // < 15 minStr for plate / 13 for chain-mail
      equippedArmorId: "chain-mail",
      ac: 18,
      speed: 30,
      activeEffects: [
        {
          id: "eff_sof",
          slug: "spell:shield-of-faith",
          labelEs: "Escudo de la fe",
          sourceActorId: "pc_seraphina",
          durationRounds: 10,
          remainingRounds: 10,
          modifiers: [
            {
              slug: "spell:shield-of-faith",
              labelEs: "Escudo de la fe",
              target: "ac",
              value: 2,
              type: "spell",
            },
          ],
        },
      ],
    };

    const combat: CombatState = {
      active: true,
      round: 1,
      turnIndex: 0,
      combatants: [
        {
          id: weakenedBrenna.id,
          actorId: weakenedBrenna.id,
          name: weakenedBrenna.name,
          kind: "pc",
          initiative: 15,
          hp: { current: 12, max: 12 },
          ac: 18,
          speed: 30,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
          position: { x: 1, y: 1 },
        },
      ],
    };

    const html = renderWithProviders(
      React.createElement(TacticalBoard, {
        combat,
        characters: { [weakenedBrenna.id]: weakenedBrenna },
        initialSelectedId: weakenedBrenna.id,
      }),
    );

    // 18 + 2 (Shield of Faith) = 20; 30 ft - 10 ft (chain-mail minStr 13 vs STR 10) = 20 ft = 6 m
    expect(html).toContain("CA 20");
    expect(html).toContain("Vel 6 m");
    expect(html).not.toContain("CA 18");
    expect(html).not.toContain("Vel 9 m");

    // Immobilizing condition forces speed 0 m
    const grappledCombat: CombatState = {
      ...combat,
      combatants: [
        {
          ...combat.combatants[0]!,
          conditions: ["grappled"],
        },
      ],
    };
    const grappledHtml = renderWithProviders(
      React.createElement(TacticalBoard, {
        combat: grappledCombat,
        characters: {
          [weakenedBrenna.id]: {
            ...weakenedBrenna,
            conditions: ["grappled"],
          },
        },
        initialSelectedId: weakenedBrenna.id,
      }),
    );
    expect(grappledHtml).toContain("Vel 0 m");
  });

  it("5 & 6. CombatRibbon & CombatTracker: skip neutral and stable 0-HP PCs in 5e-full, and show temp HP on PCs", () => {
    const kael: Character = {
      ...createPresetCharacter("pc_kael", "digital"),
      hp: { current: 18, max: 22, temp: 7 },
    };
    const stableMiro: Character = {
      ...createPresetCharacter("pc_malakor", "digital"),
      id: "pc_miro",
      name: "Miro",
      hp: { current: 0, max: 16, temp: 0 },
      deathSaves: { successes: 3, failures: 0, stable: true },
    };

    const combat: CombatState = {
      active: true,
      round: 2,
      turnIndex: 0,
      combatants: [
        {
          id: "pc_kael",
          actorId: "pc_kael",
          name: "Kael",
          kind: "pc",
          initiative: 19,
          hp: { current: 18, max: 22 },
          ac: 16,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
        },
        {
          id: "npc_neutral",
          name: "Barquero neutral",
          kind: "neutral",
          initiative: 16,
          hp: { current: 10, max: 10 },
          ac: 11,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
        },
        {
          id: "pc_miro",
          actorId: "pc_miro",
          name: "Miro",
          kind: "pc",
          initiative: 12,
          hp: { current: 0, max: 16 },
          ac: 14,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
        },
        {
          id: "enemy_1",
          name: "Bandido",
          kind: "enemy",
          initiative: 8,
          hp: { current: 9, max: 11 },
          ac: 12,
          attacks: [],
          vulnerabilities: [],
          immunities: [],
          defeated: false,
        },
      ],
    };

    const characters = { pc_kael: kael, pc_miro: stableMiro };

    // In 5e-full, skips neutral (idx 1) and stable 0-HP PC (idx 2) -> lands on Bandido (idx 3)
    expect(
      findNextCombatantIndex(combat, { characters, ruleset: "5e-full" }),
    ).toBe(3);

    // In 5e-lite, skips neutral (idx 1) but does NOT skip stable 0-HP PC (idx 2)
    expect(
      findNextCombatantIndex(combat, { characters, ruleset: "5e-lite" }),
    ).toBe(2);

    const ribbonHtml = renderWithProviders(
      React.createElement(CombatRibbon, {
        combat,
        characters,
        ruleset: "5e-full",
      }),
    );
    expect(ribbonHtml).toContain(
      'data-combatant-id="enemy_1" data-combatant-state="next"',
    );
    expect(ribbonHtml).not.toContain("Barquero neutral");

    const trackerHtml = renderWithProviders(
      React.createElement(CombatTracker, {
        combat,
        characters,
        ruleset: "5e-full",
      }),
    );
    expect(trackerHtml).toContain("18/22");
    expect(trackerHtml).toContain("+7");
    expect(trackerHtml).toContain("PG");
  });

  it("7. ShopDialog: maps hide/half-plate/splint/ring-mail without duplicates and filters unsupported SRD weapons", () => {
    const catalog = buildMergedShopCatalog();
    const ids = new Set(catalog.items.map((i) => i.id));
    const canonicalKeys = catalog.items.map((i) => i.canonicalKey);

    // Canonical armors present once, no duplicate SRD *-armor versions
    for (const armorId of ["hide", "half-plate", "ring-mail", "splint"]) {
      expect(ids.has(armorId)).toBe(true);
      expect(canonicalKeys.filter((k) => k === armorId)).toHaveLength(1);
    }
    expect(ids.has("hide-armor")).toBe(false);
    expect(ids.has("half-plate-armor")).toBe(false);
    expect(ids.has("splint-armor")).toBe(false);

    // Unsupported SRD weapons outside STANDARD_5E_WEAPONS are filtered out
    for (const unsupportedWeapon of [
      "glaive",
      "halberd",
      "scimitar",
      "whip",
      "trident",
      "flail",
      "blowgun",
    ]) {
      expect(ids.has(unsupportedWeapon)).toBe(false);
    }

    // Supported standard weapons & ammo remain available
    expect(ids.has("longsword")).toBe(true);
    expect(ids.has("dagger")).toBe(true);
    expect(ids.has("shortbow")).toBe(true);
    expect(ids.has("arrows-20")).toBe(true);
  });

  it("8. Changelog: prepends 4 plain-Spanish Bloque A entries while keeping existing entries", () => {
    expect(CHANGELOG_ENTRIES.length).toBeGreaterThanOrEqual(8);
    expect(CHANGELOG_ENTRIES[0]?.tag).toBe("Modo Manual");
    expect(CHANGELOG_ENTRIES[1]?.tag).toBe("Combate");
    expect(CHANGELOG_ENTRIES[2]?.tag).toBe("Personaje");
    expect(CHANGELOG_ENTRIES[3]?.tag).toBe("Motor");
    expect(CHANGELOG_ENTRIES[4]?.tag).toBe("Nuevo");
    expect(CHANGELOG_ENTRIES[3]?.summary).toContain("DeepSeek V4.1 Flash (1214)");
  });

  it("9. HybridCheckCard: shows 2d20 for armor stealth disadvantage and renders one input per die on multi-die rolls", () => {
    const armoredVoyage: Character = {
      ...createPresetCharacter("pc_seraphina", "hybrid"),
      id: "pc_voyage",
      name: "Voyage",
      equippedArmorId: "chain-mail",
      activeEffects: [],
    };
    const stealthHtml = renderWithProviders(
      React.createElement(HybridCheckCard, {
        campaignId: "camp-ui",
        sceneId: "scene-1",
        actorId: armoredVoyage.id,
        actor: armoredVoyage,
        actorName: armoredVoyage.name,
        ruleset: "5e-full",
        purpose: "check",
        skill: "stealth",
        dc: 12,
        mode: "normal",
        onVerified: () => {},
      }),
    );
    expect(stealthHtml).toContain("Con desventaja");
    expect(stealthHtml).toContain("Tirá 2d20");
    expect(stealthHtml).toContain("Desventaja por armadura");
    expect(stealthHtml).toContain("Dado físico #1");
    expect(stealthHtml).toContain("Dado físico #2");

    const magicMissileHtml = renderWithProviders(
      React.createElement(HybridCheckCard, {
        campaignId: "camp-ui",
        sceneId: "scene-1",
        actorId: armoredVoyage.id,
        actor: armoredVoyage,
        actorName: armoredVoyage.name,
        purpose: "spell",
        spellId: "magic-missile",
        onVerified: () => {},
      }),
    );
    expect(magicMissileHtml).toContain("Dado #1");
    expect(magicMissileHtml).toContain("Dado #2");
    expect(magicMissileHtml).toContain("Dado #3");
    expect(magicMissileHtml).not.toContain("separados por coma");
    expect(magicMissileHtml).not.toContain("Ej: 6 o 4, 3");
  });
});
