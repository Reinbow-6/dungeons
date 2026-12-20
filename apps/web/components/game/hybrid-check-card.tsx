"use client"

import {
  CORE_SPELLS_521,
  computeEffectiveRollModeForActor,
  type Character,
  type CoreSpellSpec,
  type GameEvent,
  type GameState,
  type RulesetProfile,
} from "@dungeons/rules"
import {
  getSpell,
  resolveSpellQuery,
  spellDisplayName,
  type SrdSpell,
} from "@dungeons/srd"
import {
  ArrowRightIcon,
  CheckIcon,
  LoaderCircleIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react"
import * as React from "react"

import type { DeclareCheckToolOutput } from "@/agent/types"
import { DieIcon, parseDieType } from "@/components/game/die-icon"
import {
  resolveSpellIconMeta,
  SpellSchoolIcon,
} from "@/components/game/spell-icons"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider"
import { pushToast } from "@/components/ui/toaster"
import { cn } from "@/lib/utils"

export interface HybridCheckCardProps {
  campaignId: string
  sceneId: string
  actorId: string
  actor?: Character | null
  actorName?: string
  ruleset?: RulesetProfile
  inCombat?: boolean
  playerName?: string
  queuePosition?: { current: number; total: number }
  purpose?:
    | "check"
    | "investigate"
    | "save"
    | "attack"
    | "initiative"
    | "damage"
    | "death_save"
    | "spell"
    | "short_rest"
  skill?: string
  targetId?: string
  attackId?: string
  spellId?: string
  slotLevel?: number
  hitDiceToSpend?: number
  diceExpression?: string
  damageType?: string
  actionCost?: "action" | "bonus_action" | "reaction" | "free"
  keepTurn?: boolean
  targetName?: string
  targetAc?: number
  damageDice?: string
  dc?: number
  dcRef?: string
  mode?: "normal" | "advantage" | "disadvantage"
  promptEs?: string
  checkId?: string
  sticky?: boolean
  readOnlyReasonEs?: string | null
  canHostOverride?: boolean
  timeoutMs?: number
  onCancel?: (reason: "cancelled" | "timeout") => Promise<void> | void
  onStaleResult?: (messageEs: string) => void
  onSubmittingChange?: (submitting: boolean) => void
  onVerified: (
    result: DeclareCheckToolOutput,
    nextState: GameState,
    event: GameEvent,
    stateVersion?: number
  ) => void
}

type VerifiedCheck = {
  result: DeclareCheckToolOutput
  state: GameState
  event: GameEvent
  stateVersion?: number
}

const CHECK_STEPS = ["Desafío", "Dados físicos", "Resultado"] as const
const SKILL_LABELS: Record<string, string> = {
  acrobatics: "Acrobacias",
  animal_handling: "Trato con animales",
  arcana: "Arcanos",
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
}

function resolveCardSpell(
  spellId?: string,
  skill?: string,
): { core: CoreSpellSpec | undefined; srd: SrdSpell | undefined } {
  const raw = (spellId ?? skill ?? "").trim()
  if (!raw) return { core: undefined, srd: undefined }
  const norm = raw.toLowerCase().replace(/[\s_]+/g, "-")
  const directCore = CORE_SPELLS_521[norm]
  const directSrd = getSpell(norm)
  if (directCore || directSrd) {
    return { core: directCore, srd: directSrd }
  }
  const queried = resolveSpellQuery(raw)
  if (queried.ok) {
    return {
      core: CORE_SPELLS_521[queried.spell.index],
      srd: queried.spell,
    }
  }
  return { core: undefined, srd: undefined }
}

/**
 * Parses standard dice expressions (`2d6`, `1d8+3`) and multi-ray expressions
 * (`3×(2d6)`, `3x(1d4+1)`) into total dice count, sides, and a clean label.
 */
export function parseDiceSpec(rawExpr: string): {
  count: number
  sides: number
  label: string
} {
  const expr = rawExpr.trim()
  const multiMatch =
    /^\s*(\d+)\s*[×x*]\s*\(\s*(\d+)?\s*d(\d+)(?:\s*[+-]\s*\d+)?\s*\)\s*$/i.exec(
      expr,
    )
  if (multiMatch) {
    const projectiles = Math.max(1, Number(multiMatch[1]))
    const perCount = multiMatch[2] ? Math.max(1, Number(multiMatch[2])) : 1
    const sides = Math.max(2, Math.min(100, Number(multiMatch[3])))
    const totalCount = Math.max(1, Math.min(40, projectiles * perCount))
    return { count: totalCount, sides, label: `${totalCount}d${sides}` }
  }

  const m = /^\s*(\d+)?\s*d(\d+)/i.exec(expr)
  const count = m && m[1] ? Math.max(1, Math.min(40, Number(m[1]))) : 1
  const sides = m ? Math.max(2, Math.min(100, Number(m[2]))) : 6
  return { count, sides, label: `${count}d${sides}` }
}

function scaleCantripDiceExpr(baseDice: string, casterLevel: number): string {
  const tier =
    casterLevel >= 17 ? 4 : casterLevel >= 11 ? 3 : casterLevel >= 5 ? 2 : 1
  if (tier === 1) return baseDice
  const match = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(baseDice.trim())
  if (!match) return baseDice
  const count = Number(match[1]) * tier
  return `${count}d${match[2]}${match[3] ?? ""}`
}

function addUpcastDiceExpr(
  baseDice: string,
  upcastDicePerLevel: string | undefined,
  extraLevels: number,
): string {
  if (!upcastDicePerLevel || extraLevels <= 0) return baseDice
  const baseMatch = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(baseDice.trim())
  const upMatch = /^(\d+)d(\d+)$/i.exec(upcastDicePerLevel.trim())
  if (baseMatch && upMatch && baseMatch[2] === upMatch[2]) {
    const totalCount = Number(baseMatch[1]) + Number(upMatch[1]) * extraLevels
    return `${totalCount}d${baseMatch[2]}${baseMatch[3] ?? ""}`
  }
  return baseDice
}

export function findActiveBonusDie(
  actor: Character | null | undefined,
  purpose:
    | "check"
    | "investigate"
    | "save"
    | "attack"
    | "initiative"
    | "damage"
    | "death_save"
    | "spell"
    | "short_rest"
    | undefined,
  spellId?: string,
  skill?: string,
): { label: string; dice: string; maxSides: number } | null {
  if (
    !actor?.activeEffects?.length ||
    purpose === "damage" ||
    purpose === "short_rest"
  ) {
    return null
  }
  let targetKind: "save" | "attack" | "check" =
    purpose === "save" ? "save" : purpose === "attack" ? "attack" : "check"
  if (purpose === "spell") {
    const { core, srd } = resolveCardSpell(spellId, skill)
    const isSpellAttack = core
      ? core.kind === "attack"
      : Boolean(srd?.attackType)
    if (!isSpellAttack) {
      return null
    }
    targetKind = "attack"
  }
  for (const eff of actor.activeEffects) {
    for (const mod of eff.modifiers) {
      if (!mod.dice) continue
      const matches = mod.target === "d20" || mod.target === targetKind
      if (!matches) continue
      const m = /^\s*[+-]?\s*\d*d(\d+)\s*$/i.exec(mod.dice)
      const sides = m ? Number(m[1]) : 4
      return {
        label: eff.labelEs || mod.labelEs,
        dice: mod.dice,
        maxSides: Number.isFinite(sides) && sides >= 2 ? sides : 4,
      }
    }
  }
  return null
}

function rollDie(sides: number): number {
  const safeSides = Math.max(2, Math.trunc(sides))
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return (buf[0]! % safeSides) + 1
  }
  return Math.floor(Math.random() * safeSides) + 1
}

export function HybridCheckCard({
  campaignId,
  sceneId,
  actorId,
  actor,
  actorName,
  ruleset = "5e-full",
  inCombat,
  playerName,
  queuePosition,
  purpose,
  skill,
  targetId,
  attackId,
  spellId,
  slotLevel,
  hitDiceToSpend,
  diceExpression,
  damageType,
  actionCost,
  keepTurn,
  targetName,
  targetAc,
  damageDice,
  dc,
  dcRef,
  mode = "normal",
  promptEs,
  checkId,
  sticky = true,
  readOnlyReasonEs = null,
  canHostOverride = false,
  timeoutMs = 120_000,
  onCancel,
  onStaleResult,
  onSubmittingChange,
  onVerified,
}: HybridCheckCardProps) {
  const { playSound } = useSensoryUI()
  const [hostOverrideUnlocked, setHostOverrideUnlocked] = React.useState(false)
  const [serverOverrideMode, setServerOverrideMode] = React.useState<
    "normal" | "advantage" | "disadvantage" | null
  >(null)
  const [die1, setDie1] = React.useState("")
  const [die2, setDie2] = React.useState("")
  const [multiDiceValues, setMultiDiceValues] = React.useState<string[]>([])
  const multiInputRefs = React.useRef<Array<HTMLInputElement | null>>([])
  const [bonusDieInput, setBonusDieInput] = React.useState("")
  const [pendingSecondStep, setPendingSecondStep] = React.useState<{
    kind: "attack_damage" | "spell_damage"
    attackDieResults: number[]
    bonusDieRoll?: number
    isCritical: boolean
    attackTotal: number
    targetName?: string
    damageExpression: string
    damageType?: string
  } | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [cancelling, setCancelling] = React.useState(false)
  const [remainingSeconds, setRemainingSeconds] = React.useState(() =>
    Math.max(1, Math.ceil(timeoutMs / 1000)),
  )
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [expectedRange, setExpectedRange] = React.useState<{
    min: number
    max: number
  } | null>(null)
  const [verifiedCheck, setVerifiedCheck] =
    React.useState<VerifiedCheck | null>(null)
  const [continuing, setContinuing] = React.useState(false)
  const { core: resolvedCoreSpell, srd: resolvedSrdSpell } = React.useMemo(
    () => resolveCardSpell(spellId, skill),
    [spellId, skill],
  )
  const isSpellAttack =
    purpose === "spell" &&
    (resolvedCoreSpell
      ? resolvedCoreSpell.kind === "attack"
      : Boolean(resolvedSrdSpell?.attackType))
  const isSingleStepSpellEffect =
    purpose === "spell" &&
    !pendingSecondStep &&
    (resolvedCoreSpell
      ? resolvedCoreSpell.kind === "heal" ||
        resolvedCoreSpell.kind === "auto_hit" ||
        resolvedCoreSpell.kind === "save"
      : !isSpellAttack &&
        Boolean(resolvedSrdSpell?.damageAtSlotLevel || diceExpression))
  const spellEffectExpression = React.useMemo(() => {
    if (!isSingleStepSpellEffect) return null
    if (resolvedCoreSpell?.baseDice) {
      const effectiveLevel =
        resolvedCoreSpell.level >= 1
          ? Math.max(resolvedCoreSpell.level, slotLevel ?? resolvedCoreSpell.level)
          : 0
      const extraLevels =
        resolvedCoreSpell.level >= 1
          ? Math.max(0, effectiveLevel - resolvedCoreSpell.level)
          : 0
      const singleExpr =
        resolvedCoreSpell.level === 0 && resolvedCoreSpell.cantripScales
          ? scaleCantripDiceExpr(resolvedCoreSpell.baseDice, actor?.level ?? 1)
          : addUpcastDiceExpr(
              resolvedCoreSpell.baseDice,
              resolvedCoreSpell.upcastDicePerLevel,
              extraLevels,
            )
      const projectiles =
        (resolvedCoreSpell.baseProjectiles ?? 1) +
        (resolvedCoreSpell.projectilesPerUpcast ?? 0) * extraLevels
      return projectiles > 1 ? `${projectiles}×(${singleExpr})` : singleExpr
    }
    if (resolvedSrdSpell?.damageAtSlotLevel) {
      const key = String(slotLevel ?? resolvedSrdSpell.level)
      return (
        resolvedSrdSpell.damageAtSlotLevel[key] ??
        Object.values(resolvedSrdSpell.damageAtSlotLevel)[0] ??
        diceExpression ??
        "1d6"
      )
    }
    return diceExpression ?? "1d6"
  }, [
    actor?.level,
    diceExpression,
    isSingleStepSpellEffect,
    resolvedCoreSpell,
    resolvedSrdSpell,
    slotLevel,
  ])
  const activeBonusDie = React.useMemo(
    () => findActiveBonusDie(actor, purpose, spellId, skill),
    [actor, purpose, skill, spellId],
  )
  const effectiveModePreview = React.useMemo(() => {
    if (
      !actor ||
      purpose === "damage" ||
      purpose === "short_rest" ||
      (purpose === "spell" && !isSpellAttack)
    ) {
      return {
        mode,
        hasAdvantage: mode === "advantage",
        hasDisadvantage: mode === "disadvantage",
        reasonsEs: [] as string[],
      }
    }
    return computeEffectiveRollModeForActor({
      actor,
      ruleset,
      purpose: isSpellAttack ? "attack" : (purpose ?? "check"),
      skill,
      requestedMode: mode,
      inCombat,
      sceneId,
    })
  }, [actor, inCombat, isSpellAttack, mode, purpose, ruleset, sceneId, skill])
  const effectiveMode = serverOverrideMode ?? effectiveModePreview.mode
  const needsTwoDice = effectiveMode !== "normal"
  const cancelTriggeredRef = React.useRef(false)
  const submittingRef = React.useRef(false)
  const onCancelRef = React.useRef(onCancel)
  React.useEffect(() => {
    onCancelRef.current = onCancel
  }, [onCancel])

  const hasOnCancel = Boolean(onCancel)
  const isReadOnlySpectator = Boolean(readOnlyReasonEs && !hostOverrideUnlocked)

  React.useEffect(() => {
    if (verifiedCheck || cancelling || !hasOnCancel || isReadOnlySpectator) return
    const tickId = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    const timeoutId = window.setTimeout(() => {
      if (cancelTriggeredRef.current) return
      cancelTriggeredRef.current = true
      setCancelling(true)
      void onCancelRef.current?.("timeout")
    }, timeoutMs)
    return () => {
      window.clearInterval(tickId)
      window.clearTimeout(timeoutId)
    }
  }, [cancelling, hasOnCancel, isReadOnlySpectator, timeoutMs, verifiedCheck])

  async function handleManualCancel() {
    if (
      submitting ||
      cancelling ||
      verifiedCheck ||
      !onCancel ||
      cancelTriggeredRef.current
    ) {
      return
    }
    cancelTriggeredRef.current = true
    setCancelling(true)
    playSound("interaction.tap")
    try {
      await onCancel("cancelled")
    } catch {
      cancelTriggeredRef.current = false
      setCancelling(false)
    }
  }

  const formattedRemaining = React.useMemo(() => {
    const mins = Math.floor(remainingSeconds / 60)
    const secs = remainingSeconds % 60
    return `${mins}:${String(secs).padStart(2, "0")}`
  }, [remainingSeconds])

  function resolveAutoRollSpec(): { count: number; sides: number; label: string } {
    if (pendingSecondStep) {
      return parseDiceSpec(pendingSecondStep.damageExpression)
    }
    if (purpose === "damage") {
      return parseDiceSpec(diceExpression ?? damageDice ?? "1d6")
    }
    if (isSingleStepSpellEffect) {
      return parseDiceSpec(spellEffectExpression ?? diceExpression ?? "1d6")
    }
    if (purpose === "short_rest") {
      const count = Math.max(1, Math.min(20, hitDiceToSpend ?? 1))
      const dieRaw = actor?.hitDice?.die ?? "d8"
      const m = /d(\d+)/i.exec(dieRaw)
      const sides = m ? Math.max(4, Math.min(12, Number(m[1]))) : 8
      return { count, sides, label: `${count}d${sides}` }
    }
    const count = needsTwoDice ? 2 : 1
    return { count, sides: 20, label: `${count}d20` }
  }

  async function submitDieResults(dieResults: number[]) {
    if (submittingRef.current || submitting || verifiedCheck) return

    let bonusDieRoll: number | undefined
    if (bonusDieInput.trim() !== "") {
      const parsedBonus = Number(bonusDieInput.trim())
      const maxBonus = activeBonusDie?.maxSides ?? 12
      if (!Number.isInteger(parsedBonus) || parsedBonus < 1 || parsedBonus > maxBonus) {
        playSound("notification.warning")
        setErrorMsg(`El dado extra debe ser un entero entre 1 y ${maxBonus}.`)
        return
      }
      bonusDieRoll = parsedBonus
    }

    submittingRef.current = true
    setErrorMsg(null)
    setExpectedRange(null)
    setSubmitting(true)
    onSubmittingChange?.(true)
    let resolvedAndContinuing = false
    try {
      const isSecondStepAttack = pendingSecondStep?.kind === "attack_damage"
      const isSecondStepSpell = pendingSecondStep?.kind === "spell_damage"
      const res = await fetch("/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          sceneId,
          actorId,
          ...(skill ? { skill } : {}),
          ...(purpose ? { purpose } : {}),
          ...(targetId ? { targetId } : {}),
          ...(attackId ? { attackId } : {}),
          ...(spellId ? { spellId } : {}),
          ...(slotLevel !== undefined ? { slotLevel } : {}),
          ...(hitDiceToSpend !== undefined ? { hitDiceToSpend } : {}),
          ...(diceExpression ? { diceExpression } : {}),
          ...(damageType ? { damageType } : {}),
          ...(actionCost ? { actionCost } : {}),
          ...(keepTurn ? { keepTurn: true } : {}),
          ...(dc !== undefined ? { dc } : {}),
          ...(dcRef ? { dcRef } : {}),
          ...(isSecondStepAttack
            ? {
                dieResults: pendingSecondStep.attackDieResults,
                ...(pendingSecondStep.bonusDieRoll !== undefined
                  ? { bonusDieRoll: pendingSecondStep.bonusDieRoll }
                  : {}),
                damageDieResults: dieResults,
              }
            : isSecondStepSpell
              ? {
                  dieResults: pendingSecondStep.attackDieResults,
                  effectDieResults: dieResults,
                }
              : isSingleStepSpellEffect
                ? {
                    effectDieResults: dieResults,
                  }
                : {
                    ...(bonusDieRoll !== undefined ? { bonusDieRoll } : {}),
                    ...(purpose === "attack" ? { deferDamage: true } : {}),
                    ...(purpose === "spell" ? { deferEffect: true } : {}),
                    dieResults,
                  }),
          mode,
          ...(checkId ? { checkId } : {}),
        }),
      })

      const data = (await res.json()) as {
        ok: boolean
        code?: string
        messageEs?: string
        expectedRange?: { min: number; max: number }
        expectedMode?: "normal" | "advantage" | "disadvantage"
        expectedDieCount?: number
        damagePending?: boolean
        effectPending?: boolean
        isCritical?: boolean
        attackTotal?: number
        targetName?: string | null
        damageExpression?: string | null
        damageType?: string | null
        attackRoll?: { total: number; isCritical: boolean }
        result?: DeclareCheckToolOutput
        state?: GameState
        event?: GameEvent
        stateVersion?: number
      }

      if (data.code === "CHECK_EXPIRED" || data.code === "CHECK_NOT_FOUND") {
        playSound("notification.warning")
        onStaleResult?.(
          data.messageEs ??
            "Esa tirada pendiente ya venció o fue cancelada; el resultado se descartó.",
        )
        return
      }

      if (res.ok && data.ok && data.damagePending) {
        playSound(data.isCritical ? "hero.milestone" : "notification.success")
        setPendingSecondStep({
          kind: "attack_damage",
          attackDieResults: dieResults,
          bonusDieRoll,
          isCritical: Boolean(data.isCritical),
          attackTotal: data.attackTotal ?? 0,
          targetName: data.targetName ?? targetName,
          damageExpression: data.damageExpression ?? damageDice ?? "1d6",
          damageType: data.damageType ?? damageType,
        })
        setDie1("")
        setDie2("")
        setMultiDiceValues([])
        return
      }

      if (res.ok && data.ok && data.effectPending) {
        playSound(
          data.attackRoll?.isCritical ? "hero.milestone" : "notification.success",
        )
        setPendingSecondStep({
          kind: "spell_damage",
          attackDieResults: dieResults,
          isCritical: Boolean(data.attackRoll?.isCritical),
          attackTotal: data.attackRoll?.total ?? 0,
          targetName: data.targetName ?? targetName,
          damageExpression: data.damageExpression ?? "1d8",
          damageType: data.damageType ?? damageType,
        })
        setDie1("")
        setDie2("")
        setMultiDiceValues([])
        return
      }

      if (!res.ok || !data.ok || !data.result || !data.state || !data.event) {
        const message =
          data.messageEs ?? "El motor rechazó la tirada declarada."
        if (data.code === "IMPOSSIBLE_DIE" && !isMultiDiceStep) {
          const regexMatch =
            /Se esperaban (\d+) dado\(s\).*?"?(advantage|disadvantage|normal)"?/i.exec(
              message,
            )
          const serverMode =
            data.expectedMode ??
            (regexMatch?.[2]?.toLowerCase() as
              | "normal"
              | "advantage"
              | "disadvantage"
              | undefined)
          const serverCount =
            data.expectedDieCount ??
            (regexMatch?.[1] ? Number(regexMatch[1]) : undefined)
          if (serverCount === 2 && serverMode && serverMode !== "normal") {
            setServerOverrideMode(serverMode)
            playSound("notification.warning")
            const modeLabel =
              serverMode === "advantage" ? "ventaja" : "desventaja"
            setErrorMsg(
              `El motor requiere 2d20 por ${modeLabel}. Se conservó tu primer dado; ingresá el segundo y validá de nuevo.`,
            )
            return
          }
          if (serverCount === 1 && serverMode === "normal" && needsTwoDice) {
            setServerOverrideMode("normal")
            playSound("notification.warning")
            setErrorMsg(
              "El motor espera solo 1d20 para esta tirada (tirada normal). Confirmá el valor y validá de nuevo.",
            )
            return
          }
        }
        playSound("notification.error")
        setErrorMsg(message)
        setExpectedRange(data.expectedRange ?? null)
        pushToast({
          title: "No se pudo validar la tirada",
          description: message,
          tone: "rose",
        })
        return
      }

      setPendingSecondStep(null)
      playSound(
        data.result.naturalRoll === 20
          ? "hero.milestone"
          : "notification.success"
      )
      setVerifiedCheck({
        result: data.result,
        state: data.state,
        event: data.event,
        stateVersion: data.stateVersion,
      })
      setContinuing(true)
      resolvedAndContinuing = true
      onVerified(data.result, data.state, data.event, data.stateVersion)
    } catch {
      const networkMessage =
        "No pudimos conectar con el motor. Tus dados siguen guardados; intentá validar otra vez."
      playSound("notification.error")
      setErrorMsg(networkMessage)
      pushToast({
        title: "Error de conexión",
        description: networkMessage,
        tone: "rose",
      })
    } finally {
      submittingRef.current = false
      setSubmitting(false)
      if (!resolvedAndContinuing) {
        onSubmittingChange?.(false)
      }
    }
  }

  const isMultiDiceStep =
    Boolean(pendingSecondStep) ||
    purpose === "damage" ||
    purpose === "short_rest" ||
    isSingleStepSpellEffect
  const autoRollSpec = resolveAutoRollSpec()
  const multiDiceSlots = Array.from({ length: autoRollSpec.count }, (_, idx) =>
    multiDiceValues[idx] ?? "",
  )
  const parsedMultiPreview = isMultiDiceStep
    ? multiDiceSlots
        .map((v) => (v.trim() === "" ? Number.NaN : Number(v)))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= autoRollSpec.sides)
    : []
  const multiDiceRawSum = parsedMultiPreview.reduce((acc, n) => acc + n, 0)

  function updateMultiDieSlot(index: number, rawValue: string) {
    setMultiDiceValues((prev) => {
      const next = Array.from({ length: autoRollSpec.count }, (_, i) =>
        prev[i] ?? "",
      )
      next[index] = rawValue
      return next
    })
    setErrorMsg(null)
    setExpectedRange(null)
    const trimmed = rawValue.trim()
    if (trimmed !== "" && index < autoRollSpec.count - 1) {
      const num = Number(trimmed)
      if (
        Number.isInteger(num) &&
        num >= 1 &&
        num <= autoRollSpec.sides &&
        num * 10 > autoRollSpec.sides
      ) {
        multiInputRefs.current[index + 1]?.focus()
      }
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting || verifiedCheck) return

    if (isMultiDiceStep) {
      const parsedNums = multiDiceSlots.map((raw) =>
        raw.trim() === "" ? Number.NaN : Number(raw.trim()),
      )
      const invalidIdx = parsedNums.findIndex(
        (n) => !Number.isInteger(n) || n < 1 || n > autoRollSpec.sides,
      )
      if (invalidIdx >= 0) {
        playSound("notification.warning")
        setErrorMsg(
          `Ingresá un valor entero entre 1 y ${autoRollSpec.sides} en el dado #${invalidIdx + 1}.`,
        )
        multiInputRefs.current[invalidIdx]?.focus()
        return
      }
      await submitDieResults(parsedNums)
      return
    }

    const parsedDie1 = die1.trim() === "" ? Number.NaN : Number(die1)
    const parsedDie2 = die2.trim() === "" ? Number.NaN : Number(die2)
    const isValidDie = (value: number) =>
      Number.isInteger(value) && value >= 1 && value <= 20

    if (!isValidDie(parsedDie1)) {
      playSound("notification.warning")
      setErrorMsg(
        "El resultado del d20 debe ser un número entero entre 1 y 20."
      )
      return
    }

    if (needsTwoDice && !isValidDie(parsedDie2)) {
      playSound("notification.warning")
      setErrorMsg("Ingresá un resultado válido, entre 1 y 20, para cada d20.")
      return
    }

    const dieResults = needsTwoDice ? [parsedDie1, parsedDie2] : [parsedDie1]
    await submitDieResults(dieResults)
  }

  async function handleAutoRoll() {
    if (submitting || verifiedCheck) return
    playSound("interaction.tap")
    const spec = resolveAutoRollSpec()
    if (isMultiDiceStep) {
      const rolled = Array.from({ length: spec.count }, () => rollDie(spec.sides))
      setMultiDiceValues(rolled.map(String))
      await submitDieResults(rolled)
      return
    }
    const r1 = rollDie(20)
    setDie1(String(r1))
    if (needsTwoDice) {
      const r2 = rollDie(20)
      setDie2(String(r2))
      await submitDieResults([r1, r2])
      return
    }
    await submitDieResults([r1])
  }

  function continueNarration() {
    if (!verifiedCheck || continuing) return
    setContinuing(true)
    onVerified(
      verifiedCheck.result,
      verifiedCheck.state,
      verifiedCheck.event,
      verifiedCheck.stateVersion
    )
  }

  const activeDie = pendingSecondStep
    ? parseDieType(pendingSecondStep.damageExpression)
    : purpose === "damage"
      ? parseDieType(diceExpression ?? damageDice)
      : isSingleStepSpellEffect
        ? parseDieType(spellEffectExpression ?? diceExpression)
        : purpose === "short_rest"
          ? parseDieType(actor?.hitDice?.die ?? "d8")
          : "d20"
  const effectiveSpellSlug = spellId ?? (purpose === "spell" ? skill : undefined)
  const spellMeta = effectiveSpellSlug
    ? resolveSpellIconMeta(effectiveSpellSlug)
    : null
  const spellLabel = effectiveSpellSlug
    ? spellDisplayName(effectiveSpellSlug)
    : "Conjuro"

  const headerTitle =
    purpose === "attack"
      ? `Ataque${targetName ? ` contra ${targetName}` : ""}`
      : purpose === "spell"
        ? `${spellLabel}${targetName ? ` contra ${targetName}` : ""}`
        : purpose === "save"
          ? `Salvación de ${SKILL_LABELS[skill ?? ""] ?? skill ?? "Característica"}`
          : purpose === "initiative"
            ? "Iniciativa"
            : purpose === "damage"
              ? `Daño${diceExpression ? ` (${diceExpression})` : ""}`
              : purpose === "death_save"
                ? "Salvación contra la muerte"
                : purpose === "short_rest"
                  ? "Descanso corto · Dados de Golpe"
                  : (SKILL_LABELS[skill ?? ""] ?? skill ?? "Prueba")

  const targetBadgeLabel: string | null = verifiedCheck
    ? purpose === "attack"
      ? `CA ${verifiedCheck.result.dc}`
      : purpose === "spell"
        ? verifiedCheck.result.hit !== undefined
          ? `CA ${verifiedCheck.result.dc}`
          : verifiedCheck.result.damageApplied !== undefined
            ? `Daño ${verifiedCheck.result.damageApplied}`
            : verifiedCheck.result.healingApplied !== undefined
              ? `+${verifiedCheck.result.healingApplied} PG`
              : "Conjuro"
        : purpose === "initiative"
          ? `Inic. ${verifiedCheck.result.declaredTotal}`
          : purpose === "damage"
            ? `Daño ${verifiedCheck.result.damageApplied ?? verifiedCheck.result.declaredTotal}`
            : purpose === "death_save"
              ? "CD 10"
              : purpose === "short_rest"
                ? `+${verifiedCheck.result.declaredTotal} PG`
                : `CD ${verifiedCheck.result.dc}`
    : pendingSecondStep
      ? pendingSecondStep.damageExpression
      : purpose === "attack"
        ? targetAc !== undefined
          ? `CA ${targetAc}`
          : "Combate"
        : purpose === "spell"
          ? isSingleStepSpellEffect && spellEffectExpression
            ? spellEffectExpression
            : targetAc !== undefined
              ? `CA ${targetAc}`
              : "Conjuro"
          : purpose === "initiative"
            ? "d20 + DES"
            : purpose === "damage"
              ? (diceExpression ?? damageDice ?? "Dados de daño")
              : purpose === "death_save"
                ? "CD 10"
                : purpose === "short_rest"
                  ? `${hitDiceToSpend ?? 1}${actor?.hitDice?.die ?? "d8"}`
                  : purpose === "investigate"
                    ? "Investigación · pistas"
                    : dc !== undefined
                      ? `CD ${dc}`
                      : dcRef
                        ? `CD · ${dcRef}`
                        : null

  const content = (
    <section
      aria-label={`Tirada física de ${headerTitle}`}
      className="overflow-hidden rounded-none border border-border border-l-2 border-l-amber-500 bg-card text-card-foreground"
    >
      <div className="border-b border-border bg-amber-500/[0.06] px-4 py-4 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-none border border-dice/40 bg-dice/10 text-dice">
              {verifiedCheck ? (
                verifiedCheck.result.success ? (
                  <SparklesIcon className="size-5" aria-hidden="true" />
                ) : (
                  <DieIcon die={activeDie} className="size-5" />
                )
              ) : spellMeta ? (
                <SpellSchoolIcon school={spellMeta.school} className="size-5" />
              ) : (
                <DieIcon die={activeDie} className="size-5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-[0.18em] text-amber-700 uppercase dark:text-amber-300">
                Tirada física
                {actorName
                  ? ` · ${actorName}${playerName ? ` (${playerName})` : ""}`
                  : ""}
              </p>
              <h2 className="mt-0.5 truncate font-serif text-lg leading-tight font-semibold sm:text-xl">
                {headerTitle}
              </h2>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            {purpose === "attack" && actionCost && actionCost !== "action" && (
              <span className="rounded-none border border-primary/35 bg-primary/10 px-2 py-1 font-mono text-[10px] font-semibold uppercase text-primary">
                {actionCost === "bonus_action"
                  ? "Adicional"
                  : actionCost === "reaction"
                    ? "Reacción"
                    : "Libre"}
              </span>
            )}
            {queuePosition && queuePosition.total > 1 && (
              <span className="rounded-none border border-amber-500/35 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-700 tabular-nums dark:text-amber-300">
                Tirada {queuePosition.current} de {queuePosition.total}
              </span>
            )}
            {!verifiedCheck && onCancel && (
              <span
                title="Tiempo límite antes de cerrar la tirada pendiente"
                aria-label={`Vence en ${formattedRemaining}`}
                className="rounded-none border border-border bg-background/80 px-2 py-1 font-mono text-[10px] font-medium text-muted-foreground tabular-nums"
              >
                Vence en {formattedRemaining}
              </span>
            )}
            {targetBadgeLabel && (
              <span className="rounded-none border border-border bg-background/80 px-2.5 py-1 font-mono text-xs font-semibold text-foreground tabular-nums">
                {targetBadgeLabel}
              </span>
            )}
          </div>
        </div>

        <ol
          aria-label="Etapas de la tirada"
          className="mt-4 grid grid-cols-3 gap-2 border-t border-border/60 pt-3"
        >
          {CHECK_STEPS.map((step, index) => {
            const currentStep = verifiedCheck ? 2 : 1
            const isComplete = index < currentStep
            const isCurrent = index === currentStep

            return (
              <li
                key={step}
                aria-current={isCurrent ? "step" : undefined}
                className="flex min-w-0 items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex size-4 shrink-0 items-center justify-center rounded-none border font-mono text-[9px] font-semibold tabular-nums ${
                    isComplete
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : isCurrent
                        ? "border-amber-500 bg-amber-500 text-amber-950"
                        : "border-border bg-background/50 text-muted-foreground"
                  }`}
                >
                  {isComplete ? <CheckIcon className="size-2.5" /> : index + 1}
                </span>
                <span className="sr-only">
                  Paso {index + 1} de {CHECK_STEPS.length}:{" "}
                </span>
                <span
                  className={`truncate text-[10px] sm:text-xs ${
                    isCurrent
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  {step}
                </span>
              </li>
            )
          })}
        </ol>
      </div>

      {!verifiedCheck && readOnlyReasonEs && !hostOverrideUnlocked ? (
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          {promptEs && (
            <p className="text-sm leading-relaxed text-foreground/90">
              {promptEs}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-amber-500/35 bg-amber-500/[0.06] px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200">
            <span className="inline-flex items-center gap-2">
              <LoaderCircleIcon className="size-3.5 animate-spin shrink-0" />
              <span>{readOnlyReasonEs}</span>
            </span>
            {canHostOverride && (
              <div className="flex items-center gap-2">
                {onCancel && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="rounded-none"
                    disabled={cancelling}
                    onClick={() => void handleManualCancel()}
                  >
                    Cancelar tirada
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="rounded-none"
                  onClick={() => {
                    playSound("interaction.toggle")
                    setHostOverrideUnlocked(true)
                  }}
                >
                  Resolver como anfitrión
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : verifiedCheck ? (
        <div
          aria-live="polite"
          className="flex flex-col gap-4 p-4 motion-reduce:animate-none sm:p-5"
        >
          <div
            className={`rounded-none border border-l-2 p-4 ${
              verifiedCheck.result.success
                ? "border-emerald-500/35 border-l-emerald-500 bg-emerald-500/[0.07]"
                : "border-rose-500/35 border-l-rose-500 bg-rose-500/[0.06]"
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p
                  className={`text-xs font-semibold tracking-[0.14em] uppercase ${
                    verifiedCheck.result.success
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-rose-700 dark:text-rose-300"
                  }`}
                >
                  Resultado verificado
                </p>
                <h3 className="mt-1 font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
                  {verifiedCheck.result.success
                    ? "Lo lograste"
                    : "No alcanzó esta vez"}
                </h3>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                  Total
                </p>
                <p className="font-mono text-3xl font-bold text-foreground tabular-nums">
                  {verifiedCheck.result.declaredTotal}
                </p>
              </div>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {verifiedCheck.result.purpose === "attack"
                ? verifiedCheck.result.hit
                  ? `Impacto${verifiedCheck.result.isCritical ? " CRÍTICO" : ""} contra ${verifiedCheck.result.targetName ?? "objetivo"}: ${verifiedCheck.result.damageApplied ?? 0} de daño (${verifiedCheck.result.damageType ?? ""}).${verifiedCheck.result.targetDefeated ? " ¡Derrotado!" : ` (${verifiedCheck.result.targetHpAfter ?? "?"} PG restantes)`}${verifiedCheck.result.nextActiveCombatantName ? ` · Siguiente turno: ${verifiedCheck.result.nextActiveCombatantName}.` : ""}`
                  : `El ataque no superó la CA ${verifiedCheck.result.dc}.${verifiedCheck.result.nextActiveCombatantName ? ` Siguiente turno: ${verifiedCheck.result.nextActiveCombatantName}.` : ""}`
                : verifiedCheck.result.purpose === "spell"
                  ? verifiedCheck.result.hit === false
                    ? `${verifiedCheck.result.spellNameEs ?? spellLabel} no superó la CA ${verifiedCheck.result.dc}.`
                    : verifiedCheck.result.damageApplied !== undefined
                      ? `${verifiedCheck.result.spellNameEs ?? spellLabel}${verifiedCheck.result.isCritical ? " ¡CRÍTICO!" : ""}: ${verifiedCheck.result.damageApplied} de daño${verifiedCheck.result.damageType ? ` (${verifiedCheck.result.damageType})` : ""}${verifiedCheck.result.targetName ? ` a ${verifiedCheck.result.targetName}` : ""}.`
                      : verifiedCheck.result.healingApplied !== undefined
                        ? `${verifiedCheck.result.spellNameEs ?? spellLabel}: +${verifiedCheck.result.healingApplied} PG${verifiedCheck.result.targetName ? ` para ${verifiedCheck.result.targetName}` : ""}.`
                        : (verifiedCheck.result.messageEs ?? `${verifiedCheck.result.spellNameEs ?? spellLabel} resuelto.`)
                  : verifiedCheck.result.purpose === "initiative"
                    ? `Iniciativa fijada en ${verifiedCheck.result.declaredTotal}.`
                    : verifiedCheck.result.purpose === "damage"
                      ? `Daño aplicado: ${verifiedCheck.result.damageApplied ?? verifiedCheck.result.declaredTotal}.`
                      : verifiedCheck.result.margin >= 0
                        ? `Superaste la CD por ${verifiedCheck.result.margin}.`
                        : `Te faltó ${Math.abs(verifiedCheck.result.margin)} para alcanzar la CD.`}
            </p>
            {verifiedCheck.result.unlockedClues &&
              verifiedCheck.result.unlockedClues.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-emerald-500/20 pt-2.5">
                  {verifiedCheck.result.unlockedClues.map((clue) => (
                    <span
                      key={clue.id}
                      className="rounded-none border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                    >
                      Pista: {clue.titleEs}
                    </span>
                  ))}
                </div>
              )}
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              Desglose de la tirada
            </p>
            <div className="grid grid-cols-3 divide-x divide-border border border-border bg-muted/20">
              {verifiedCheck.result.purpose === "spell" &&
              verifiedCheck.result.hit === undefined ? (
                <>
                  <div className="p-3">
                    <p className="text-[10px] text-muted-foreground">
                      Dados físicos
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                      {verifiedCheck.result.dieResults.join(", ") || "—"}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[10px] text-muted-foreground">
                      Modificador
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                      {verifiedCheck.result.expectedModifier > 0 ? "+" : ""}
                      {verifiedCheck.result.expectedModifier}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[10px] text-muted-foreground">
                      {verifiedCheck.result.dc > 0
                        ? "CD salvación"
                        : "Efecto"}
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                      {verifiedCheck.result.dc > 0
                        ? verifiedCheck.result.dc
                        : verifiedCheck.result.healingApplied !== undefined
                          ? `+${verifiedCheck.result.healingApplied}`
                          : verifiedCheck.result.declaredTotal}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-3">
                    <p className="text-[10px] text-muted-foreground">
                      Dado{needsTwoDice ? " elegido" : " físico"}
                    </p>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-mono text-xl font-bold tabular-nums">
                        {verifiedCheck.result.naturalRoll}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        d20
                      </span>
                    </div>
                  </div>
                  <div className="p-3">
                    <p className="text-[10px] text-muted-foreground">
                      Modificador
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                      {verifiedCheck.result.expectedModifier > 0 ? "+" : ""}
                      {verifiedCheck.result.expectedModifier}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[10px] text-muted-foreground">
                      {verifiedCheck.result.purpose === "attack"
                        ? "CA objetivo"
                        : "Clase de dificultad"}
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                      {verifiedCheck.result.dc}
                    </p>
                  </div>
                </>
              )}
            </div>
            {verifiedCheck.result.breakdown &&
              verifiedCheck.result.breakdown.length > 0 && (
                <div className="flex flex-wrap gap-1 border border-border bg-muted/15 px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                  {verifiedCheck.result.breakdown.map((item, idx) => (
                    <span
                      key={`${item.slug}-${idx}`}
                      className={cn(
                        "rounded-none border px-1.5 py-0.5",
                        item.ignored
                          ? "border-border/60 bg-muted/40 text-muted-foreground line-through opacity-60"
                          : item.value >= 0
                            ? "border-border bg-background/80 text-foreground"
                            : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                      )}
                      title={
                        item.ignored
                          ? `Anulado por apilamiento (${item.type})`
                          : `${item.labelEs} (${item.type})`
                      }
                    >
                      {item.labelEs} {item.value >= 0 ? `+${item.value}` : item.value}
                      {item.diceExpression ? ` (${item.diceExpression})` : ""}
                    </span>
                  ))}
                </div>
              )}
          </div>

          {needsTwoDice && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{effectiveMode === "advantage" ? "Ventaja" : "Desventaja"}:</span>
              {verifiedCheck.result.dieResults.map((roll, index) => {
                const keptIndex = verifiedCheck.result.dieResults.reduce(
                  (bestIndex, value, candidateIndex, rolls) => {
                    const isBetter =
                      effectiveMode === "advantage"
                        ? value > rolls[bestIndex]
                        : value < rolls[bestIndex]
                    return isBetter ? candidateIndex : bestIndex
                  },
                  0
                )
                const kept = index === keptIndex

                return (
                  <span
                    key={`${roll}-${index}`}
                    aria-label={`${roll}, ${kept ? "dado considerado" : "dado descartado"}`}
                    className={`inline-flex items-center gap-1 rounded-none border px-2 py-1 font-mono tabular-nums ${
                      kept
                        ? "border-amber-500/40 bg-amber-500/10 font-semibold text-foreground"
                        : "border-border bg-muted/30 text-muted-foreground line-through"
                    }`}
                  >
                    {kept ? (
                      <CheckIcon className="size-3" aria-hidden="true" />
                    ) : (
                      <XIcon className="size-3" aria-hidden="true" />
                    )}
                    {roll}
                  </span>
                )
              })}
            </div>
          )}

          <div className="flex justify-end border-t border-border pt-3">
            <Button
              type="button"
              className="rounded-none"
              disabled={continuing}
              onClick={continueNarration}
            >
              {continuing ? (
                <>
                  <LoaderCircleIcon
                    className="animate-spin"
                    data-icon="inline-start"
                  />
                  Enviando al DM…
                </>
              ) : (
                <>
                  {queuePosition &&
                  queuePosition.current < queuePosition.total
                    ? "Siguiente tirada"
                    : "Continuar narración"}
                  <ArrowRightIcon data-icon="inline-end" />
                </>
              )}
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-4 p-4 sm:p-5"
        >
          <div className="rounded-none border border-border border-l-2 border-l-amber-500/75 bg-muted/20 p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              <span className="inline-flex size-5 items-center justify-center rounded-none bg-amber-500/10 text-amber-700 dark:text-amber-300">
                <SparklesIcon className="size-3" aria-hidden="true" />
              </span>
              Qué está en juego
            </div>
            <p className="mt-2 text-sm leading-relaxed text-foreground/90">
              {promptEs ??
                "Hacé tu tirada física y declarala para resolver la acción."}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-base font-semibold">Tu tirada</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {pendingSecondStep
                  ? `Tirá ${autoRollSpec.label} de daño en tu mesa e ingresá los resultados brutos.`
                  : purpose === "damage"
                    ? `Tirá ${autoRollSpec.label} de daño en tu mesa e ingresá los resultados brutos.`
                    : purpose === "short_rest"
                      ? `Tirá ${autoRollSpec.label} de Golpe en tu mesa e ingresá los resultados.`
                      : isSingleStepSpellEffect
                        ? resolvedCoreSpell?.kind === "heal"
                          ? `Tirá ${autoRollSpec.label} de curación en tu mesa e ingresá cada dado.`
                          : `Tirá ${autoRollSpec.label} en tu mesa e ingresá los resultados brutos de cada dado.`
                        : needsTwoDice
                          ? effectiveMode === "advantage"
                            ? "Tirá 2d20 y el motor conservará el resultado mayor."
                            : "Tirá 2d20 y el motor conservará el resultado menor."
                          : "Tirá 1d20 en tu mesa e ingresá el resultado."}
              </p>
              {!isMultiDiceStep &&
                effectiveModePreview.reasonsEs.length > 0 && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {effectiveModePreview.reasonsEs.join(" · ")}
                  </p>
                )}
            </div>
            {!isMultiDiceStep && (
              <span
                className={cn(
                  "rounded-none border px-2.5 py-1 text-[10px] font-medium",
                  effectiveMode === "normal"
                    ? "border-border bg-background text-muted-foreground"
                    : effectiveMode === "advantage"
                      ? "border-success/40 bg-success/10 text-success"
                      : "border-destructive/40 bg-destructive/10 text-destructive",
                )}
              >
                {effectiveMode === "normal"
                  ? "Tirada normal"
                  : effectiveMode === "advantage"
                    ? "Con ventaja"
                    : "Con desventaja"}
              </span>
            )}
          </div>

          {pendingSecondStep && (
            <div className="rounded-none border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground">
              <span className="font-semibold text-primary">
                {pendingSecondStep.isCritical ? "¡Crítico!" : "¡Impacto!"}
              </span>{" "}
              (total {pendingSecondStep.attackTotal}
              {pendingSecondStep.targetName
                ? ` vs ${pendingSecondStep.targetName}`
                : ""}
              ). Ahora tirá el daño:{" "}
              <span className="font-mono font-semibold">
                {pendingSecondStep.damageExpression}
              </span>
              {pendingSecondStep.isCritical ? " (dados dobles por crítico)" : ""}
              .
            </div>
          )}

          {isMultiDiceStep ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>
                  {pendingSecondStep
                    ? `Dados de daño (${pendingSecondStep.damageExpression})`
                    : purpose === "short_rest"
                      ? "Dados de Golpe físicos"
                      : isSingleStepSpellEffect
                        ? resolvedCoreSpell?.kind === "heal"
                          ? `Dados de curación (${spellEffectExpression ?? autoRollSpec.label})`
                          : `Dados de efecto (${spellEffectExpression ?? autoRollSpec.label})`
                        : `Dados de daño (${diceExpression ?? "físicos"})`}
                </span>
                <span className="font-mono text-[10px] tabular-nums">
                  {autoRollSpec.count} dado{autoRollSpec.count === 1 ? "" : "s"} · d
                  {autoRollSpec.sides}
                </span>
              </div>
              <div
                className={cn(
                  "grid gap-2",
                  autoRollSpec.count === 1
                    ? "grid-cols-1"
                    : autoRollSpec.count === 2
                      ? "grid-cols-2"
                      : autoRollSpec.count === 3
                        ? "grid-cols-3"
                        : "grid-cols-2 sm:grid-cols-4",
                )}
              >
                {multiDiceSlots.map((slotValue, index) => (
                  <label
                    key={`${autoRollSpec.count}-${autoRollSpec.sides}-${index}`}
                    className="flex min-w-0 flex-col gap-1.5 rounded-none border border-border bg-background/60 p-2.5 transition-colors focus-within:border-amber-500/70 focus-within:bg-amber-500/[0.04]"
                  >
                    <span className="flex items-center justify-between gap-1 text-[10px] font-medium text-muted-foreground">
                      <span>Dado #{index + 1}</span>
                      <span className="font-mono tabular-nums">
                        1–{autoRollSpec.sides}
                      </span>
                    </span>
                    <Input
                      ref={(el) => {
                        multiInputRefs.current[index] = el
                      }}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={autoRollSpec.sides}
                      step={1}
                      placeholder="—"
                      aria-label={`Resultado del dado ${index + 1} (d${autoRollSpec.sides})`}
                      aria-invalid={Boolean(errorMsg)}
                      aria-describedby={
                        errorMsg ? "hybrid-check-error" : undefined
                      }
                      autoComplete="off"
                      className="h-12 rounded-none border-0 bg-transparent text-center font-mono text-2xl font-bold tabular-nums shadow-none placeholder:text-muted-foreground/25 focus-visible:ring-0"
                      value={slotValue}
                      onChange={(event) =>
                        updateMultiDieSlot(index, event.target.value)
                      }
                      disabled={submitting}
                    />
                  </label>
                ))}
              </div>
              {parsedMultiPreview.length > 0 && (
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Suma bruta: {multiDiceRawSum} ({parsedMultiPreview.length}/
                  {autoRollSpec.count} dados)
                </p>
              )}
            </div>
          ) : (
            <div
              className={`grid gap-3 ${needsTwoDice ? "grid-cols-2" : "grid-cols-1"}`}
            >
              {[0, ...(needsTwoDice ? [1] : [])].map((index) => {
                const value = index === 0 ? die1 : die2
                const setValue = index === 0 ? setDie1 : setDie2

                return (
                  <label
                    key={index}
                    className="group flex min-w-0 flex-col gap-2 rounded-none border border-border bg-background/60 p-3 transition-colors focus-within:border-amber-500/70 focus-within:bg-amber-500/[0.04]"
                  >
                    <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                      <span>
                        Dado físico {needsTwoDice ? `#${index + 1}` : "d20"}
                      </span>
                      <span className="font-mono text-[10px]">1–20</span>
                    </span>
                    <span className="relative">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={20}
                        step={1}
                        placeholder="—"
                        aria-label={`Resultado del dado d20${needsTwoDice ? ` número ${index + 1}` : ""}`}
                        aria-invalid={Boolean(errorMsg)}
                        aria-describedby={
                          errorMsg ? "hybrid-check-error" : undefined
                        }
                        autoComplete="off"
                        className="h-16 rounded-none border-0 bg-transparent text-center font-mono text-4xl font-bold tabular-nums shadow-none placeholder:text-muted-foreground/25 focus-visible:ring-0"
                        value={value}
                        onChange={(event) => {
                          setValue(event.target.value)
                          setErrorMsg(null)
                          setExpectedRange(null)
                        }}
                        disabled={submitting}
                      />
                    </span>
                  </label>
                )
              })}
            </div>
          )}

          {activeBonusDie && !pendingSecondStep && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 rounded-none border border-border bg-background/60 p-3">
                <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span>Dado extra ({activeBonusDie.label})</span>
                  <span className="font-mono text-[10px]">
                    {activeBonusDie.dice} (opcional)
                  </span>
                </span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={activeBonusDie.maxSides}
                  step={1}
                  placeholder="Vacío = motor tira"
                  value={bonusDieInput}
                  onChange={(e) => {
                    setBonusDieInput(e.target.value)
                    setErrorMsg(null)
                  }}
                  disabled={submitting}
                  className="h-9 rounded-none font-mono text-sm tabular-nums"
                />
              </label>
            </div>
          )}

          {errorMsg && (
            <Alert
              id="hybrid-check-error"
              role="alert"
              variant="destructive"
              aria-live="assertive"
              className="rounded-none border-l-2 border-l-destructive"
            >
              <AlertTitle>No se pudo validar la tirada</AlertTitle>
              <AlertDescription>
                {errorMsg}
                {expectedRange
                  ? ` Rango esperado para el total: ${expectedRange.min}–${expectedRange.max}.`
                  : ""}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
              El motor suma el modificador de tu ficha y verifica la tirada. No
              ingreses el total.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {onCancel && (
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  disabled={submitting || cancelling}
                  onClick={() => void handleManualCancel()}
                  className="rounded-none text-muted-foreground hover:text-foreground"
                >
                  Cancelar tirada
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={submitting || cancelling}
                onClick={() => void handleAutoRoll()}
                title={`Tirar ${autoRollSpec.label} digitalmente por vos`}
                className="rounded-none border-primary/45 bg-primary/10 text-primary hover:bg-primary/20 hover:text-primary"
              >
                <DieIcon die={activeDie} className="size-4" />
                Tirar por mí
              </Button>
              <Button
                type="submit"
                size="lg"
                disabled={submitting}
                className="rounded-none sm:min-w-44"
              >
                {submitting ? (
                  <>
                    <LoaderCircleIcon
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                    Validando tirada
                  </>
                ) : (
                  <>
                    <DieIcon die={activeDie} className="size-4" />
                    Validar resultado
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      )}
    </section>
  )

  if (!sticky) return content

  return (
    <div className="sticky bottom-2 isolate z-50 mx-auto w-full max-w-[700px] px-3 pt-2 sm:px-6">
      {content}
    </div>
  )
}
