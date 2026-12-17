"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  BookOpenIcon,
  CompassIcon,
  DicesIcon,
  ScrollTextIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";

const HOW_TO_PLAY_STEPS = [
  {
    step: "01",
    title: "Elegí tu aventura y tu mesa",
    description:
      "Seleccioná un módulo integrado o importá un paquete JSON propio. Podés jugar en solitario o armar una mesa local de hasta 6 héroes.",
    placeholderLabel: "Captura pendiente: selector de módulo y héroes",
    icon: CompassIcon,
  },
  {
    step: "02",
    title: "Escribí o dictá qué intenta tu grupo",
    description:
      "Describí libremente qué querés investigar, negociar o atacar. En modo Auto el motor resuelve los dados; en Manual tirás tus dados físicos reales.",
    placeholderLabel: "Captura pendiente: escena narrativa y tirada",
    icon: DicesIcon,
  },
  {
    step: "03",
    title: "Cada decisión queda en tu Diario",
    description:
      "Las pistas descubiertas, el avance de la misión, tus conjuros activos y la memoria de la historia se actualizan automáticamente en el panel lateral.",
    placeholderLabel: "Captura pendiente: Diario de escena y memoria",
    icon: ScrollTextIcon,
  },
] as const;

export const CHANGELOG_ENTRIES = [
  {
    tag: "Modo Manual",
    title: "Tiradas físicas y conjuros más fieles a tu mesa",
    summary:
      "Se corrigió un error donde las tiradas secundarias podían quedar fijas en 1. Los conjuros de curación o salvación ahora toman tus dados sin pedir un d20 innecesario, y Bendición aplica correctamente en ataques con conjuro.",
  },
  {
    tag: "Combate",
    title: "Velocidad, iniciativa y tablero táctico reales",
    summary:
      "Se corrigió un error en la velocidad inicial de los enemigos y en el orden tras tirar iniciativa manual en la primera ronda. Ahora el tablero muestra la CA y la velocidad efectivas reales de cada combatiente.",
  },
  {
    tag: "Personaje",
    title: "Conjuros de clase, maestrías y tienda completa",
    summary:
      "Se corrigió un error que mostraba conjuros de otras clases al subir de nivel. Además, se sumaron las armaduras faltantes en la tienda (filtrando armas sin soporte) y Pícaro y Explorador ya reciben sus maestrías en nivel 1.",
  },
  {
    tag: "Motor",
    title: "Whale y Dice v2 con DeepSeek V4.1 Flash (1214) y salas",
    summary:
      "Se actualizaron Whale y Dice v2 a DeepSeek V4.1 Flash (1214), y se corrigieron la pausa durante el combate, la expulsión limpia al cerrar sala y las penalizaciones de sigilo o velocidad por armadura.",
  },
  {
    tag: "Nuevo",
    title: "Inicio guiado multipaso y menú unificado",
    summary:
      "Pantalla de bienvenida limpia en cuatro pasos con configuración clara de módulo, modo de dados y grupo antes de abrir la mesa.",
  },
  {
    tag: "HUD",
    title: "Diario unificado con Escena, Pistas y Memoria",
    summary:
      "El panel derecho ahora agrupa la ficha táctica y el Diario con secciones desplegables, dejando el Log técnico oculto en Ajustes de Desarrollador.",
  },
  {
    tag: "Reglas",
    title: "Efectos activos, bonificadores con origen y concentración",
    summary:
      "Conjuros como Guía o Bendición aplican modificadores verificables por el motor y limpian la concentración automáticamente al terminar.",
  },
  {
    tag: "Aventuras",
    title: "Módulos importables (.json) y mesa local 1–4",
    summary:
      "Importá aventuras propias y jugá por turnos o en grupo desde la misma pantalla con modo Auto o Manual.",
  },
] as const;

export function HowToPlayDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { playSound } = useSensoryUI();

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        playSound(next ? "overlay.open" : "overlay.close");
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[min(640px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-card text-xs text-foreground shadow-2xl outline-none"
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5">
            <div className="flex items-center gap-2">
              <BookOpenIcon className="size-4 text-primary" />
              <div>
                <Dialog.Title className="font-serif text-base font-semibold tracking-tight">
                  ¿Cómo se juega?
                </Dialog.Title>
                <Dialog.Description className="text-[11px] text-muted-foreground">
                  Tres pasos básicos para empezar tu primera crónica en Dungeons.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Cerrar guía"
                  className="rounded-none text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-4" />
                </Button>
              }
            />
          </div>

          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            {HOW_TO_PLAY_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.step}
                  className="grid gap-3 rounded-none border border-border bg-background/60 p-3 sm:grid-cols-[168px_1fr]"
                >
                  <div className="flex aspect-video flex-col items-center justify-center gap-1.5 rounded-none border border-dashed border-border bg-muted/30 px-2 text-center">
                    <Icon className="size-5 text-primary/80" />
                    <span className="font-mono text-[10px] leading-tight text-muted-foreground">
                      {item.placeholderLabel}
                    </span>
                  </div>
                  <div className="flex flex-col justify-center gap-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                        {item.step}
                      </span>
                      <h3 className="font-serif text-sm font-semibold text-foreground">
                        {item.title}
                      </h3>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="flex justify-end border-t border-border px-4 py-2.5">
            <Dialog.Close
              render={
                <Button type="button" size="sm" className="rounded-none">
                  Entendido
                </Button>
              }
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ChangelogDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { playSound } = useSensoryUI();

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        playSound(next ? "overlay.open" : "overlay.close");
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-card text-xs text-foreground shadow-2xl outline-none"
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5">
            <div className="flex items-center gap-2">
              <SparklesIcon className="size-4 text-primary" />
              <div>
                <Dialog.Title className="font-serif text-base font-semibold tracking-tight">
                  Changelog
                </Dialog.Title>
                <Dialog.Description className="text-[11px] text-muted-foreground">
                  Últimos cambios y mejoras incorporadas en la aplicación.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Cerrar changelog"
                  className="rounded-none text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-4" />
                </Button>
              }
            />
          </div>

          <ul className="flex flex-1 flex-col divide-y divide-border overflow-y-auto p-4">
            {CHANGELOG_ENTRIES.map((entry) => (
              <li key={entry.title} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-none border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-primary">
                    {entry.tag}
                  </span>
                  <h3 className="font-serif text-sm font-semibold text-foreground">
                    {entry.title}
                  </h3>
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                  {entry.summary}
                </p>
              </li>
            ))}
          </ul>

          <div className="flex justify-end border-t border-border px-4 py-2.5">
            <Dialog.Close
              render={
                <Button type="button" size="sm" variant="outline" className="rounded-none">
                  Cerrar
                </Button>
              }
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
