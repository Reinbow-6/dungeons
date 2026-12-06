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
    "Solicita al jugador que tire su dado físico real e ingrese el resultado por teclado (Modo Híbrido). Nunca envíes números de dado ni totales. Usá purpose: 'check' (pruebas de habilidad), 'investigate' (buscar pistas), 'save' (tiradas de salvación pasando la característica str|dex|con|int|wis|cha en skill), o 'attack' (ataques en combate pasando targetId y opcionalmente attackId). IMPORTANTE: bonificadores como Guía (+1d4) o Bendición (+1d4) los aplica el motor y NO dan ventaja (dejá mode: 'normal').",
  inputSchema: z
    .object({
      sceneId: z.string().min(1),
      actorId: z.string().min(1),
      skill: CheckTargetZod.optional().describe(
        "Habilidad o característica (obligatorio para 'check', 'investigate' y 'save').",
      ),
      purpose: z
        .enum(["check", "investigate", "save", "attack"])
        .optional()
        .describe(
          "Tipo de tirada física: 'check' (defecto), 'investigate' (pistas), 'save' (salvación) o 'attack' (ataque en combate).",
        ),
      targetId: z
        .string()
        .min(1)
        .optional()
        .describe("Solo para purpose: 'attack'. ID del combatiente objetivo."),
      attackId: z
        .string()
        .min(1)
        .optional()
        .describe("Opcional para purpose: 'attack'. ID del arma o ataque a usar."),
      actionCost: z
        .enum(["action", "bonus_action", "reaction", "free"])
        .optional()
        .describe(
          "Solo para purpose: 'attack'. Costo en economía de acciones (por defecto 'action'; usá 'bonus_action' para ataque con arma secundaria o 'reaction' para ataque de oportunidad).",
        ),
      dc: z.number().int().min(1).max(40).optional(),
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
        d.dc !== undefined ||
        d.dcRef !== undefined,
      {
        message:
          "Debés indicar una CD numérica (`dc`), una referencia de escena (`dcRef`), `purpose: \"investigate\"` o `purpose: \"attack\"`.",
      },
    )
    .refine(
      (d) => d.purpose !== "attack" || Boolean(d.targetId),
      {
        message: "Para `purpose: \"attack\"` debés indicar `targetId`.",
      },
    )
    .refine(
      (d) => d.purpose === "attack" || Boolean(d.skill),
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
    purpose: z.enum(["check", "investigate", "save", "attack"]).optional(),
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
    hit: z.boolean().optional(),
    isCritical: z.boolean().optional(),
    damageApplied: z.number().int().optional(),
    damageType: z.string().optional(),
    damageRolls: z.array(z.number().int()).optional(),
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
