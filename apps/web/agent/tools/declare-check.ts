import { tool } from "ai";
import { z } from "zod";

import { CheckTargetZod, RollModeZod } from "./runtime";

/**
 * Human-in-the-loop tool for Hybrid Mode ("el papel manda en el personaje").
 * Has NO execute(): the UI collects physical d20 dieResults + declaredTotal via
 * keyboard, verifies them via POST /api/game/declare-check, and returns the
 * verified output via addToolOutput.
 */
export const declareCheckTool = tool({
  description:
    "Solicita al jugador que tire su dado físico real e ingrese el resultado por teclado (Modo Manual). Nunca envíes números de dado ni totales. Usá purpose: 'check' (pruebas de habilidad), 'investigate' (buscar pistas), 'save' (salvación de característica pasando str|dex|con|int|wis|cha en skill), 'attack' (ataques en combate pasando targetId y opcionalmente attackId; si acierta la UI pide el daño en un segundo paso), 'initiative' (iniciativa al iniciar combate), 'damage' (daño suelto pasando targetId y diceExpression; SIEMPRE requiere targetId — nunca lo uses para dados de curación ni de rasgos), 'death_save' (salvación contra la muerte en 0 PG), 'spell' (conjuros con tirada de ataque, daño o curación pasando spellId y opcionalmente targetId/slotLevel) o 'short_rest' (Dados de Golpe en descanso corto pasando opcionalmente hitDiceToSpend). PROHIBIDO usar declare_check para preguntar qué hace un PJ en su turno o con dc < 5 (para pedir decisión usá ask_user o narración). IMPORTANTE: bonificadores como Guía (+1d4) o Bendición (+1d4) los aplica el motor y NO dan ventaja (dejá mode: 'normal').",
  inputSchema: z
    .object({
      sceneId: z.string().min(1),
      actorId: z.string().min(1),
      skill: CheckTargetZod.optional().describe(
        "Habilidad o característica (obligatorio para 'check', 'investigate' y 'save').",
      ),
      purpose: z
        .enum([
          "check",
          "investigate",
          "save",
          "attack",
          "initiative",
          "damage",
          "death_save",
          "spell",
          "short_rest",
        ])
        .optional()
        .describe(
          "Tipo de tirada física: 'check' (defecto), 'investigate', 'save', 'attack', 'initiative', 'damage', 'death_save', 'spell' o 'short_rest'.",
        ),
      targetId: z
        .string()
        .min(1)
        .optional()
        .describe("Para purpose: 'attack', 'damage' o 'spell'. ID del objetivo."),
      attackId: z
        .string()
        .min(1)
        .optional()
        .describe("Opcional para purpose: 'attack'. ID del arma o ataque a usar."),
      spellId: z
        .string()
        .min(1)
        .optional()
        .describe("Solo para purpose: 'spell'. Slug del conjuro (p. ej. 'fire-bolt', 'cure-wounds')."),
      slotLevel: z
        .number()
        .int()
        .min(0)
        .max(9)
        .optional()
        .describe("Opcional para purpose: 'spell'. Nivel de espacio de conjuro usado."),
      hitDiceToSpend: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional()
        .describe("Opcional para purpose: 'short_rest'. Cantidad de Dados de Golpe a gastar (defecto 1)."),
      diceExpression: z
        .string()
        .min(1)
        .optional()
        .describe("Solo para purpose: 'damage'. Expresión de dados (p. ej. '1d8+3', '2d6')."),
      damageType: z
        .string()
        .min(1)
        .optional()
        .describe("Opcional para purpose: 'damage'. Tipo de daño (p. ej. 'slashing', 'fire')."),
      actionCost: z
        .enum(["action", "bonus_action", "reaction", "free"])
        .optional()
        .describe(
          "Solo para purpose: 'attack'. Costo en economía de acciones (por defecto 'action'; usá 'bonus_action' para ataque con arma secundaria o 'reaction' para ataque de oportunidad).",
        ),
      keepTurn: z
        .boolean()
        .optional()
        .describe(
          "Opcional para purpose: 'attack'. Pasá true si el PJ declaró además una Acción Adicional en el mismo turno.",
        ),
      dc: z.number().int().min(5).max(40).optional(),
      dcRef: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Opcional. SOLO usar con un ID exacto de pista de la escena actual (p. ej. pista_camp_12). Nunca pongas descripciones ni texto libre; para pruebas generales usá solo dc.",
        ),
      mode: RollModeZod.default("normal"),
      promptEs: z
        .string()
        .min(1)
        .describe(
          "Instrucción breve en español indicando qué d20 tirar en la mesa física (no digas 'sumá +X' ni 'con ventaja' por Guía/Bendición, el motor suma los modificadores y +1d4 automáticamente).",
        ),
    })
    .strict()
    .refine(
      (d) =>
        d.purpose === "investigate" ||
        d.purpose === "attack" ||
        d.purpose === "initiative" ||
        d.purpose === "damage" ||
        d.purpose === "death_save" ||
        d.purpose === "spell" ||
        d.purpose === "short_rest" ||
        d.dc !== undefined ||
        d.dcRef !== undefined,
      {
        message:
          "Debés indicar una CD numérica (`dc`), una referencia de escena (`dcRef`) o un `purpose` que no requiera CD.",
      },
    )
    .refine(
      (d) => (d.purpose !== "attack" && d.purpose !== "damage") || Boolean(d.targetId),
      {
        message: "Para `purpose: \"attack\"` o `\"damage\"` debés indicar `targetId`.",
      },
    )
    .refine(
      (d) => d.purpose !== "damage" || Boolean(d.diceExpression),
      {
        message: "Para `purpose: \"damage\"` debés indicar `diceExpression` (p. ej. '1d8+3').",
      },
    )
    .refine(
      (d) => d.purpose !== "spell" || Boolean(d.spellId),
      {
        message: "Para `purpose: \"spell\"` debés indicar `spellId`.",
      },
    )
    .refine(
      (d) =>
        d.purpose === "attack" ||
        d.purpose === "initiative" ||
        d.purpose === "damage" ||
        d.purpose === "death_save" ||
        d.purpose === "spell" ||
        d.purpose === "short_rest" ||
        Boolean(d.skill),
      {
        message: "Debés indicar `skill` (habilidad o característica).",
      },
    ),
  outputSchema: z.object({
    ok: z.boolean().optional(),
    code: z.string().optional(),
    cancelled: z.boolean().optional(),
    cancelReason: z
      .enum(["cancelled", "timeout", "aborted_on_error"])
      .optional(),
    messageEs: z.string().optional(),
    purpose: z
      .enum([
        "check",
        "investigate",
        "save",
        "attack",
        "initiative",
        "damage",
        "death_save",
        "spell",
        "short_rest",
      ])
      .optional(),
    diceExpression: z.string().optional(),
    checkId: z.string(),
    skill: z.string(),
    dc: z.number().int(),
    dcRef: z.string().optional(),
    declaredTotal: z.number().int(),
    dieResults: z.array(z.number().int()),
    naturalRoll: z.number().int(),
    expectedModifier: z.number().int(),
    bonusDieRoll: z.number().int().optional(),
    success: z.boolean(),
    margin: z.number().int(),
    targetId: z.string().optional(),
    targetName: z.string().optional(),
    attackNameEs: z.string().optional(),
    spellNameEs: z.string().optional(),
    hit: z.boolean().optional(),
    isCritical: z.boolean().optional(),
    damageApplied: z.number().int().optional(),
    damageType: z.string().optional(),
    damageRolls: z.array(z.number().int()).optional(),
    healingApplied: z.number().int().optional(),
    targetHpAfter: z.number().int().optional(),
    targetDefeated: z.boolean().optional(),
    nextActiveCombatantName: z.string().optional(),
    unlockedClues: z
      .array(
        z.object({
          id: z.string(),
          dc: z.number().int(),
          titleEs: z.string(),
          descriptionEs: z.string(),
          tacticalEffectEs: z.string(),
        }),
      )
      .optional(),
  }),
});
