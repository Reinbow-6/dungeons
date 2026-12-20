"use client";

import type { WorkspaceSurface } from "@/lib/game/chat-helpers";
import { cn } from "@/lib/utils";

export function ChatMobileNav({
  sidebarOpen,
  activeSurface,
  onSelectCronica,
  onSelectSurface,
}: {
  sidebarOpen: boolean;
  activeSurface: WorkspaceSurface;
  onSelectCronica: () => void;
  onSelectSurface: (surface: "ficha" | "diario" | "tablero") => void;
}) {
  return (
    <nav
      aria-label="Navegación rápida de mesa"
      className="relative z-50 grid shrink-0 grid-cols-4 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {(
        [
          { id: "cronica" as const, label: "Crónica" },
          { id: "ficha" as const, label: "Ficha" },
          { id: "diario" as const, label: "Diario" },
          { id: "tablero" as const, label: "Tablero" },
        ] as const
      ).map((tab) => {
        const isActive =
          tab.id === "cronica"
            ? !sidebarOpen
            : sidebarOpen && activeSurface === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={isActive ? "page" : undefined}
            onClick={() => {
              if (tab.id === "cronica") {
                onSelectCronica();
              } else {
                onSelectSurface(tab.id);
              }
            }}
            className={cn(
              "flex min-h-11 items-center justify-center rounded-none border-t-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              isActive
                ? "border-t-primary bg-primary/[0.08] text-foreground dark:bg-primary/[0.14]"
                : "border-t-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}
