import {
  getAdventureProgress,
  type AdventurePack,
  type AdventureProgress,
  type AlternativeEndingSpec,
  type EvaluatedEnding,
  type MainQuestSpec,
  type MainQuestStage,
} from '../adventure-pack.js';
import { AGUAS_QUIETAS_LOREBOOK } from '../lorebook.js';
import {
  createDefaultAuthority,
  type Character,
  type GameState,
  type RulesetProfile,
  type SceneDefinition,
} from '../types.js';

export type {
  AdventureProgress,
  AlternativeEndingSpec,
  EvaluatedEnding,
  MainQuestSpec,
  MainQuestStage,
};

/**
 * Grafo estructural original para la aventura introductoria "Aguas Quietas"
 * en perfil 5e lite (contenido 100% propio bajo SRD 5.2.1 CC-BY-4.0).
 */
export const AGUAS_QUIETAS_SCENES: Record<string, SceneDefinition> = {
  escena_01_orilla: {
    id: 'escena_01_orilla',
    titleEs: 'Orilla del Río Brumoso',
    shortLabelEs: 'Orilla del Río',
    baseTension: 28,
    summaryEs:
      'Islote de barro seco entre juncos junto al río fronterizo; exploradores ocultos vigilan desde la maleza.',
    narrativeHookEs:
      'Tras huir del asedio en la capital del sur, llegás al atardecer a un banco de tierra firme rodeado de ciénaga. El río es demasiado ancho para cruzarlo a nado y al este se eleva una columna de humo entre los árboles.',
    readAloudEs:
      'El río Brumoso se extiende como una lámina de estaño bajo un cielo sin sol. Los juncos crujen a tu espalda y, del otro lado del agua, la niebla se traga cualquier sonido que no sea tu propia respiración.',
    allowedTransitions: ['escena_02_batalla_orilla', 'escena_03_parlamento'],
    clues: [
      {
        id: 'pista_orilla_11',
        dc: 11,
        titleEs: 'Señales de humo controladas',
        descriptionEs:
          'El humo del este es seco y constante: proviene de un embarcadero organizado, no de un incendio del frente.',
        tacticalEffectEs:
          'Confirma que la barcaza del campamento es tu única vía viable para cruzar el río.',
      },
      {
        id: 'pista_orilla_14',
        dc: 14,
        titleEs: 'Brazaletes descosidos en los juncos',
        descriptionEs:
          'Los vigías arrancaron los emblemas militares de sus mangas: son desertores o milicia rota, no tropas del asedio.',
        tacticalEffectEs:
          'Abre margen para negociar apelando a su desconfianza hacia la capital; aporta al final alternativo Pacto de la Guardia Rota.',
      },
    ],
  },
  escena_02_batalla_orilla: {
    id: 'escena_02_batalla_orilla',
    titleEs: 'Escaramuza en la Orilla',
    shortLabelEs: 'Escaramuza',
    baseTension: 74,
    summaryEs:
      'Los exploradores se saben superados y buscan replegarse al campamento en tres rondas para dar la alarma.',
    readAloudEs:
      'Una flecha se clava en el barro a tus pies. Entre la maleza se mueven siluetas de capas empapadas y, del este, el humo se espesa de golpe.',
    allowedTransitions: ['escena_01_orilla', 'escena_05_asalto_campamento'],
    clues: [],
  },
  escena_03_parlamento: {
    id: 'escena_03_parlamento',
    titleEs: 'Parlamento en la Maleza',
    shortLabelEs: 'Parlamento',
    baseTension: 42,
    summaryEs:
      'Negociación tensa con los exploradores de la espesura: piden monedas o mano de obra para reparar el portón del muelle.',
    readAloudEs:
      'Un hombre de barba trenzada baja el arco a medias, sin soltarlo. «Este es un cruce de paso, forastero. Decí tu nombre y qué buscás antes de que alguien se arrepienta.»',
    allowedTransitions: ['escena_04_campamento', 'escena_02_batalla_orilla'],
    clues: [
      {
        id: 'pista_parlamento_13',
        dc: 13,
        titleEs: 'Temor a las patrullas del norte',
        descriptionEs:
          'Los exploradores vigilan el río con más nerviosismo que a vos: necesitan reforzar el portón antes del amanecer.',
        tacticalEffectEs:
          'Te da ventaja narrativa para ofrecer ayuda técnica en lugar de monedas.',
      },
    ],
  },
  escena_04_campamento: {
    id: 'escena_04_campamento',
    titleEs: 'El Campamento del Embarcadero',
    shortLabelEs: 'Campamento',
    baseTension: 48,
    summaryEs:
      'Aldea ribereña cercada por troncos atados con sogas y un portón quemado; una barcaza espera amarrada al muelle.',
    narrativeHookEs:
      'La empalizada se alza entre la niebla húmeda. Desde las pasarelas improvisadas, vigías con el rostro pintado siguen tus movimientos sin bajar los arcos.',
    readAloudEs:
      'La empalizada aparece entre la niebla como una mandíbula de troncos atados con sogas. El portón está negro de hollín y, desde las pasarelas, media docena de miradas pintadas siguen tus movimientos.',
    allowedTransitions: [
      'escena_06_comandante',
      'escena_04b_reparar_porton',
      'escena_05_asalto_campamento',
      'escena_04c_esclusa_boca',
    ],
    transitionRequirements: {
      // El atajo directo a la Comandante exige descubrir la pista del campamento;
      // las rutas de reparar el portón o asaltar/infiltrar quedan siempre abiertas (sin soft-lock).
      'escena_04_campamento>escena_06_comandante': {
        requiredClues: ['pista_camp_14'],
      },
    },
    clues: [
      {
        id: 'pista_camp_12',
        dc: 12,
        titleEs: 'Conteo de la guarnición',
        descriptionEs:
          'Distinguís con precisión cuántos arqueros vigilan los parapetos y el patio central.',
        tacticalEffectEs:
          'Evita subestimar o sobreestimar la fuerza activa del campamento.',
      },
      {
        id: 'pista_camp_14',
        dc: 14,
        titleEs: 'Aldea tomada por la fuerza',
        descriptionEs:
          'Las puertas de las cabañas muestran marcas de hollín reciente y manchas oscuras en los umbrales.',
        tacticalEffectEs:
          'Confirma que la guarnición ocupó un caserío civil y actúa a la defensiva.',
      },
      {
        id: 'pista_camp_16',
        dc: 16,
        titleEs: 'Trofeos militares en el muro',
        descriptionEs:
          'En un lienzo lateral cuelgan cascos de patrullas regulares del norte abollando la madera.',
        tacticalEffectEs:
          'Revela choques armados recientes contra tropas locales.',
      },
      {
        id: 'pista_camp_18',
        dc: 18,
        titleEs: 'Bajas ocultas en la enfermería',
        descriptionEs:
          'Por una rendija de la lona médica ves a varios combatientes gravemente heridos incapaces de sostener un arma.',
        tacticalEffectEs:
          'Asegura que esos combatientes no participarán si estalla un enfrentamiento.',
      },
    ],
  },
  escena_04b_reparar_porton: {
    id: 'escena_04b_reparar_porton',
    titleEs: 'Reparar el Portón',
    shortLabelEs: 'Portón',
    baseTension: 52,
    summaryEs:
      'Tres tareas técnicas para reforzar bisagras dobladas, una hoja partida y madera calcinada antes de acceder al muelle.',
    readAloudEs:
      'Las bisagras dobladas gimen cuando el viento las empuja. Astillas y olor a pólvora vieja salen de la base del portón: alguien voló esto a propósito y nadie quiso arreglarlo.',
    allowedTransitions: ['escena_06_comandante', 'escena_05_asalto_campamento'],
    clues: [
      {
        id: 'pista_porton_14',
        dc: 14,
        titleEs: 'Rastro de cargas alquímicas',
        descriptionEs:
          'El patrón de astillado en la base del portón indica una voladura controlada con pólvora o alquimia.',
        tacticalEffectEs:
          'Abre diálogo sobre el asalto previo al convoy y la suerte de los antiguos aldeanos.',
      },
      {
        id: 'pista_porton_16',
        dc: 16,
        titleEs: 'Grasa nueva en las amarras',
        descriptionEs:
          'Junto al portón, el sargento Ove huele a grasa de cadena y su bolsa tintinea: las amarras de la barcaza fueron engrasadas para un comprador que no es el campamento.',
        tacticalEffectEs:
          'Revela que el Sargento Ove vende la barcaza a contrabandistas; habilita su mente NPC y el final alternativo La Barcaza Sin Trampa.',
      },
    ],
  },
  escena_05_asalto_campamento: {
    id: 'escena_05_asalto_campamento',
    titleEs: 'Asalto o Infiltración al Campamento',
    shortLabelEs: 'Asalto',
    baseTension: 84,
    summaryEs:
      'Cruzar la empalizada por sigilo o fuerza hasta soltar las amarras de la barcaza bajo fuego de los defensores.',
    readAloudEs:
      'Las antorchas del campamento se encienden una tras otra. Se oyen órdenes a los gritos y el chasquido metálico de los arcos que se tensan en la oscuridad.',
    allowedTransitions: ['escena_07_travesia_barcaza'],
    clues: [],
  },
  escena_06_comandante: {
    id: 'escena_06_comandante',
    titleEs: 'La Comandante Mireia',
    shortLabelEs: 'Mireia',
    baseTension: 66,
    summaryEs:
      'Interrogatorio frente a la Comandante Mireia, agotada y recelosa de infiltrados del sur, pero más interesada en proteger a los suyos que en matar por odio.',
    readAloudEs:
      'La comandante Mireia te espera de pie junto a una mesa de mapas, la armadura abollada y el casco bajo el brazo. No te saluda: corre una figura de madera sobre el plano y pregunta, sin levantar la vista, cuántos hijos tiene tu familia.',
    allowedTransitions: [
      'escena_07_travesia_barcaza',
      'escena_05_asalto_campamento',
    ],
    clues: [
      {
        id: 'pista_mireia_14',
        dc: 14,
        titleEs: 'Órdenes selladas en la mesa de Mireia',
        descriptionEs:
          'Un pliego con sello real roto revela que Mireia desertó para sacar civiles del asedio, no para saquear la frontera.',
        tacticalEffectEs:
          'Desbloquea una salida diplomática decisiva con la Comandante y aporta al final alternativo Pacto de la Guardia Rota.',
      },
    ],
  },
  escena_07_travesia_barcaza: {
    id: 'escena_07_travesia_barcaza',
    titleEs: 'Travesía en Barcaza',
    shortLabelEs: 'Barcaza',
    baseTension: 88,
    summaryEs:
      'Cuatro rondas tirando de la cadena mientras necrófagos de río emergen de las aguas oscuras.',
    readAloudEs:
      'La barcaza cruje al despegarse del muelle. El agua se cierra sobre los remos y la niebla borra la orilla en menos de veinte pasos; atrás quedan las antorchas, cada vez más chicas.',
    allowedTransitions: ['escena_08_otra_orilla'],
    clues: [],
  },
  escena_08_otra_orilla: {
    id: 'escena_08_otra_orilla',
    titleEs: 'La Otra Orilla',
    shortLabelEs: 'Otra Orilla',
    baseTension: 14,
    summaryEs:
      'La barcaza toca tierra norte y los bosques fronterizos ofrecen resguardo temporal lejos del frente.',
    readAloudEs:
      'La proa toca tierra en la otra orilla. No cantan pájaros: sólo el goteo de la madera y un viento que huele a ceniza, aunque no se vea fuego en ninguna parte.',
    allowedTransitions: ['escena_09_vado_ceniza', 'escena_10_patrulla_norte'],
    clues: [
      {
        id: 'pista_norte_13',
        dc: 13,
        titleEs: 'Ceniza sin fuego',
        descriptionEs:
          'El olor a ceniza no viene del sur: sube del bosque norte, donde se ve el esqueleto de un carro volcado entre los pinos.',
        tacticalEffectEs:
          'Señala al convoy volado del norte y da pie a investigar la Patrulla del Vado.',
      },
      {
        id: 'pista_norte_15',
        dc: 15,
        titleEs: 'Botas claveteadas en el barro',
        descriptionEs:
          'Huellas recientes de botas militares del norte rodean el punto de desembarco: ya saben que la barcaza cruzó.',
        tacticalEffectEs:
          'Avisa que la Patrulla del Vado llegará a la orilla en minutos; permite preparar emboscada o salir al encuentro.',
      },
    ],
  },
  escena_04c_esclusa_boca: {
    id: 'escena_04c_esclusa_boca',
    titleEs: 'La Esclusa Hundida',
    shortLabelEs: 'Esclusa',
    baseTension: 55,
    summaryEs:
      'Pozo de piedra cubierto de musgo tras la empalizada: la cadena de la barcaza baja hasta la vieja esclusa del embarcadero.',
    readAloudEs:
      'Detrás de la empalizada el suelo cede hacia un pozo de piedra cubierto de musgo. Una cadena gruesa desaparece bajo el agua quieta y el aire huele a hierro viejo y grasa.',
    allowedTransitions: ['escena_04d_aljibe', 'escena_04_campamento'],
    clues: [
      {
        id: 'pista_esclusa_12',
        dc: 12,
        titleEs: 'La cadena pasa por la esclusa',
        descriptionEs:
          'La cadena de la barcaza entra en el agua junto a una compuerta de piedra: la vieja esclusa sigue conectada al mecanismo del muelle.',
        tacticalEffectEs:
          'Revela un acceso alternativo al mecanismo de la barcaza y un atajo hacia el muelle.',
      },
      {
        id: 'pista_esclusa_15',
        dc: 15,
        titleEs: 'Grasa en las compuertas',
        descriptionEs:
          'Las compuertas tienen grasa fresca y una cuerda anudada a una estaca: alguien usa este paso para contrabando.',
        tacticalEffectEs:
          'Vincula la esclusa con el trato del sargento Ove y permite moverse sin perderse en la oscuridad.',
      },
    ],
  },
  escena_04d_aljibe: {
    id: 'escena_04d_aljibe',
    titleEs: 'El Aljibe de la Esclusa',
    shortLabelEs: 'Aljibe',
    baseTension: 62,
    summaryEs:
      'Cámara inundada bajo la esclusa: una rueda de hierro y madera sobresale del agua negra y algo se mueve en el fondo.',
    readAloudEs:
      'El túnel desciende hasta un aljibe de agua negra. Una rueda de madera y hierro sobresale del estanque y, en el fondo, algo se mueve con un chapoteo lento.',
    allowedTransitions: ['escena_04e_compuertas', 'escena_04c_esclusa_boca'],
    clues: [
      {
        id: 'pista_aljibe_13',
        dc: 13,
        titleEs: 'Peaje de la vieja esclusa',
        descriptionEs:
          'Entre las baldosas flojas hay monedas oxidadas, una llave de hierro y cajas podridas del antiguo peaje.',
        tacticalEffectEs:
          'Da monedas y una llave para el trueque o el soborno; premia la exploración con oro.',
      },
      {
        id: 'pista_aljibe_16',
        dc: 16,
        titleEs: 'Rueda atascada',
        descriptionEs:
          'El mecanismo que iza la cadena está trabado por una rueda dentada: se puede girar con fuerza bruta o forzar con ganzúas o destreza manual.',
        tacticalEffectEs:
          'Abre la rueda de la compuerta (Fuerza/Atletismo CD 13 o Juego de manos/Destreza CD 13) para liberar la barcaza sin alarmar al campamento.',
      },
    ],
  },
  escena_04e_compuertas: {
    id: 'escena_04e_compuertas',
    titleEs: 'Las Compuertas del Dique',
    shortLabelEs: 'Compuertas',
    baseTension: 82,
    summaryEs:
      'La rueda cede y el agua se retira: en el fango de la compuerta abierta espera el Capataz Ahogado, con la cadena aún atada al brazo.',
    readAloudEs:
      'La rueda cede con un chirrido y el agua se retira de golpe. Entre el fango de la compuerta abierta, una silueta hinchada con la cadena aún atada al brazo se endereza y gira la cabeza hacia ti.',
    allowedTransitions: ['escena_04_campamento', 'escena_06_comandante'],
    clues: [
      {
        id: 'pista_compuerta_14',
        dc: 14,
        titleEs: 'La placa del capataz',
        descriptionEs:
          'La placa del ahogado muestra que era el encargado de la esclusa antes del asedio; la cadena de la barcaza queda libre.',
        tacticalEffectEs:
          'Confirma que la barcaza puede zarpar y abre el paso directo hacia la Comandante Mireia.',
      },
    ],
  },
  escena_09_vado_ceniza: {
    id: 'escena_09_vado_ceniza',
    titleEs: 'Vado Ceniza, el Puesto del Norte',
    shortLabelEs: 'Vado Ceniza',
    baseTension: 22,
    summaryEs:
      'Puesto fronterizo del norte con posada, herrería y tablón de anuncios: el lugar para descansar, comprar equipo y decidir qué hacer con Mireia.',
    narrativeHookEs:
      'Un puesto fronterizo del norte donde el grupo puede descansar, comprar equipo, escuchar rumores y decidir qué hace con Mireia antes de cerrar su viaje.',
    readAloudEs:
      'Vado Ceniza huele a leña mojada y pescado ahumado. Una posada de tablones grises, una herrería y un tablón de anuncios rodean una plaza de barro; la niebla del río no llega hasta aquí.',
    allowedTransitions: [
      'escena_08_otra_orilla',
      'escena_10_patrulla_norte',
      'escena_11_epilogo_vado',
    ],
    clues: [
      {
        id: 'pista_vado_12',
        dc: 12,
        titleEs: 'Tablón de recompensas',
        descriptionEs:
          'En el tablón de la posada hay un cartel con la recompensa por una desertora del embarcadero: nombre en blanco y una descripción que coincide con Mireia.',
        tacticalEffectEs:
          'Hace pública la cacería de Mireia: cobrar la recompensa o usarla para negociar con la patrulla.',
      },
      {
        id: 'pista_vado_15',
        dc: 15,
        titleEs: 'El precio de las barcazas',
        descriptionEs:
          'El posadero murmura que las barcazas subieron de precio porque un sargento del embarcadero vende el próximo cruce a contrabandistas.',
        tacticalEffectEs:
          'Conecta el trato del Sargento Ove con el Vado y habilita el final alternativo La Barcaza Sin Trampa.',
      },
    ],
  },
  escena_10_patrulla_norte: {
    id: 'escena_10_patrulla_norte',
    titleEs: 'La Patrulla del Vado',
    shortLabelEs: 'Patrulla',
    baseTension: 58,
    summaryEs:
      'El capitán Vela y sus lanceros interceptan al grupo con una orden de arresto contra Mireia firmada por el frente del sur.',
    readAloudEs:
      'Seis lanzas cortan el camino antes de llegar a la posada. Al frente, un capitán de capa gris desenrolla un pliego con el lacre roto y los mira como quien ya odia el trabajo que le tocó.',
    allowedTransitions: ['escena_09_vado_ceniza', 'escena_11_epilogo_vado'],
    clues: [
      {
        id: 'pista_patrulla_13',
        dc: 13,
        titleEs: 'Orden de arresto de Mireia',
        descriptionEs:
          'El capitán Vela lee una orden de arresto contra Mireia por deserción, firmada por un oficial del frente del sur, no del norte.',
        tacticalEffectEs:
          'Prueba que la orden persigue a Mireia por evacuar civiles; abre el final alternativo Testigo ante el Vado.',
      },
      {
        id: 'pista_patrulla_16',
        dc: 16,
        titleEs: 'La duda del capitán Vela',
        descriptionEs:
          'La orden no lleva sello del mando del norte y Vela duda: si le muestran pruebas de la evacuación, puede dejar pasar a Mireia.',
        tacticalEffectEs:
          'Permite negociar la libertad de Mireia con las órdenes selladas o los testigos de la enfermería.',
      },
    ],
  },
  escena_11_epilogo_vado: {
    id: 'escena_11_epilogo_vado',
    titleEs: 'El Cierre del Vado',
    shortLabelEs: 'Cierre',
    baseTension: 16,
    summaryEs:
      'El grupo deja atrás el embarcadero y decide su lugar en la frontera del norte.',
    readAloudEs:
      'La niebla del río queda atrás, del otro lado de las casas. En Vado Ceniza, el viaje del embarcadero se convierte en otra cosa: una deuda, una alianza o un nuevo rumbo hacia el bosque.',
    allowedTransitions: [],
    clues: [],
  },
};

export interface CreateAguasQuietasOptions {
  campaignId?: string;
  sessionId?: string;
  ruleset?: RulesetProfile;
  hybrid?: boolean;
}

export function createAguasQuietasInitialState(
  options: CreateAguasQuietasOptions = {},
): GameState {
  const campaignId = options.campaignId ?? 'camp_aguas_quietas';
  const sessionId = options.sessionId ?? 'sess_01';
  const ruleset: RulesetProfile = options.ruleset ?? '5e-lite';
  const hybrid = options.hybrid ?? false;

  const kael: Character = {
    id: 'pc_kael',
    name: 'Kael de Oakhaven',
    species: 'Elfo del Bosque',
    className: 'Explorador',
    level: 1,
    abilities: {
      str: 12, // +1
      dex: 16, // +3
      con: 12, // +1
      int: 14, // +2
      wis: 14, // +2
      cha: 10, // +0
    },
    skillProficiencies: {
      investigation: 'proficient', // +2 int +2 pb = +4
      perception: 'proficient', // +2 wis +2 pb = +4
      stealth: 'proficient', // +3 dex +2 pb = +5
      survival: 'proficient', // +2 wis +2 pb = +4
    },
    savingThrowProficiencies: ['str', 'dex'],
    hp: {
      current: 11,
      max: 11,
      temp: 0,
    },
    ac: 14,
    speed: 35,
    conditions: [],
    exhaustionLevel: 0,
    inventory: [
      { itemId: 'shortbow', name: 'Arco corto', quantity: 1 },
      { itemId: 'shortsword', name: 'Espada corta', quantity: 1 },
      { itemId: 'rations', name: 'Raciones de viaje', quantity: 3 },
    ],
    spellSlots: {},
    concentratingOn: null,
    authority: createDefaultAuthority(hybrid ? 'hybrid' : 'digital'),
    rollAuthority: hybrid ? 'player-declared' : 'engine-rolled',
  };

  return {
    campaignId,
    sessionId,
    adventureId: 'aguas-quietas',
    ruleset,
    sceneId: 'escena_01_orilla',
    lastSeq: 0,
    characters: {
      [kael.id]: kael,
    },
    flags: {},
    unlockedClues: {},
    scenes: AGUAS_QUIETAS_SCENES,
  };
}

export const AGUAS_INQUIETAS_QUEST: MainQuestSpec = {
  id: 'quest_aguas_inquietas',
  titleEs: 'Cruzar las Aguas Inquietas',
  objectiveEs:
    'Conseguí paso en la barcaza del Campamento del Embarcadero y cruzá el río fronterizo hacia la Otra Orilla antes de que el frente te alcance.',
  stages: [
    {
      id: 'stage_1_orilla',
      order: 1,
      titleEs: 'Salir de la Orilla',
      actTitleEs: 'Acto I · Huida en la Orilla',
      dramaticBeatEs: 'Planteamiento',
      goalEs: 'Superá o negociá con los vigías ocultos entre los juncos para llegar al campamento.',
      sceneIds: ['escena_01_orilla', 'escena_02_batalla_orilla', 'escena_03_parlamento'],
    },
    {
      id: 'stage_2_campamento',
      order: 2,
      titleEs: 'El Campamento del Embarcadero',
      actTitleEs: 'Acto II · El Embarcadero',
      dramaticBeatEs: 'Complicación',
      goalEs: 'Investigá la guarnición, repará el portón o prepará una infiltración hacia el muelle.',
      sceneIds: [
        'escena_04_campamento',
        'escena_04b_reparar_porton',
        'escena_04c_esclusa_boca',
        'escena_04d_aljibe',
        'escena_04e_compuertas',
      ],
    },
    {
      id: 'stage_3_decision',
      order: 3,
      titleEs: 'Asegurar la Barcaza',
      actTitleEs: 'Acto III · Punto de Quiebre',
      dramaticBeatEs: 'Crisis',
      goalEs: 'Enfrentá el interrogatorio de la Comandante Mireia o tomá la barcaza por fuerza o sigilo.',
      sceneIds: ['escena_05_asalto_campamento', 'escena_06_comandante'],
    },
    {
      id: 'stage_4_cruce',
      order: 4,
      titleEs: 'Travesía hacia la Otra Orilla',
      actTitleEs: 'Acto IV · El Cruce Final',
      dramaticBeatEs: 'Clímax y Resolución',
      goalEs: 'Sobreviví al cruce del río infestado de necrófagos y alcanzá tierra firme al norte.',
      sceneIds: ['escena_07_travesia_barcaza', 'escena_08_otra_orilla'],
    },
    {
      id: 'stage_5_vado',
      order: 5,
      titleEs: 'El Vado del Norte',
      actTitleEs: 'Acto V · La Otra Orilla',
      dramaticBeatEs: 'Resolución y gancho',
      goalEs: 'Decidí qué hacer con Mireia ante la Patrulla del Vado y cerrá tu viaje en Vado Ceniza.',
      sceneIds: [
        'escena_09_vado_ceniza',
        'escena_10_patrulla_norte',
        'escena_11_epilogo_vado',
      ],
    },
  ],
  endings: [
    {
      id: 'final_escape_niebla',
      titleEs: 'Escape en la Niebla',
      summaryEs:
        'Lográs cruzar el río dejando atrás el campamento sumido en la desconfianza.',
      isStandard: true,
      requiredClueGroups: [],
      hintEs: 'Final estándar al llegar a la Otra Orilla.',
    },
    {
      id: 'final_pacto_guardia_rota',
      titleEs: 'Pacto de la Guardia Rota',
      summaryEs:
        'Exponés que conocés la deserción humanitaria de Mireia; ella escolta el cruce y se convierte en aliada en el norte.',
      requiredClueGroups: [
        ['pista_orilla_14', 'pista_camp_14'],
        ['pista_mireia_14', 'pista_porton_14'],
      ],
      hintEs:
        'Descubrí pruebas sobre los desertores/aldea (Orilla o Campamento) y sobre las órdenes de Mireia o el portón.',
    },
    {
      id: 'final_verdad_convoy',
      titleEs: 'Verdad del Convoy Caído',
      summaryEs:
        'Atás cabos entre la voladura alquímica, los cascos del norte y la enfermería para evacuar a los sobrevivientes sin derramar sangre.',
      requiredClueGroups: [
        ['pista_camp_16'],
        ['pista_porton_14'],
        ['pista_camp_18'],
      ],
      hintEs:
        'Reuní 3 pistas clave del campamento y el portón (Trofeos militares, Cargas alquímicas y Bajas ocultas).',
    },
    {
      id: 'final_golpe_fantasma',
      titleEs: 'Golpe Fantasma',
      summaryEs:
        'Aprovechando el conteo exacto de vigías y sabiendo qué defensores están heridos, robás la barcaza sin dar alarma.',
      requiredClueGroups: [['pista_camp_12'], ['pista_camp_18']],
      hintEs:
        'Investigá el Campamento para obtener el Conteo de la guarnición y las Bajas ocultas en la enfermería.',
    },
    {
      id: 'final_testigo_vado',
      titleEs: 'Testigo ante el Vado',
      summaryEs:
        'Presentás ante el capitán Vela las pruebas de que Mireia desobedeció para evacuar civiles; la patrulla baja las lanzas y deja pasar al grupo.',
      requiredClueGroups: [
        ['pista_patrulla_13'],
        ['pista_mireia_14', 'pista_camp_18'],
      ],
      hintEs:
        'Descubrí la orden de arresto del Vado y reuní una prueba de la evacuación de Mireia (sus órdenes selladas o las bajas de la enfermería).',
    },
    {
      id: 'final_barcaza_sin_trampa',
      titleEs: 'La Barcaza Sin Trampa',
      summaryEs:
        'Desarmás el trato del sargento Ove con los contrabandistas; la barcaza queda para el campamento y el vado te recibe como socio.',
      requiredClueGroups: [['pista_porton_16'], ['pista_vado_15']],
      hintEs:
        'Descubrí la grasa nueva en las amarras del portón y el precio de las barcazas en el Vado.',
    },
  ],
};

export const AGUAS_QUIETAS_PACK: AdventurePack = {
  schemaVersion: 1,
  id: 'aguas-quietas',
  titleEs: 'Aguas Quietas',
  subtitleEs: 'Frontera del Río Brumoso · Aventura introductoria',
  worldSummaryEs: 'Frontera pantanosa del norte tras la caída de la capital del sur.',
  tonePromptEs:
    'Fantasía oscura realista: refugiados huyendo del frente, desconfianza entre facciones y decisiones morales grises sin respuestas fáciles.',
  recommendedLevels: { min: 1, max: 3 },
  recommendedRuleset: '5e-full',
  initialSceneId: 'escena_01_orilla',
  epilogueSceneIds: ['escena_11_epilogo_vado'],
  scenes: AGUAS_QUIETAS_SCENES,
  quest: AGUAS_INQUIETAS_QUEST,
  intro: {
    soloParagraphsEs: [
      'Tras huir del asedio en la capital del sur, llegás al atardecer a un banco de tierra firme rodeado de ciénaga. El río es demasiado ancho para cruzarlo a nado y al este se eleva una columna de humo entre los árboles.',
      'El agua oscura del río fronterizo arrastra ramas y ceniza, demasiado ancha y helada para cruzarla a nado. A tus pies el barro cruje bajo las botas, {{charName}}; entre los juncos altos creés distinguir el roce seco de madera tensada y figuras inmóviles midiendo cada uno de tus pasos. La iniciativa es tuya: ¿qué hacés?',
    ],
    groupParagraphsEs: [
      'Tras huir del asedio en la capital del sur, llegan al atardecer a un banco de tierra firme rodeado de ciénaga. El río es demasiado ancho para cruzarlo a nado y al este se eleva una columna de humo entre los árboles.',
      'El agua oscura del río fronterizo arrastra ramas y ceniza, demasiado ancha y helada para cruzarla a nado. Bajo las botas de **{{partyNames}}** el barro cruje entre los juncos altos; a lo lejos se distingue el roce seco de madera tensada y figuras inmóviles midiendo cada uno de sus pasos. La iniciativa es suya: ¿qué hacen?',
    ],
    suggestedActions: [
      {
        skill: 'Percepción',
        tone: 'blue',
        label: 'Escudriñar los juncos y la niebla antes de avanzar',
      },
      {
        skill: 'Persuasión',
        tone: 'violet',
        label: 'Alzar las manos y parlamentar con quienes vigilan desde la maleza',
      },
      {
        skill: 'Sigilo',
        tone: 'emerald',
        label: 'Deslizarte en silencio hacia la columna de humo al este',
      },
    ],
  },
  bestiary: [
    {
      id: 'explorador_espesura',
      nameEs: 'Explorador de la Espesura',
      srdBaseIndex: 'scout',
      creatureType: 'humanoid',
      // SRD 5.2.1 Multiattack (scout): "makes two attacks..."
      attacksPerAction: 2,
      cr: 0.5,
      ac: 13,
      hp: 16,
      speedTextEs: '9 m',
      abilities: { str: 11, dex: 14, con: 12, int: 11, wis: 13, cha: 11 },
      skills: { perception: 5, stealth: 5, survival: 5 },
      vulnerabilities: [],
      immunities: [],
      traitsEs: [
        'Ojos de la Ciénaga: ventaja en Sigilo al ocultarse entre maleza o niebla ribereña.',
        'Retirada Táctica: si se ve superado en la orilla, prioriza replegarse en 3 rondas para dar la alarma.',
      ],
      attacks: [
        {
          nameEs: 'Arco largo',
          kind: 'ranged',
          attackBonus: 4,
          damageDice: '1d8+2',
          damageType: 'piercing',
          rangeText: '45/180 m',
        },
        {
          nameEs: 'Espada corta',
          kind: 'melee',
          attackBonus: 4,
          damageDice: '1d6+2',
          damageType: 'piercing',
          rangeText: '1,5 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
    {
      id: 'necrofago_de_rio',
      nameEs: 'Necrófago de río',
      srdBaseIndex: 'ghoul',
      creatureType: 'undead',
      // SRD 5.2.1 Multiattack (ghoul): "makes two Bite attacks."
      attacksPerAction: 2,
      cr: 0.5,
      ac: 12,
      hp: 18,
      speedTextEs: '9 m, nadar 9 m',
      abilities: { str: 13, dex: 14, con: 10, int: 7, wis: 10, cha: 6 },
      skills: { stealth: 4 },
      vulnerabilities: ['fire'],
      immunities: ['poison'],
      conditionImmunities: ['poisoned'],
      traitsEs: [
        'Anfibio: puede respirar aire y permanecer sumergido bajo el río sin penalizaciones.',
        'Instinto Depredador: persigue presas hacia la orilla durante 1 ronda antes de volver a lo profundo.',
      ],
      attacks: [
        {
          nameEs: 'Garras fangosas',
          kind: 'melee',
          attackBonus: 4,
          damageDice: '1d6+2',
          damageType: 'slashing',
          rangeText: '1,5 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
    {
      id: 'comandante_mireia',
      nameEs: 'Comandante Mireia',
      srdBaseIndex: 'bandit-captain',
      creatureType: 'humanoid',
      // SRD 5.2.1 Multiattack (bandit-captain): dos ataques en cualquier combinación.
      attacksPerAction: 2,
      cr: 2,
      ac: 15,
      hp: 38,
      speedTextEs: '9 m',
      abilities: { str: 14, dex: 16, con: 14, int: 13, wis: 14, cha: 14 },
      savingThrows: { str: 4, con: 4 },
      skills: { insight: 4, perception: 4, stealth: 5 },
      vulnerabilities: [],
      immunities: [],
      traitsEs: [
        'Liderazgo Desgastado: mientras Mireia siga en pie, los Exploradores de la Espesura no huyen del campamento.',
        'Supervivencia sobre Odio: prefiere evitar bajas inútiles si comprueba que los viajeros no son espías del sur.',
      ],
      attacks: [
        {
          nameEs: 'Espada larga curva',
          kind: 'melee',
          attackBonus: 5,
          damageDice: '1d8+3',
          damageType: 'slashing',
          rangeText: '1,5 m',
        },
        {
          nameEs: 'Arco largo',
          kind: 'ranged',
          attackBonus: 5,
          damageDice: '1d8+3',
          damageType: 'piercing',
          rangeText: '45/180 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
    {
      id: 'patrullero_vado',
      nameEs: 'Patrullero del Vado',
      srdBaseIndex: 'scout',
      creatureType: 'humanoid',
      // SRD 5.2.1 Multiattack (scout): "makes two attacks..."
      attacksPerAction: 2,
      cr: 0.5,
      ac: 13,
      hp: 16,
      speedTextEs: '9 m',
      abilities: { str: 11, dex: 14, con: 12, int: 11, wis: 13, cha: 11 },
      skills: { perception: 5, stealth: 5, survival: 5 },
      vulnerabilities: [],
      immunities: [],
      traitsEs: [
        'Disciplina de Patrulla: no se retira mientras su capitán siga en pie.',
        'Ojos del Vado: ventaja en Percepción sobre embarcaciones y figuras que crucen el río.',
      ],
      attacks: [
        {
          nameEs: 'Arco largo',
          kind: 'ranged',
          attackBonus: 4,
          damageDice: '1d8+2',
          damageType: 'piercing',
          rangeText: '45/180 m',
        },
        {
          nameEs: 'Espada corta',
          kind: 'melee',
          attackBonus: 4,
          damageDice: '1d6+2',
          damageType: 'piercing',
          rangeText: '1,5 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
    {
      id: 'capitan_vela',
      nameEs: 'Capitán Vela',
      srdBaseIndex: 'spy',
      creatureType: 'humanoid',
      cr: 1,
      ac: 15,
      hp: 27,
      speedTextEs: '9 m',
      abilities: { str: 13, dex: 14, con: 13, int: 12, wis: 14, cha: 15 },
      skills: { insight: 4, perception: 4, persuasion: 4 },
      vulnerabilities: [],
      immunities: [],
      traitsEs: [
        'Voz de Mando: una vez por ronda puede dar ventaja a un patrullero que pueda oírlo (lo aplica el DM, no es automático).',
        'Duda de Conciencia: si le muestran pruebas de que Mireia evacuaba civiles, prefiere negociar antes que derramar sangre.',
      ],
      attacks: [
        {
          nameEs: 'Espada larga',
          kind: 'melee',
          attackBonus: 4,
          damageDice: '1d8+2',
          damageType: 'slashing',
          rangeText: '1,5 m',
        },
        {
          nameEs: 'Ballesta ligera',
          kind: 'ranged',
          attackBonus: 4,
          damageDice: '1d8+2',
          damageType: 'piercing',
          rangeText: '24/96 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
    {
      id: 'capataz_ahogado',
      nameEs: 'Capataz Ahogado',
      srdBaseIndex: 'zombie',
      creatureType: 'undead',
      cr: 1,
      ac: 13,
      hp: 32,
      speedTextEs: '9 m, nadar 9 m',
      abilities: { str: 15, dex: 10, con: 14, int: 6, wis: 8, cha: 5 },
      savingThrows: { wis: 1 },
      skills: {},
      vulnerabilities: ['fire'],
      immunities: ['poison'],
      conditionImmunities: ['poisoned'],
      traitsEs: [
        'Anfibio: puede respirar aire y permanecer sumergido sin penalizaciones.',
        'Cadena del Dique: su primer golpe acertado en cada combate puede arrastrar al objetivo 1,5 m hacia el agua sin daño adicional (lo aplica el DM en tablero con move_combatant, no es automático).',
      ],
      attacks: [
        {
          nameEs: 'Presa fría',
          kind: 'melee',
          attackBonus: 4,
          damageDice: '1d8+2',
          damageType: 'bludgeoning',
          rangeText: '1,5 m',
        },
        {
          nameEs: 'Gancho oxidado',
          kind: 'melee',
          attackBonus: 4,
          damageDice: '1d6+2',
          damageType: 'slashing',
          rangeText: '3 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
    {
      id: 'sargento_ove',
      nameEs: 'Sargento Ove',
      srdBaseIndex: 'bandit',
      creatureType: 'humanoid',
      cr: 0.25,
      ac: 13,
      hp: 11,
      speedTextEs: '9 m',
      abilities: { str: 11, dex: 13, con: 11, int: 12, wis: 10, cha: 12 },
      skills: { deception: 3, insight: 2, stealth: 3 },
      vulnerabilities: [],
      immunities: [],
      traitsEs: [
        'Cobarde: si queda con 5 PG o menos, se rinde o huye hacia la boca del muelle.',
        'Traficante: conoce el trato con los contrabandistas y cuánto falta para que lleguen al alba.',
      ],
      attacks: [
        {
          nameEs: 'Espada corta',
          kind: 'melee',
          attackBonus: 3,
          damageDice: '1d6+1',
          damageType: 'piercing',
          rangeText: '1,5 m',
        },
        {
          nameEs: 'Ballesta ligera',
          kind: 'ranged',
          attackBonus: 3,
          damageDice: '1d8+1',
          damageType: 'piercing',
          rangeText: '24/96 m',
        },
      ],
      rulesetVersion: '5.2.1',
    },
  ],
  lorebook: [...AGUAS_QUIETAS_LOREBOOK],
  npcMinds: [
    {
      id: 'comandante_mireia',
      nameEs: 'Comandante Mireia',
      roleEs: 'Líder de la guarnición del embarcadero',
      activeSceneIds: ['escena_06_comandante'],
      triggerKeywords: ['mireia', 'comandante', 'jefa', 'barcaza', 'ordenes'],
      knowsEs:
        'Sabe que su tropa está mermada por bajas y que las patrullas del norte y del sur los persiguen.',
      doesNotKnowEs:
        'Ignora qué descubriste en la orilla o en la enfermería salvo que se lo digas explícitamente.',
      wantsEs:
        'Proteger a los civiles refugiados bajo su mando y evitar espías del asedio en el cruce.',
      hidesEs:
        'Desertó con órdenes reales rotas para evacuar civiles; mantiene una fachada dura para ocultar que casi no le quedan combatientes sanos.',
      defaultAttitudeEs:
        'Cautelosa, agotada y pragmática; respeta la franqueza y la utilidad.',
      attitudeRules: [
        {
          requiresClueId: 'pista_mireia_14',
          attitudeEs:
            'Recelosa al inicio, pero dispuesta a pactar si le demostrás que conocés sus verdaderas órdenes.',
        },
        {
          requiresCombat: true,
          attitudeEs: 'Muy hostil y a la defensiva por el choque armado previo.',
        },
      ],
    },
    {
      id: 'exploradores_espesura',
      nameEs: 'Exploradores de la Espesura',
      roleEs: 'Vigías y milicia fronteriza',
      activeSceneIds: [
        'escena_01_orilla',
        'escena_02_batalla_orilla',
        'escena_03_parlamento',
        'escena_04b_reparar_porton',
      ],
      triggerKeywords: [
        'explorador',
        'exploradores',
        'vigia',
        'vigias',
        'arquero',
        'juncos',
        'maleza',
        'porton',
      ],
      knowsEs:
        'Conocen los senderos de la ciénaga, el estado dañado del portón y que Mireia controla la única barcaza.',
      doesNotKnowEs:
        'Desconocen el contenido de las órdenes selladas de Mireia y los planes del frente al sur.',
      wantsEs:
        'Evitar una emboscada, conseguir manos para reparar el portón o monedas sin perder hombres.',
      hidesEs:
        'Se quitaron las insignias del ejército y temen una incursión nocturna desde el río.',
      defaultAttitudeEs:
        'Desconfiados, arcos tensados, midiendo si sos espía o refugiado.',
      attitudeRules: [
        {
          requiresCombat: true,
          attitudeEs:
            'Alarma máxima: buscan replegarse al campamento para avisar a Mireia.',
        },
        {
          requiresClueId: 'pista_orilla_14',
          attitudeEs:
            'Nerviosos pero negociables si les hablás como sobreviviente y no como soldado.',
        },
        {
          requiresClueId: 'pista_parlamento_13',
          attitudeEs:
            'Nerviosos pero negociables si les hablás como sobreviviente y no como soldado.',
        },
      ],
    },
    {
      id: 'aldeanos_ocultos',
      nameEs: 'Sobrevivientes de la Enfermería',
      roleEs: 'Heridos y antiguos civiles del caserío',
      activeSceneIds: [],
      triggerKeywords: ['enfermeria', 'heridos', 'aldeanos', 'civiles', 'lona'],
      revealInSceneWhenAnyClue: {
        sceneId: 'escena_04_campamento',
        clueIds: ['pista_camp_18', 'pista_camp_14'],
      },
      knowsEs:
        'Saben cuántos defensores están fuera de combate y recuerdan la voladura del portón.',
      doesNotKnowEs: 'No saben quién sos ni qué acordaste fuera de la empalizada.',
      wantsEs: 'Cruzar el río con vida sin quedar atrapados en otro tiroteo.',
      hidesEs:
        'Guarda silencio por miedo a represalias si estalla un motín en el campamento.',
      defaultAttitudeEs:
        'Temerosos pero agradecidos ante cualquier muestra de curación o compasión.',
    },
    {
      id: 'sargento_ove',
      nameEs: 'Sargento Ove',
      roleEs: 'Sargento del campamento, el Topo',
      activeSceneIds: ['escena_04_campamento', 'escena_04b_reparar_porton'],
      triggerKeywords: ['ove', 'sargento', 'topo', 'contrabandistas', 'amarras', 'barcaza'],
      knowsEs:
        'Sabe cuántos defensores sanos quedan, el estado real del portón y cuándo llegan los contrabandistas que compran la barcaza.',
      doesNotKnowEs:
        'No sabe que el grupo descubrió su trato salvo que se lo digan o le muestren la pista de la grasa.',
      wantsEs:
        'Entregar la barcaza a los contrabandistas al alba y huir con su parte del dinero.',
      hidesEs:
        'Cobra de los contrabandistas de la ciénaga por engrasar las amarras y distraer a los vigías.',
      defaultAttitudeEs: 'Servicial y charlatán; mide cuánto oro llevan encima.',
      attitudeRules: [
        {
          requiresClueId: 'pista_porton_16',
          attitudeEs:
            'Nervioso y a la defensiva; busca excusas para alejarse hacia el muelle.',
        },
        {
          requiresCombat: true,
          attitudeEs: 'Huye hacia el muelle si puede; se rinde si lo acorralan.',
        },
      ],
    },
    {
      id: 'hermana_bruna',
      nameEs: 'Hermana Bruna',
      roleEs: 'Sanadora civil de la enfermería',
      activeSceneIds: ['escena_04_campamento', 'escena_04b_reparar_porton'],
      triggerKeywords: ['bruna', 'sanadora', 'enfermeria', 'heridos', 'lona', 'vendajes'],
      revealInSceneWhenAnyClue: {
        sceneId: 'escena_04_campamento',
        clueIds: ['pista_camp_18', 'pista_camp_14'],
      },
      knowsEs:
        'Atiende a los heridos y sabe cuántos defensores no volverán a luchar; recuerda la voladura del portón y a los aldeanos del caserío.',
      doesNotKnowEs:
        'No conoce el trato del sargento Ove ni los planes de Mireia.',
      wantsEs:
        'Evacuar a los heridos y a los niños antes de que llegue el frente.',
      hidesEs:
        'Teme que Mireia sepa que la enfermería no tiene medicinas desde hace días.',
      defaultAttitudeEs:
        'Cansada pero firme; agradece cualquier ayuda con los heridos.',
      attitudeRules: [
        {
          requiresClueId: 'pista_porton_16',
          attitudeEs:
            'Habla en voz baja: sospecha del sargento Ove y pide que no la delaten.',
        },
      ],
    },
    {
      id: 'capitan_vela',
      nameEs: 'Capitán Vela',
      roleEs: 'Capitán de la Patrulla del Vado',
      activeSceneIds: ['escena_10_patrulla_norte', 'escena_09_vado_ceniza'],
      triggerKeywords: ['vela', 'patrulla', 'capitan', 'arresto', 'orden', 'vado'],
      knowsEs:
        'Cumple una orden de arresto contra Mireia por deserción y sabe que la barcaza cruzó el río.',
      doesNotKnowEs:
        'No sabe si Mireia desertó por cobardía o para salvar civiles; desconoce el trato del sargento Ove.',
      wantsEs:
        'Asegurar que nadie desembarque en el norte sin revisión y cumplir la orden sin sangre si es posible.',
      hidesEs:
        'Desconfía del lacre roto de la orden y del oficial del frente que la firmó.',
      defaultAttitudeEs: 'Formal, seco y suspicaz; cumple la orden aunque le desagrade.',
      attitudeRules: [
        {
          requiresClueId: 'pista_patrulla_16',
          attitudeEs:
            'Dispuesto a escuchar pruebas y a dejar pasar a Mireia si se las muestran.',
        },
        {
          requiresClueId: 'pista_mireia_14',
          attitudeEs:
            'Sorprendido al ver las órdenes selladas; baja la voz y ofrece un trato.',
        },
      ],
    },
    {
      id: 'contrabandista_nicasio',
      nameEs: 'Nicasio, el del Bote',
      roleEs: 'Contrabandista de la ciénaga',
      activeSceneIds: ['escena_04c_esclusa_boca', 'escena_09_vado_ceniza'],
      triggerKeywords: ['nicasio', 'contrabandista', 'bote', 'cienaga', 'grasa', 'precio'],
      knowsEs:
        'Conoce los senderos de la ciénaga, el aljibe de la esclusa y quién compra barcazas robadas.',
      doesNotKnowEs:
        'No sabe quiénes son ni cuánto oro llevan hasta que negocian.',
      wantsEs: 'Cobrar por cada bote o barcaza que pasa sin preguntas.',
      hidesEs:
        'Le vende el próximo cruce al sargento Ove y se lleva una parte.',
      defaultAttitudeEs: 'Bromista y cínico; nunca da nada gratis.',
      attitudeRules: [
        {
          requiresClueId: 'pista_vado_15',
          attitudeEs:
            'Sabe que lo tienen atado al precio del vado; ofrece un trato a regañadientes.',
        },
      ],
    },
  ],
};

export const BUILTIN_ADVENTURE_PACKS: Record<string, AdventurePack> = {
  [AGUAS_QUIETAS_PACK.id]: AGUAS_QUIETAS_PACK,
};

export function getAguasInquietasProgress(state: GameState): AdventureProgress {
  return getAdventureProgress(state, AGUAS_QUIETAS_PACK);
}
