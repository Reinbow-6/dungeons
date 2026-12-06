"use client"

import type { Character, GameEvent, GameState } from "@dungeons/rules"
import { DicesIcon, LoaderCircleIcon } from "lucide-react"
import * as React from "react"

import type { DeclareCheckToolOutput } from "@/agent/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider"
import { cn } from "@/lib/utils"

type RollTab = "save" | "initiative" | "damage"

const ABILITIES = [
  { id: "str", label: "FUE" },
  { id: "dex", label: "DES" },
  { id: "con", label: "CON" },
  { id: "int", label: "INT" },
  { id: "wis", label: "SAB" },
  { id: "cha", label: "CAR" },
] as const

export interface ManualRollCardProps {
  campaignId: string
  sceneId: string
  actor: Character
  targets: Array<{ id: string; name: string }>
  onResolved?: (nextState: GameState, event: GameEvent) => void
}

export function ManualRollCard({
  campaignId,
  sceneId,
  actor,
  targets,
  onResolved,
}: ManualRollCardProps) {
  const { playSound } = useSensoryUI()
  const isHybrid = actor.rollAuthority === "player-declared"

  const [tab, setTab] = React.useState<RollTab>("save")
  const [ability, setAbility] = React.useState<string>("dex")
  const [dcInput, setDcInput] = React.useState<string>("12")
  const [diceExpr, setDiceExpr] = React.useState<string>("1d8")
  const [targetId, setTargetId] = React.useState<string>(actor.id)
  const effectiveTargetId = targets.some((t) => t.id === targetId)
    ? targetId
    : actor.id
  const [rawDice, setRawDice] = React.useState<string>("")
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [lastResult, setLastResult] =
    React.useState<DeclareCheckToolOutput | null>(null)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting) return
    setErrorMsg(null)

    let dieResults: number[] | undefined
    if (isHybrid) {
      const tokens = rawDice
        .trim()
        .split(/[\s,;+]+/)
        .filter(Boolean)
      const parsed = tokens.map((t) => Number(t))
      if (
        parsed.length === 0 ||
        parsed.some((n) => !Number.isInteger(n) || n < 1 || n > 100)
      ) {
        playSound("notification.warning")
        setErrorMsg(
          tab === "damage"
            ? "Ingresá los dados brutos separados por coma (ej. 6 o 4, 3)."
            : "Ingresá el resultado del d20 (1–20).",
        )
        return
      }
      if (tab !== "damage" && (parsed.length !== 1 || parsed[0]! > 20)) {
        playSound("notification.warning")
        setErrorMsg("El d20 debe ser un entero entre 1 y 20.")
        return
      }
      dieResults = parsed
    }

    const dc = Number(dcInput)
    if (tab === "save" && (!Number.isInteger(dc) || dc < 1 || dc > 40)) {
      playSound("notification.warning")
      setErrorMsg("La CD debe ser un entero entre 1 y 40.")
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch("/api/game/declare-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          sceneId,
          actorId: actor.id,
          purpose: tab,
          ...(tab === "save" ? { skill: ability, dc } : {}),
          ...(tab === "damage"
            ? { diceExpression: diceExpr.trim() || "1d8", targetId: effectiveTargetId }
            : {}),
          ...(isHybrid ? { dieResults } : { autoRoll: true }),
        }),
      })

      const data = (await res.json()) as {
        ok: boolean
        messageEs?: string
        result?: DeclareCheckToolOutput
        state?: GameState
        event?: GameEvent
      }

      if (!res.ok || !data.ok || !data.result || !data.state || !data.event) {
        playSound("notification.error")
        setErrorMsg(data.messageEs ?? "El motor rechazó la tirada.")
        return
      }

      playSound("notification.success")
      setLastResult(data.result)
      setRawDice("")
      onResolved?.(data.state, data.event)
    } catch {
      playSound("notification.error")
      setErrorMsg("No se pudo conectar con el motor.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      aria-label="Tiradas rápidas"
      className="rounded-none border border-border bg-card/60 p-3 text-xs"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
          <DicesIcon className="size-3.5 text-primary" aria-hidden="true" />
          Tirada rápida
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {isHybrid ? "Híbrido · solo dados" : "Digital · auto"}
        </span>
      </div>

      <div className="mb-2.5 grid grid-cols-3 border border-border">
        {(
          [
            { id: "save", label: "Salvación" },
            { id: "initiative", label: "Iniciativa" },
            { id: "damage", label: "Daño" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTab(item.id)
              setErrorMsg(null)
              setLastResult(null)
            }}
            className={cn(
              "px-2 py-1.5 text-[11px] font-medium transition-colors",
              tab === item.id
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        {tab === "save" && (
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Característica de salvación"
              value={ability}
              onChange={(e) => setAbility(e.target.value)}
              className="h-8 rounded-none border border-input bg-background px-2 text-xs"
            >
              {ABILITIES.map((ab) => (
                <option key={ab.id} value={ab.id}>
                  {ab.label}
                </option>
              ))}
            </select>
            <Input
              aria-label="CD de salvación"
              type="number"
              min={1}
              max={40}
              value={dcInput}
              onChange={(e) => setDcInput(e.target.value)}
              placeholder="CD"
              className="h-8 rounded-none font-mono text-xs"
            />
          </div>
        )}

        {tab === "damage" && (
          <div className="grid grid-cols-2 gap-2">
            <Input
              aria-label="Expresión de dados de daño"
              value={diceExpr}
              onChange={(e) => setDiceExpr(e.target.value)}
              placeholder="1d8+3"
              className="h-8 rounded-none font-mono text-xs"
            />
            <select
              aria-label="Objetivo del daño"
              value={effectiveTargetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="h-8 rounded-none border border-input bg-background px-2 text-xs"
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {isHybrid && (
          <Input
            aria-label={
              tab === "damage"
                ? "Resultado bruto de los dados de daño"
                : "Resultado bruto del d20"
            }
            value={rawDice}
            onChange={(e) => setRawDice(e.target.value)}
            placeholder={
              tab === "damage"
                ? `Dados brutos para ${diceExpr || "1d8"} (ej. 5 o 4, 3)`
                : "Resultado del d20 (1–20)"
            }
            className="h-8 rounded-none font-mono text-xs"
          />
        )}

        <Button
          type="submit"
          size="sm"
          disabled={submitting}
          className="h-8 w-full rounded-none text-xs"
        >
          {submitting ? (
            <LoaderCircleIcon className="mr-1.5 size-3.5 animate-spin" />
          ) : null}
          {isHybrid ? "Validar y registrar" : "Tirar ahora"}
        </Button>

        {errorMsg && (
          <p className="text-[11px] text-destructive" role="alert">
            {errorMsg}
          </p>
        )}

        {lastResult && (
          <div className="rounded-none border border-border bg-background/80 px-2.5 py-2 font-mono text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                {lastResult.purpose === "initiative"
                  ? `Iniciativa: ${lastResult.declaredTotal}`
                  : lastResult.purpose === "damage"
                    ? `Daño: ${lastResult.damageApplied ?? lastResult.declaredTotal}`
                    : `Total: ${lastResult.declaredTotal} (CD ${lastResult.dc})`}
              </span>
              {lastResult.purpose === "save" && (
                <span
                  className={cn(
                    "font-semibold",
                    lastResult.success ? "text-emerald-600" : "text-destructive",
                  )}
                >
                  {lastResult.success ? "Éxito" : "Fallo"}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              Dados [{lastResult.dieResults.join(", ")}]
              {lastResult.expectedModifier !== 0
                ? ` ${lastResult.expectedModifier > 0 ? "+" : "-"} ${Math.abs(lastResult.expectedModifier)}`
                : ""}
            </p>
          </div>
        )}
      </form>
    </section>
  )
}
