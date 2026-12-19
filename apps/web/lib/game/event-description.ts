import type { GameEvent } from "@dungeons/rules";
import { spellDisplayName } from "@dungeons/srd";

import type { ToastTone } from "@/components/ui/toaster";

export type EventTone = "success" | "damage" | "condition" | "roll" | "info";

export interface DescribedGameEvent {
  seq: number;
  text: string;
  title: string;
  detail?: string;
  rollText?: string;
  tone: EventTone;
  toastTone: ToastTone;
  round: number | null;
  spellId?: string;
  hasDieRoll?: boolean;
  quiet?: boolean;
}

export interface EventRoundGroup {
  key: string;
  label: string;
  round: number | null;
  inCombat: boolean;
  events: Array<{
    event: GameEvent;
    described: DescribedGameEvent;
  }>;
}

const SKILL_LABELS_ES: Record<string, string> = {
  acrobatics: "Acrobacias",
  animal_handling: "Trato con animales",
  arcana: "Arcano",
  athletics: "Atletismo",
  deception: "Engaño",
  history: "Historia",
  insight: "Perspicacia",
  intimidation: "Intimidación",
  investigation: "Investigación",
  medicine: "Medicina",
  nature: "Naturaleza",
  perception: "Percepción",
  performance: "Interpretación",
  persuasion: "Persuasión",
  religion: "Religión",
  sleight_of_hand: "Juego de manos",
  stealth: "Sigilo",
  survival: "Supervivencia",
  str: "Fuerza",
  dex: "Destreza",
  con: "Constitución",
  int: "Inteligencia",
  wis: "Sabiduría",
  cha: "Carisma",
};

const CONDITION_LABELS_ES: Record<string, string> = {
  blinded: "Cegado",
  charmed: "Hechizado",
  deafened: "Ensordecido",
  frightened: "Asustado",
  grappled: "Agarrado",
  incapacitated: "Incapacitado",
  invisible: "Invisible",
  paralyzed: "Paralizado",
  petrified: "Petrificado",
  poisoned: "Envenenado",
  prone: "Derribado",
  restrained: "Apresado",
  stunned: "Aturdido",
  unconscious: "Inconsciente",
  exhaustion: "Agotamiento",
};

function readString(
  obj: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function readNumber(
  obj: Record<string, unknown>,
  ...keys: string[]
): number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      return val;
    }
  }
  return undefined;
}

function readBoolean(
  obj: Record<string, unknown>,
  ...keys: string[]
): boolean | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "boolean") {
      return val;
    }
  }
  return undefined;
}

function labelSkill(raw?: string): string {
  if (!raw) return "Prueba";
  return SKILL_LABELS_ES[raw.toLowerCase()] ?? raw;
}

function labelCondition(raw: string): string {
  return CONDITION_LABELS_ES[raw.toLowerCase()] ?? raw;
}

function resolveActorName(
  actorId: string,
  payload: Record<string, unknown>,
  actorNames?: Readonly<Record<string, string>>,
): string {
  if (actorNames && actorNames[actorId]) {
    return actorNames[actorId]!;
  }
  const fromPayload = readString(
    payload,
    "actorName",
    "attackerName",
    "activeCombatantName",
    "combatantName",
    "name",
  );
  if (fromPayload) return fromPayload;
  return actorId.replace(/^pc_/, "").replace(/[_-]+/g, " ");
}

function extractEventRound(event: GameEvent): number | null {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const payloadRound = readNumber(payload, "round");
  if (payloadRound !== undefined && payloadRound >= 1) {
    return Math.trunc(payloadRound);
  }
  const deltaRound = event.stateDelta?.combat?.round;
  if (typeof deltaRound === "number" && deltaRound >= 1) {
    return Math.trunc(deltaRound);
  }
  return null;
}

/**
 * Deterministic translator from engine `GameEvent` to Spanish natural-language
 * log entries and toast copy. Never uses LLM output.
 */
export function describeGameEvent(
  event: GameEvent,
  options?: { actorNames?: Readonly<Record<string, string>> },
): DescribedGameEvent {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const actorNames = options?.actorNames;
  const actor = resolveActorName(event.actor, payload, actorNames);
  const round = extractEventRound(event);

  switch (event.type) {
    case "CHECK_RESOLVED": {
      const rawSkill = readString(payload, "skill");
      const skillEs = labelSkill(rawSkill);
      const total =
        readNumber(payload, "total", "declaredTotal") ??
        event.declaredTotal ??
        undefined;
      const dc = readNumber(payload, "dc");
      const success = readBoolean(payload, "success");
      const outcome =
        success === undefined ? "Resuelta" : success ? "Éxito" : "Fallo";
      const detail =
        total !== undefined && dc !== undefined
          ? `${rawSkill ?? skillEs} · Total ${total} vs CD ${dc}`
          : (rawSkill ?? skillEs);
      const rollText =
        total !== undefined && dc !== undefined
          ? `${total} vs CD ${dc}`
          : total !== undefined
            ? `Total ${total}`
            : undefined;
      const verb =
        success === true
          ? "superó"
          : success === false
            ? "falló"
            : "tiró";
      return {
        seq: event.seq,
        text: `${actor} ${verb} ${skillEs}`,
        title: `Tirada: ${outcome}`,
        detail,
        rollText,
        tone:
          success === undefined ? "roll" : success ? "success" : "damage",
        toastTone: success === false ? "rose" : "emerald",
        round,
        hasDieRoll: true,
      };
    }

    case "SAVE_RESOLVED": {
      const rawAbility = readString(payload, "ability") ?? "salvación";
      const ability = rawAbility.toUpperCase();
      const abilityEs = labelSkill(rawAbility);
      const total =
        readNumber(payload, "total", "declaredTotal") ??
        event.declaredTotal ??
        undefined;
      const dc = readNumber(payload, "dc");
      const success = readBoolean(payload, "success");
      const rollText =
        total !== undefined && dc !== undefined
          ? `${total} vs CD ${dc}`
          : total !== undefined
            ? `Total ${total}`
            : undefined;
      return {
        seq: event.seq,
        text: `${actor} ${success ? "superó" : "falló"} salvación de ${abilityEs}`,
        title: `Salvación (${ability}): ${success ? "Superada" : "Fallida"}`,
        detail:
          total !== undefined && dc !== undefined
            ? `Total ${total} vs CD ${dc}`
            : undefined,
        rollText,
        tone:
          success === undefined ? "roll" : success ? "success" : "damage",
        toastTone: success ? "emerald" : "rose",
        round,
        hasDieRoll: true,
      };
    }

    case "CLUES_UNLOCKED": {
      const clues = Array.isArray(payload.unlockedClues)
        ? payload.unlockedClues
        : Array.isArray(payload.clues)
          ? payload.clues
          : [];
      const count = clues.length || (event.stateDelta?.cluesUnlocked?.length ?? 0);
      const firstTitle =
        typeof clues[0] === "object" &&
        clues[0] !== null &&
        "titleEs" in clues[0] &&
        typeof (clues[0] as { titleEs?: unknown }).titleEs === "string"
          ? (clues[0] as { titleEs: string }).titleEs
          : undefined;
      return {
        seq: event.seq,
        text:
          count > 1
            ? `${actor} descubrió ${count} pistas nuevas`
            : firstTitle
              ? `Pista descubierta: ${firstTitle}`
              : `${actor} descubrió una pista nueva`,
        title:
          count > 1
            ? `${count} pistas descubiertas`
            : "Nueva pista descubierta",
        detail:
          readString(payload, "sceneId") ??
          "El diario de escena fue actualizado.",
        tone: "success",
        toastTone: "amber",
        round,
      };
    }

    case "SCENE_TRANSITION": {
      const toScene =
        readString(payload, "toTitleEs", "titleEs", "toSceneId", "sceneId") ??
        "Nueva escena";
      return {
        seq: event.seq,
        text: `El grupo avanzó hacia ${toScene}`,
        title: "Cambio de escena",
        detail: toScene,
        tone: "info",
        toastTone: "amber",
        round,
      };
    }

    case "DAMAGE_APPLIED": {
      const amount = readNumber(payload, "damage", "amount");
      const hpChange = event.stateDelta?.hpChanges?.[0];
      const targetName = hpChange
        ? resolveActorName(hpChange.actorId, payload, actorNames)
        : actor;
      const hpSummary = hpChange
        ? `PG ${hpChange.before} → ${hpChange.after}`
        : undefined;
      return {
        seq: event.seq,
        text:
          amount !== undefined
            ? `${targetName} recibió ${amount} de daño`
            : `${targetName} recibió daño`,
        title:
          amount !== undefined
            ? `Daño aplicado (-${amount} PG)`
            : "Daño recibido",
        detail: hpSummary,
        rollText:
          amount !== undefined
            ? `-${amount} PG`
            : hpSummary,
        tone: "damage",
        toastTone: "rose",
        round,
      };
    }

    case "HEALING_APPLIED": {
      const amount = readNumber(payload, "hpHealed", "healing", "amount");
      const hpChange = event.stateDelta?.hpChanges?.[0];
      const targetName = hpChange
        ? resolveActorName(hpChange.actorId, payload, actorNames)
        : actor;
      const hpSummary = hpChange
        ? `PG ${hpChange.before} → ${hpChange.after}`
        : undefined;
      return {
        seq: event.seq,
        text:
          amount !== undefined
            ? `${targetName} recuperó ${amount} PG`
            : `${targetName} recuperó puntos de golpe`,
        title:
          amount !== undefined
            ? `Curación (+${amount} PG)`
            : "Puntos de golpe restaurados",
        detail: hpSummary,
        rollText: amount !== undefined ? `+${amount} PG` : hpSummary,
        tone: "success",
        toastTone: "emerald",
        round,
      };
    }

    case "CONDITION_CHANGED": {
      const added = event.stateDelta?.conditionsAdded?.[0];
      const removed = event.stateDelta?.conditionsRemoved?.[0];
      const targetName = added
        ? resolveActorName(added.actorId, payload, actorNames)
        : removed
          ? resolveActorName(removed.actorId, payload, actorNames)
          : actor;
      return {
        seq: event.seq,
        text: added
          ? `${targetName} quedó ${labelCondition(added.condition).toLowerCase()}`
          : removed
            ? `${targetName} dejó de estar ${labelCondition(removed.condition).toLowerCase()}`
            : `Condición actualizada en ${targetName}`,
        title: added
          ? `Condición aplicada: ${added.condition}`
          : removed
            ? `Condición removida: ${removed.condition}`
            : "Condición actualizada",
        detail: event.actor,
        tone: added ? "condition" : "success",
        toastTone: added ? "violet" : "emerald",
        round,
      };
    }

    case "INVENTORY_CHANGED": {
      const itemName =
        readString(payload, "name", "itemName", "itemId") ?? "Objeto";
      const op = readString(payload, "action", "operation");
      const verb =
        op === "remove" || op === "consume"
          ? "usó"
          : op === "add"
            ? "obtuvo"
            : "actualizó";
      return {
        seq: event.seq,
        text: `${actor} ${verb} ${itemName}`,
        title: "Inventario actualizado",
        detail: op ? `${op}: ${itemName}` : itemName,
        tone: "info",
        toastTone: "amber",
        round,
      };
    }

    case "COMBAT_STARTED": {
      const order = Array.isArray(payload.initiativeOrder)
        ? payload.initiativeOrder
        : event.stateDelta?.combat?.combatants ?? [];
      return {
        seq: event.seq,
        text:
          order.length > 0
            ? `Comenzó el combate (${order.length} combatientes)`
            : "Comenzó el combate",
        title: "¡Combate iniciado!",
        detail: "Orden de iniciativa registrada en el HUD.",
        rollText: round ? `Ronda ${round}` : "Ronda 1",
        tone: "damage",
        toastTone: "rose",
        round: round ?? 1,
      };
    }

    case "COMBAT_ATTACK": {
      const hit = readBoolean(payload, "hit");
      const crit = readBoolean(payload, "isCritical");
      const dmg = readNumber(payload, "damageApplied", "damage");
      const attackTotal = readNumber(payload, "attackTotal", "total");
      const targetAc = readNumber(payload, "targetAc", "dc");
      const attackerName =
        readString(payload, "attackerName") ?? actor;
      const targetId = readString(payload, "targetId");
      const targetName =
        readString(payload, "targetName") ??
        (targetId ? actorNames?.[targetId] ?? targetId : undefined);
      const attackName = readString(payload, "attackName", "attackNameEs");
      const masteryPayload =
        payload && typeof payload === "object"
          ? (payload as Record<string, unknown>).weaponMastery
          : undefined;
      const masteryDetail =
        masteryPayload && typeof masteryPayload === "object"
          ? readString(masteryPayload as Record<string, unknown>, "detailEs")
          : undefined;

      const rollParts: string[] = [];
      if (attackTotal !== undefined && targetAc !== undefined) {
        rollParts.push(`${attackTotal} vs CA ${targetAc}`);
      } else if (attackTotal !== undefined) {
        rollParts.push(`Atq ${attackTotal}`);
      }
      if (hit && dmg !== undefined) {
        rollParts.push(`-${dmg} PG`);
      }

      const targetSuffix = targetName ? ` contra ${targetName}` : "";
      const attackSuffix = attackName ? ` (${attackName})` : "";
      const text = crit
        ? `${attackerName} asestó un crítico${targetSuffix}${attackSuffix}`
        : hit
          ? `${attackerName} impactó${targetSuffix}${attackSuffix}`
          : `${attackerName} falló su ataque${targetSuffix}${attackSuffix}`;

      return {
        seq: event.seq,
        text,
        title: crit
          ? `¡Golpe crítico! (${dmg ?? 0} daño)`
          : hit
            ? `Impacto (${dmg ?? 0} daño)`
            : "Ataque fallido",
        detail: masteryDetail
          ? `${attackName ?? "Ataque"} · ${masteryDetail}`
          : readString(payload, "attackName", "targetId"),
        rollText: rollParts.length > 0 ? rollParts.join(" · ") : undefined,
        tone: crit || hit ? "damage" : "roll",
        toastTone: crit ? "amber" : hit ? "rose" : "neutral",
        round,
        hasDieRoll: true,
      };
    }

    case "COMBAT_TURN_ADVANCED": {
      const activeName =
        readString(payload, "activeCombatantName") ?? actor;
      return {
        seq: event.seq,
        text: `Turno de ${activeName}`,
        title: "Siguiente turno de combate",
        detail: readString(payload, "activeCombatantName"),
        rollText: round ? `R${round}` : undefined,
        tone: "info",
        toastTone: "neutral",
        round,
      };
    }

    case "COMBAT_DISPOSITION_CHANGED": {
      const name = readString(payload, "combatantName") ?? "Combatiente";
      const disp = readString(payload, "disposition");
      const label =
        disp === "ally" ? "Aliado" : disp === "neutral" ? "Neutral" : "Enemigo";
      return {
        seq: event.seq,
        text: `${name} pasó a ser ${label.toLowerCase()}`,
        title: `Disposición: ${label}`,
        detail: name,
        tone:
          disp === "ally"
            ? "success"
            : disp === "neutral"
              ? "condition"
              : "damage",
        toastTone:
          disp === "ally" ? "emerald" : disp === "neutral" ? "amber" : "rose",
        round,
      };
    }

    case "COMBAT_ENDED": {
      const outcome = readString(payload, "outcomeEs", "reason");
      return {
        seq: event.seq,
        text: outcome ? `Combate finalizado: ${outcome}` : "Combate finalizado",
        title: "Combate finalizado",
        detail: outcome,
        tone: "success",
        toastTone: "emerald",
        round,
      };
    }

    case "SPELL_CAST": {
      const rawSpellId = readString(payload, "spellId");
      const spell =
        readString(payload, "spellNameEs", "spellName") ??
        (rawSpellId ? spellDisplayName(rawSpellId) : "Conjuro");
      const slot = readNumber(payload, "slotLevel", "slotLevelUsed");
      const targets = Array.isArray(payload.targets) ? payload.targets : undefined;
      const targetCount = targets && targets.length > 1 ? targets.length : 0;
      const dmg =
        readNumber(payload, "damageApplied", "damage") ??
        (targets
          ? targets.reduce((acc, item) => {
              if (item && typeof item === "object" && "damageApplied" in item) {
                const v = (item as { damageApplied?: unknown }).damageApplied;
                return acc + (typeof v === "number" && Number.isFinite(v) ? v : 0);
              }
              return acc;
            }, 0) || readNumber(payload, "rawDamage")
          : undefined);
      const heal = readNumber(payload, "healingApplied");
      const rollText =
        heal && heal > 0
          ? `+${heal} PG`
          : dmg && dmg > 0
            ? `-${dmg} PG`
            : slot && slot > 0
              ? `Nv.${slot}`
              : "Truco";
      const baseDetail =
        slot && slot > 0 ? `Espacio nivel ${slot} gastado` : "Truco lanzado";
      return {
        seq: event.seq,
        text:
          targetCount > 1
            ? `${actor} lanzó ${spell} (${targetCount} objetivos)`
            : `${actor} lanzó ${spell}`,
        title: `Conjuro: ${spell}`,
        detail:
          targetCount > 1
            ? `${baseDetail} · ${targetCount} objetivos afectados`
            : baseDetail,
        rollText,
        tone: heal && heal > 0 ? "success" : "roll",
        toastTone: "violet",
        round,
        spellId: rawSpellId,
      };
    }

    case "REST_TAKEN": {
      const kind = readString(payload, "restType", "kind");
      const isParty = payload.party === true;
      const isLong = kind === "long";
      return {
        seq: event.seq,
        text: isLong
          ? isParty
            ? "El grupo completó un descanso largo"
            : `${actor} completó un descanso largo`
          : isParty
            ? "El grupo completó un descanso corto"
            : `${actor} completó un descanso corto`,
        title: isLong
          ? isParty
            ? "Descanso largo del grupo completado"
            : "Descanso largo completado"
          : isParty
            ? "Descanso corto del grupo completado"
            : "Descanso corto completado",
        detail: isParty
          ? "PG y recursos de todo el grupo actualizados."
          : "PG y recursos actualizados en la ficha.",
        tone: "success",
        toastTone: "emerald",
        round,
      };
    }

    case "PARTY_MEMBER_ADDED": {
      const name = readString(payload, "name") ?? actor;
      return {
        seq: event.seq,
        text: `${name} se unió a la mesa`,
        title: `${name} se unió a la mesa`,
        detail: readString(payload, "className"),
        tone: "success",
        toastTone: "emerald",
        round,
      };
    }

    case "PARTY_MEMBER_REMOVED": {
      const name = readString(payload, "name") ?? actor;
      return {
        seq: event.seq,
        text: `${name} dejó el grupo`,
        title: `${name} dejó el grupo`,
        detail: readString(payload, "reason"),
        tone: "info",
        toastTone: "amber",
        round,
      };
    }

    case "DEATH_SAVE_RESOLVED": {
      const nat = readNumber(payload, "naturalRoll");
      const success = readBoolean(payload, "success");
      return {
        seq: event.seq,
        text:
          nat === 20
            ? `${actor} sacó 20 natural en salvación de muerte`
            : `${actor} ${success ? "superó" : "falló"} salvación de muerte`,
        title:
          nat === 20
            ? "¡Salvación de muerte: NAT 20!"
            : `Salvación de muerte: ${success ? "Éxito" : "Fallo"}`,
        detail: nat !== undefined ? `Dado natural: ${nat}` : undefined,
        rollText: nat !== undefined ? `d20: ${nat}` : undefined,
        tone: nat === 20 || success ? "success" : "damage",
        toastTone: nat === 20 || success ? "emerald" : "rose",
        round,
        hasDieRoll: true,
      };
    }

    case "NPC_UPDATED": {
      const name = readString(payload, "name") ?? actor ?? "NPC";
      const created = Boolean(payload.created);
      const affinity = readNumber(payload, "affinity") ?? 0;
      const affinitySign = affinity > 0 ? `+${affinity}` : `${affinity}`;
      const addedMemory = readString(payload, "addedMemory");
      return {
        seq: event.seq,
        text: created
          ? `Se registró a ${name} en el diario`
          : `Vínculo con ${name} actualizado (${affinitySign})`,
        title: created
          ? `NPC registrado · ${name}`
          : `Vínculo actualizado · ${name}`,
        detail: `Afinidad ${affinitySign}${addedMemory ? ` · ${addedMemory}` : ""}`,
        tone: affinity >= 2 ? "success" : affinity <= -2 ? "damage" : "info",
        toastTone:
          affinity >= 2 ? "emerald" : affinity <= -2 ? "rose" : "amber",
        round,
      };
    }

    case "XP_AWARDED": {
      const amount = readNumber(payload, "amount");
      const reason = readString(payload, "reason");
      return {
        seq: event.seq,
        text:
          amount !== undefined
            ? `El grupo ganó ${amount} PX${reason ? ` (${reason})` : ""}`
            : "Experiencia otorgada al grupo",
        title:
          amount !== undefined
            ? `+${amount} PX otorgados`
            : "Experiencia otorgada",
        detail: reason ?? "Progresión del grupo actualizada.",
        rollText: amount !== undefined ? `+${amount} PX` : undefined,
        tone: "success",
        toastTone: "emerald",
        round,
      };
    }

    case "CHARACTER_LEVELED_UP": {
      const actorName = readString(payload, "actorName") ?? actor;
      const levelAfter = readNumber(payload, "levelAfter");
      const hpGained = readNumber(payload, "hpGained");
      return {
        seq: event.seq,
        text:
          levelAfter !== undefined
            ? `${actorName} subió a nivel ${levelAfter}`
            : `${actorName} subió de nivel`,
        title:
          levelAfter !== undefined
            ? `¡${actorName} subió a nivel ${levelAfter}!`
            : `¡${actorName} subió de nivel!`,
        detail:
          hpGained !== undefined ? `+${hpGained} PG máximos` : undefined,
        rollText: levelAfter !== undefined ? `Nv.${levelAfter}` : undefined,
        tone: "success",
        toastTone: "amber",
        round,
      };
    }

    case "CURRENCY_CHANGED": {
      const targetActorName = readString(payload, "targetActorName");
      const amount = readNumber(payload, "amount");
      const goldDelta = readNumber(payload, "goldDelta");
      const goldAfter = readNumber(payload, "goldAfter");
      const reason = readString(payload, "reason");
      if (targetActorName && amount !== undefined) {
        return {
          seq: event.seq,
          text: `${actor} transfirió ${amount} po a ${targetActorName}`,
          title: `Transferencia de ${amount} po`,
          detail: reason,
          rollText: `${amount} po`,
          tone: "info",
          toastTone: "amber",
          round,
        };
      }
      const title =
        goldDelta !== undefined
          ? goldDelta >= 0
            ? `+${goldDelta} po recibidas`
            : `-${Math.abs(goldDelta)} po gastadas`
          : "Oro actualizado";
      const descParts = [
        goldAfter !== undefined ? `Saldo: ${goldAfter} po` : undefined,
        reason,
      ].filter(Boolean);
      return {
        seq: event.seq,
        text:
          goldDelta !== undefined
            ? `${actor} ${goldDelta >= 0 ? `recibió ${goldDelta}` : `gastó ${Math.abs(goldDelta)}`} po`
            : `Oro de ${actor} actualizado`,
        title,
        detail: descParts.length > 0 ? descParts.join(" · ") : undefined,
        rollText:
          goldDelta !== undefined
            ? `${goldDelta >= 0 ? `+${goldDelta}` : goldDelta} po`
            : undefined,
        tone: goldDelta !== undefined && goldDelta < 0 ? "info" : "success",
        toastTone: goldDelta !== undefined && goldDelta < 0 ? "amber" : "emerald",
        round,
      };
    }

    case "TRADE_COMPLETED": {
      const action = readString(payload, "action");
      const itemName = readString(payload, "itemName", "itemId") ?? "Objeto";
      const quantity = readNumber(payload, "quantity") ?? 1;
      const totalGold = readNumber(payload, "totalGold");
      const goldAfter = readNumber(payload, "goldAfter");
      const isSell = action === "sell";
      const descParts = [
        totalGold !== undefined
          ? `${isSell ? "+" : "-"}${totalGold} po`
          : undefined,
        goldAfter !== undefined ? `Saldo ${goldAfter} po` : undefined,
      ].filter(Boolean);
      return {
        seq: event.seq,
        text: `${actor} ${isSell ? "vendió" : "compró"} ${quantity}× ${itemName}`,
        title: `${isSell ? "Venta" : "Compra"}: ${quantity}× ${itemName}`,
        detail: descParts.length > 0 ? descParts.join(" · ") : undefined,
        rollText:
          totalGold !== undefined
            ? `${isSell ? "+" : "-"}${totalGold} po`
            : undefined,
        tone: isSell ? "success" : "info",
        toastTone: isSell ? "emerald" : "amber",
        round,
      };
    }

    case "EQUIPMENT_CHANGED": {
      const itemName = readString(payload, "itemName", "itemId") ?? "Equipo";
      const equipped = readBoolean(payload, "equipped");
      const acBefore = readNumber(payload, "acBefore");
      const acAfter = readNumber(payload, "acAfter");
      const acDiff =
        acBefore !== undefined && acAfter !== undefined && acAfter !== acBefore
          ? `CA ${acBefore} → ${acAfter}`
          : undefined;
      return {
        seq: event.seq,
        text: `${actor} ${equipped === false ? "desequipó" : "equipó"} ${itemName}`,
        title:
          equipped === false
            ? `Desequipado: ${itemName}`
            : `Equipado: ${itemName}`,
        detail: acDiff ?? readString(payload, "actorName"),
        rollText: acDiff,
        tone: "info",
        toastTone: "neutral",
        round,
      };
    }

    case "FEATURE_USED": {
      const featureName =
        readString(payload, "featureNameEs", "featureId") ?? "Rasgo";
      const targetName = readString(payload, "targetName");
      const hpHealed = readNumber(payload, "hpHealed");
      const usesAfter = readNumber(payload, "usesAfter");
      const usesMax = readNumber(payload, "usesMax");
      const breathSave =
        payload.breathSave && typeof payload.breathSave === "object"
          ? (payload.breathSave as { damageApplied?: unknown; saved?: unknown })
          : undefined;
      const breathDmg =
        typeof breathSave?.damageApplied === "number"
          ? breathSave.damageApplied
          : undefined;
      const rollText =
        hpHealed !== undefined && hpHealed > 0
          ? `+${hpHealed} PG`
          : breathDmg !== undefined
            ? `${breathDmg} daño`
            : usesAfter !== undefined && usesMax !== undefined
              ? `${usesAfter}/${usesMax}`
              : undefined;
      return {
        seq: event.seq,
        text: targetName
          ? `${actor} usó ${featureName} sobre ${targetName}`
          : `${actor} activó ${featureName}`,
        title: `Rasgo: ${featureName}`,
        detail:
          usesAfter !== undefined && usesMax !== undefined
            ? `Usos restantes: ${usesAfter}/${usesMax}`
            : undefined,
        rollText,
        tone: breathDmg !== undefined ? "damage" : "success",
        toastTone: breathDmg !== undefined ? "amber" : "emerald",
        round,
      };
    }

    case "ROLLBACK": {
      const targetSeq = readNumber(payload, "targetSeq");
      return {
        seq: event.seq,
        text:
          targetSeq !== undefined
            ? `Línea temporal restaurada a #${targetSeq}`
            : "Línea temporal restaurada",
        title: "Línea temporal restaurada",
        detail:
          targetSeq !== undefined ? `Estado vuelto a #${targetSeq}` : undefined,
        tone: "condition",
        toastTone: "amber",
        round,
      };
    }

    case "COMBAT_ACTION_TAKEN": {
      const actionKey = readString(payload, "action") ?? "acción";
      const summary = readString(payload, "summaryEs");
      const actorName = readString(payload, "actorName") ?? actor;
      return {
        seq: event.seq,
        text: summary ?? `${actorName} usó ${actionKey}`,
        title: `${actorName}: ${actionKey}`,
        detail: readString(payload, "effectLabelEs"),
        tone: "info",
        toastTone: "neutral",
        round,
      };
    }

    case "BOARD_TOKEN_MOVED": {
      const combatantName =
        readString(payload, "combatantName") ?? actor;
      const fromCoord = readString(payload, "fromCoord");
      const toCoord = readString(payload, "toCoord") ?? "casilla";
      const metersLabel = readString(payload, "metersLabelEs");
      const difficultSquares = readNumber(payload, "difficultSquares") ?? 0;
      const oaList = Array.isArray(payload.opportunityAttackTriggers)
        ? payload.opportunityAttackTriggers
        : [];
      const extraParts: string[] = [];
      if (difficultSquares > 0) {
        extraParts.push(`terreno difícil (${difficultSquares} cas.)`);
      }
      if (oaList.length > 0) {
        extraParts.push(`${oaList.length} OA disponible(s)`);
      }
      const baseDetail =
        fromCoord && metersLabel
          ? `${fromCoord} → ${toCoord} (${metersLabel})`
          : undefined;
      return {
        seq: event.seq,
        text: `${combatantName} se movió a ${toCoord}`,
        title: `${combatantName} → ${toCoord}`,
        detail:
          [baseDetail, ...extraParts].filter(Boolean).join(" · ") || undefined,
        rollText: metersLabel,
        tone: oaList.length > 0 ? "condition" : "info",
        toastTone: oaList.length > 0 ? "amber" : "neutral",
        round,
        quiet: true,
      };
    }

    case "BOARD_UPDATED": {
      return {
        seq: event.seq,
        text: "Tablero táctico actualizado",
        title: "Tablero actualizado",
        tone: "info",
        toastTone: "neutral",
        round,
        quiet: true,
      };
    }
  }
}

/**
 * Filters public, non-reverted game events and groups them by combat round
 * (or exploration segment outside combat). Most recent group first.
 */
export function groupPublicEventsByRound(
  events: readonly GameEvent[],
  actorNames?: Readonly<Record<string, string>>,
): EventRoundGroup[] {
  const publicEvents = events
    .filter(
      (ev) =>
        ev.visibility === "public" &&
        ev.revertedByEventId === null &&
        ev.type !== "ROLLBACK",
    )
    .slice()
    .sort((a, b) => a.seq - b.seq);

  if (publicEvents.length === 0) return [];

  const groups: EventRoundGroup[] = [];
  let inCombat = false;
  let currentRound: number | null = null;
  let combatEpoch = 0;
  let explorationEpoch = 0;

  function ensureGroup(
    key: string,
    label: string,
    round: number | null,
    combatFlag: boolean,
  ): EventRoundGroup {
    const existing = groups.at(-1);
    if (existing && existing.key === key) {
      return existing;
    }
    const created: EventRoundGroup = {
      key,
      label,
      round,
      inCombat: combatFlag,
      events: [],
    };
    groups.push(created);
    return created;
  }

  for (const ev of publicEvents) {
    const described = describeGameEvent(ev, { actorNames });
    if (described.quiet) {
      continue;
    }

    if (ev.type === "COMBAT_STARTED") {
      inCombat = true;
      combatEpoch += 1;
      currentRound = described.round ?? 1;
    } else if (ev.type === "COMBAT_TURN_ADVANCED") {
      inCombat = true;
      if (described.round !== null) {
        currentRound = described.round;
      } else if (currentRound === null) {
        currentRound = 1;
      }
    } else if (inCombat && described.round !== null) {
      currentRound = described.round;
    }

    const group = inCombat
      ? ensureGroup(
          `combat-${combatEpoch}-r${currentRound ?? 1}`,
          `Combate · Ronda ${currentRound ?? 1}`,
          currentRound ?? 1,
          true,
        )
      : ensureGroup(
          `explore-${explorationEpoch}`,
          "Exploración",
          null,
          false,
        );

    group.events.push({ event: ev, described });

    if (ev.type === "COMBAT_ENDED") {
      inCombat = false;
      currentRound = null;
      explorationEpoch += 1;
    }
  }

  return groups.reverse();
}
