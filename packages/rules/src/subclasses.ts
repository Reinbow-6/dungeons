import type { CharacterClassId } from './types.js';

export interface SubclassFeatureTemplate {
  id: string;
  nameEs: string;
  descriptionEs: string;
}

export type SubclassId =
  | 'champion'
  | 'berserker'
  | 'thief'
  | 'hunter'
  | 'open_hand'
  | 'devotion'
  | 'life'
  | 'evoker'
  | 'lore'
  | 'land'
  | 'draconic'
  | 'fiend';

export interface SubclassSpec {
  id: SubclassId;
  classId: CharacterClassId;
  nameEs: string;
  summaryEs: string;
  featuresByLevel: Record<number, readonly SubclassFeatureTemplate[]>;
  bonusSpellsByLevel?: Record<number, readonly string[]>;
}

/**
 * Curated SRD 5.2.1 (CC-BY-4.0) subclasses — 1 official subclass per class,
 * structured as arrays per class so additional subclasses can be appended later
 * without changing callers or schemas.
 */
export const SUBCLASS_SPECS: Record<SubclassId, SubclassSpec> = {
  champion: {
    id: 'champion',
    classId: 'fighter',
    nameEs: 'Campeón',
    summaryEs:
      'Críticos mejorados en 19–20 y ventaja en Iniciativa y Atletismo.',
    featuresByLevel: {
      3: [
        {
          id: 'improved_critical',
          nameEs: 'Crítico mejorado',
          descriptionEs:
            'Tus ataques con armas y desarmados logran golpe crítico con un 19 o 20 natural.',
        },
        {
          id: 'remarkable_athlete',
          nameEs: 'Atleta notable',
          descriptionEs:
            'Tenés ventaja en tiradas de Iniciativa y en pruebas de Atletismo.',
        },
      ],
    },
  },
  berserker: {
    id: 'berserker',
    classId: 'barbarian',
    nameEs: 'Senda del Berserker',
    summaryEs:
      'Frenesí implacable: daño adicional masivo al combinar Furia y Ataque temerario.',
    featuresByLevel: {
      3: [
        {
          id: 'frenzy',
          nameEs: 'Frenesí',
          descriptionEs:
            'Mientras estás en Furia y usás Ataque temerario, el primer impacto de tu turno inflige +2d6 de daño adicional.',
        },
      ],
    },
  },
  thief: {
    id: 'thief',
    classId: 'rogue',
    nameEs: 'Ladrón',
    summaryEs:
      'Manos rápidas para usar objetos o Ayudar como Acción Adicional y agilidad vertical.',
    featuresByLevel: {
      3: [
        {
          id: 'fast_hands',
          nameEs: 'Manos rápidas',
          descriptionEs:
            'Podés usar Ayudar o administrar pociones/objetos como Acción Adicional.',
        },
        {
          id: 'second_story_work',
          nameEs: 'Trabajo de segunda planta',
          descriptionEs:
            'Trepar no consume movimiento adicional y saltás usando tu Destreza.',
        },
      ],
    },
  },
  hunter: {
    id: 'hunter',
    classId: 'ranger',
    nameEs: 'Cazador',
    summaryEs:
      'Matacolosos: castigás con +1d8 de daño a presas ya heridas.',
    featuresByLevel: {
      3: [
        {
          id: 'hunters_prey_colossus_slayer',
          nameEs: 'Presa del cazador: Matacolosos',
          descriptionEs:
            'Una vez por turno, al impactar a una criatura que ya perdió PG, sumás +1d8 de daño del arma.',
        },
      ],
    },
  },
  open_hand: {
    id: 'open_hand',
    classId: 'monk',
    nameEs: 'Guerrero de la Mano Abierta',
    summaryEs:
      'Técnicas de control marcial al desatar Ráfaga de golpes.',
    featuresByLevel: {
      3: [
        {
          id: 'open_hand_technique',
          nameEs: 'Técnica de Mano Abierta',
          descriptionEs:
            'Al usar Ráfaga de golpes, podés derribar (salv. DES), empujar 4,5 m (salv. FUE) o impedir reacciones al objetivo.',
        },
      ],
    },
  },
  devotion: {
    id: 'devotion',
    classId: 'paladin',
    nameEs: 'Juramento de Devoción',
    summaryEs:
      'Arma sagrada (+CAR al ataque con Canalizar divinidad) y conjuros de protección.',
    featuresByLevel: {
      3: [
        {
          id: 'sacred_weapon',
          nameEs: 'Arma sagrada',
          descriptionEs:
            'Usás Canalizar divinidad para imbuir tu arma y sumar tu modificador de Carisma (mín. +1) a las tiradas de ataque durante 1 minuto.',
        },
      ],
    },
    bonusSpellsByLevel: {
      3: ['protection-from-evil-and-good', 'shield-of-faith'],
      5: ['aid', 'zone-of-truth'],
    },
  },
  life: {
    id: 'life',
    classId: 'cleric',
    nameEs: 'Dominio de la Vida',
    summaryEs:
      'Curación superior con Discípulo de la Vida y Preservar la vida.',
    featuresByLevel: {
      3: [
        {
          id: 'disciple_of_life',
          nameEs: 'Discípulo de la Vida',
          descriptionEs:
            'Cada conjuro curativo de nivel 1+ restaura 2 + nivel del espacio de PG adicionales.',
        },
        {
          id: 'preserve_life',
          nameEs: 'Preservar la vida',
          descriptionEs:
            'Con Canalizar divinidad restaurás hasta 5 × tu nivel de Clérigo en PG (hasta la mitad de los PG máximos del objetivo).',
        },
      ],
    },
    bonusSpellsByLevel: {
      3: ['bless', 'cure-wounds', 'aid', 'lesser-restoration'],
    },
  },
  evoker: {
    id: 'evoker',
    classId: 'wizard',
    nameEs: 'Evocador',
    summaryEs:
      'Truco potente (mitad en salvación) y Esculpir conjuros para proteger aliados.',
    featuresByLevel: {
      3: [
        {
          id: 'potent_cantrip',
          nameEs: 'Truco potente',
          descriptionEs:
            'Tus trucos de salvación infligen mitad de daño incluso cuando el objetivo supera la salvación.',
        },
        {
          id: 'sculpt_spells',
          nameEs: 'Esculpir conjuros',
          descriptionEs:
            'Tus aliados quedan protegidos automáticamente del daño de tus conjuros de área de evocación.',
        },
      ],
    },
  },
  lore: {
    id: 'lore',
    classId: 'bard',
    nameEs: 'Colegio de la Sabiduría',
    summaryEs:
      'Palabras cortantes para penalizar tiradas enemigas y 3 competencias extra.',
    featuresByLevel: {
      3: [
        {
          id: 'bonus_proficiencies',
          nameEs: 'Competencias adicionales',
          descriptionEs:
            'Obtenés competencia en 3 habilidades adicionales a tu elección.',
        },
        {
          id: 'cutting_words',
          nameEs: 'Palabras cortantes',
          descriptionEs:
            'Como Reacción, gastás un uso de Inspiración bárdica para restar el dado a la próxima prueba o ataque de un enemigo.',
        },
      ],
    },
  },
  land: {
    id: 'land',
    classId: 'druid',
    nameEs: 'Círculo de la Tierra',
    summaryEs:
      'Ayuda de la tierra (2d6 daño o curación usando Forma salvaje) y conjuros de círculo.',
    featuresByLevel: {
      3: [
        {
          id: 'lands_aid',
          nameEs: 'Ayuda de la tierra',
          descriptionEs:
            'Gastás un uso de Forma salvaje para infligir 2d6 de daño necrótico (salv. CON mitad) o curar 2d6 PG a un aliado.',
        },
      ],
    },
    bonusSpellsByLevel: {
      3: ['aid', 'barkskin', 'burning-hands', 'misty-step'],
    },
  },
  draconic: {
    id: 'draconic',
    classId: 'sorcerer',
    nameEs: 'Linaje Dracónico',
    summaryEs:
      'Resiliencia dracónica: +1 PG máx. por nivel y CA sin armadura 10 + DES + CAR.',
    featuresByLevel: {
      3: [
        {
          id: 'draconic_resilience',
          nameEs: 'Resiliencia dracónica',
          descriptionEs:
            'Tu máximo de PG aumenta en +1 por nivel de Hechicero y tu CA sin armadura es 10 + mod. DES + mod. CAR.',
        },
      ],
    },
    bonusSpellsByLevel: {
      3: ['chromatic-orb', 'command'],
      5: ['alter-self', 'dragon-breath'],
    },
  },
  fiend: {
    id: 'fiend',
    classId: 'warlock',
    nameEs: 'El Infernal',
    summaryEs:
      'Bendición del Oscuro: obtenés PG temporales al derribar enemigos y magia ígnea.',
    featuresByLevel: {
      3: [
        {
          id: 'dark_ones_blessing',
          nameEs: 'Bendición del Oscuro',
          descriptionEs:
            'Al reducir un enemigo a 0 PG, obtenés mod. CAR + nivel de Brujo PG temporales (mín. 1).',
        },
      ],
    },
    bonusSpellsByLevel: {
      3: ['burning-hands', 'command', 'scorching-ray', 'suggestion'],
    },
  },
};

export function isSubclassId(value: string): value is SubclassId {
  return Object.prototype.hasOwnProperty.call(SUBCLASS_SPECS, value);
}

export function getSubclassesForClass(
  classId: CharacterClassId,
): SubclassSpec[] {
  return Object.values(SUBCLASS_SPECS).filter((s) => s.classId === classId);
}

export function getDefaultSubclassId(classId: CharacterClassId): SubclassId {
  const list = getSubclassesForClass(classId);
  return list[0]!.id;
}

export function isValidSubclassForClass(
  classId: CharacterClassId,
  subclassId: string,
): subclassId is SubclassId {
  if (!isSubclassId(subclassId)) return false;
  return SUBCLASS_SPECS[subclassId].classId === classId;
}
