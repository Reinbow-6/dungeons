import { createAguasQuietasInitialState } from "@dungeons/rules";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { GameSidebar } from "@/components/game/game-sidebar";
import { PromptForm } from "@/components/prompt-form";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  clampRightSidebarWidth,
  getSidebarSnapshot,
  RIGHT_SIDEBAR_MAX_WIDTH,
  RIGHT_SIDEBAR_MIN_WIDTH,
  writeSidebarPrefs,
} from "@/lib/game/chat-helpers";
import { resolveCanonicalConversationMessages } from "@/lib/game/conversation";
import type { GatewayModel } from "@/lib/models";

const SensoryProviderForTest = SensoryUIProvider as React.ComponentType<{
  config?: { enabled?: boolean };
  children?: React.ReactNode;
}>;

function renderWithProviders(node: React.ReactNode): string {
  return renderToStaticMarkup(
    React.createElement(
      SensoryProviderForTest,
      { config: { enabled: false } },
      React.createElement(TooltipProvider, null, node),
    ),
  );
}

const TEST_MODELS: GatewayModel[] = [
  {
    id: "openrouter:deepseek/deepseek-v3.2",
    name: "DeepSeek V3.2",
    provider: "openrouter",
    modelId: "deepseek/deepseek-v3.2",
    accessTier: "whitelisted",
  },
];

describe("HUD-05: panel lateral redimensionable", () => {
  it("clampRightSidebarWidth acota al rango válido y deja espacio mínimo para el chat", () => {
    expect(clampRightSidebarWidth(120)).toBe(RIGHT_SIDEBAR_MIN_WIDTH);
    expect(clampRightSidebarWidth(980)).toBe(RIGHT_SIDEBAR_MAX_WIDTH);
    expect(clampRightSidebarWidth(480, 1440)).toBe(480);
    // Viewport de 900px: máximo dinámico = 900 - 360 = 540px
    expect(clampRightSidebarWidth(700, 900)).toBe(540);
    // Viewport muy angosto nunca cae por debajo de RIGHT_SIDEBAR_MIN_WIDTH
    expect(clampRightSidebarWidth(500, 500)).toBe(RIGHT_SIDEBAR_MIN_WIDTH);
  });

  it("writeSidebarPrefs guarda, normaliza y restablece rightWidth en SidebarPrefs", () => {
    const storageMap = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevEvent = (globalThis as { Event?: unknown }).Event;
    const fakeWindow = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, v);
        },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    };
    (globalThis as { window?: unknown }).window = fakeWindow;
    if (!prevEvent) {
      (globalThis as { Event?: unknown }).Event = class {
        type: string;
        constructor(type: string) {
          this.type = type;
        }
      };
    }

    try {
      writeSidebarPrefs((prev) => ({
        ...prev,
        hudOpen: true,
        rightWidth: 850,
      }));
      expect(getSidebarSnapshot().rightWidth).toBe(RIGHT_SIDEBAR_MAX_WIDTH);

      writeSidebarPrefs((prev) => ({
        ...prev,
        rightWidth: 460,
      }));
      expect(getSidebarSnapshot().rightWidth).toBe(460);

      writeSidebarPrefs((prev) => ({
        ...prev,
        rightWidth: null,
      }));
      expect(getSidebarSnapshot().rightWidth).toBeNull();
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
      if (!prevEvent) {
        delete (globalThis as { Event?: unknown }).Event;
      }
    }
  });

  it("GameSidebar renderiza la manija de redimensionado y aplica --right-sidebar-w cuando tiene ancho", () => {
    const state = createAguasQuietasInitialState({
      campaignId: "camp-hud-05",
      sessionId: "sess-hud-05",
      ruleset: "5e-full",
    });

    const html = renderWithProviders(
      React.createElement(GameSidebar, {
        open: true,
        onClose: () => {},
        width: 510,
        onWidthChange: () => {},
        campaignId: "camp-hud-05",
        state,
        events: [],
        presets: [],
        activeActorId: "pc_kael",
        onStartNewSession: async () => {},
        onToggleMode: async () => {},
        onRollback: async () => {},
      }),
    );

    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-label="Redimensionar panel lateral"');
    expect(html).toContain("--right-sidebar-w:510px");

    const expandedHtml = renderWithProviders(
      React.createElement(GameSidebar, {
        open: true,
        expanded: true,
        onClose: () => {},
        width: 510,
        onWidthChange: () => {},
        campaignId: "camp-hud-05",
        state,
        events: [],
        presets: [],
        activeActorId: "pc_kael",
        onStartNewSession: async () => {},
        onToggleMode: async () => {},
        onRollback: async () => {},
      }),
    );
    expect(expandedHtml).not.toContain('role="separator"');
  });
});

describe("UX-01: continuar narración estilo AI Dungeon", () => {
  it("resolveCanonicalConversationMessages permite continuar turnos de asistente con texto, solo tools o último mensaje user", () => {
    const withText = resolveCanonicalConversationMessages({
      storedMessages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Abro la puerta del molino." }],
          createdAt: "2026-12-10T00:00:00.000Z",
        },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "text", text: "Las bisagras ceden con un chirrido…" }],
          createdAt: "2026-12-10T00:01:00.000Z",
        },
      ],
      incomingMessages: [],
      flushRoomQueue: false,
      continueNarration: true,
    });
    expect(withText.ok).toBe(true);
    if (withText.ok) {
      expect(withText.shouldPersistLastUser).toBe(false);
      expect(withText.messages.map((m) => m.id)).toEqual(["u1", "a1"]);
    }

    const withToolOnly = resolveCanonicalConversationMessages({
      storedMessages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Busco huellas en el barro." }],
          createdAt: "2026-12-10T00:00:00.000Z",
        },
        {
          id: "a2",
          role: "assistant",
          parts: [
            {
              type: "tool-resolve_check",
              toolCallId: "tc-1",
              state: "output-available",
              input: { actorId: "pc_kael", skill: "perception", dc: 12 },
              output: { ok: true, seq: 1 },
            },
          ],
          createdAt: "2026-12-10T00:01:00.000Z",
        },
      ],
      incomingMessages: [],
      flushRoomQueue: false,
      continueNarration: true,
    });
    expect(withToolOnly.ok).toBe(true);

    const trailingUser = resolveCanonicalConversationMessages({
      storedMessages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Avanzo por el puente." }],
          createdAt: "2026-12-10T00:00:00.000Z",
        },
      ],
      incomingMessages: [],
      flushRoomQueue: false,
      continueNarration: true,
    });
    expect(trailingUser.ok).toBe(true);
    if (trailingUser.ok) {
      expect(trailingUser.shouldPersistLastUser).toBe(false);
      expect(trailingUser.messages).toHaveLength(1);
    }
  });

  it("resolveCanonicalConversationMessages rechaza continuar si no hay historial o hay una tirada/pregunta pendiente", () => {
    const emptyRes = resolveCanonicalConversationMessages({
      storedMessages: [],
      incomingMessages: [],
      flushRoomQueue: false,
      continueNarration: true,
    });
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.status).toBe(400);
    }

    const pendingRollRes = resolveCanonicalConversationMessages({
      storedMessages: [
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-declare_check",
              toolCallId: "tc-pending",
              state: "input-available",
              input: { actorId: "pc_kael", skill: "stealth", dc: 13 },
            },
          ],
          createdAt: "2026-12-10T00:01:00.000Z",
        },
      ],
      incomingMessages: [],
      flushRoomQueue: false,
      continueNarration: true,
    });
    expect(pendingRollRes.ok).toBe(false);
    if (!pendingRollRes.ok) {
      expect(pendingRollRes.status).toBe(400);
    }
  });

  it("PromptForm renderiza el botón Continuar entre ModelSelect y Pausar DM y respeta estado deshabilitado/pausa", () => {
    const baseState = createAguasQuietasInitialState({
      campaignId: "camp-ux-01",
      sessionId: "sess-ux-01",
      ruleset: "5e-full",
    });
    const kael = baseState.characters.pc_kael!;
    const state = {
      ...baseState,
      characters: {
        ...baseState.characters,
        pc_brenna: { ...kael, id: "pc_brenna", name: "Brenna" },
      },
    };

    const activeHtml = renderWithProviders(
      React.createElement(PromptForm, {
        models: TEST_MODELS,
        model: TEST_MODELS[0]!.id,
        onModelChange: () => {},
        isBusy: false,
        gameState: state,
        activeActorId: "pc_kael",
        pausedMode: false,
        onTogglePausedMode: () => {},
        canTogglePause: true,
        canContinueNarration: true,
        onContinueNarration: () => {},
        onSubmit: () => {},
        onStop: () => {},
      }),
    );

    const modelIdx = activeHtml.indexOf("DeepSeek V3.2");
    const continueIdx = activeHtml.indexOf('aria-label="Continuar narración"');
    const pauseIdx = activeHtml.indexOf("Pausar DM");
    expect(modelIdx).toBeGreaterThan(-1);
    expect(continueIdx).toBeGreaterThan(modelIdx);
    expect(pauseIdx).toBeGreaterThan(continueIdx);

    const pausedHtml = renderWithProviders(
      React.createElement(PromptForm, {
        models: TEST_MODELS,
        model: TEST_MODELS[0]!.id,
        onModelChange: () => {},
        isBusy: false,
        gameState: state,
        activeActorId: "pc_kael",
        pausedMode: true,
        onTogglePausedMode: () => {},
        canTogglePause: true,
        canContinueNarration: true,
        onContinueNarration: () => {},
        onSubmit: () => {},
        onStop: () => {},
      }),
    );
    expect(pausedHtml).toContain("DM en pausa");
    expect(pausedHtml).toMatch(
      /<button[^>]*disabled=""[^>]*aria-label="Continuar narración"/,
    );
  });
});
