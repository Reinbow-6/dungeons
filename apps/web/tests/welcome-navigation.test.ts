import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { GET as campaignsGet } from "@/app/api/game/campaigns/route";
import { AppSidebar } from "@/components/game/app-sidebar";
import { ChatHeader } from "@/components/game/chat-header";
import { WelcomeScreen } from "@/components/game/welcome-screen";
import { NewChatButton } from "@/components/new-chat-button";
import { SensoryUIProvider } from "@/components/ui/sensory-ui/config/provider";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { getDefaultGameStore, type CampaignSummary } from "@/lib/game/store";

const SensoryProviderForTest = SensoryUIProvider as React.ComponentType<{
  config?: { enabled?: boolean };
  children?: React.ReactNode;
}>;

function renderWithSensory(node: React.ReactNode): string {
  return renderToStaticMarkup(
    React.createElement(
      SensoryProviderForTest,
      { config: { enabled: false } },
      node,
    ),
  );
}

describe("UI-01 & UI-02: Welcome-first startup, Cargar partida & Partida nueva", () => {
  const sampleCampaigns: CampaignSummary[] = [
    {
      campaignId: "camp-latest",
      title: "Crónica más reciente",
      adventureId: "aguas-quietas",
      ruleset: "5e-full",
      sceneId: "escena_01_orilla",
      sceneTitleEs: "Orilla del río",
      lastSeq: 4,
      updatedAt: "2026-12-06T12:00:00.000Z",
      role: "owner",
    },
    {
      campaignId: "camp-older",
      title: "Crónica anterior",
      adventureId: "aguas-quietas",
      ruleset: "5e-full",
      sceneId: "escena_01_orilla",
      sceneTitleEs: "Orilla del río",
      lastSeq: 2,
      updatedAt: "2026-12-05T12:00:00.000Z",
      role: "owner",
    },
  ];

  it("renders WelcomeScreen at step 1 for both new and returning users, showing Cargar partida only when campaigns exist", () => {
    const newUserHtml = renderWithSensory(
      React.createElement(WelcomeScreen, {
        campaigns: [],
        onOpenCampaignsDrawer: () => {},
        onLaunchCampaign: async () => {},
      }),
    );
    expect(newUserHtml).toContain('aria-label="Paso 1: Inicio"');
    expect(newUserHtml).toContain('aria-current="step"');
    expect(newUserHtml).toContain("Comenzar campaña");
    expect(newUserHtml).not.toContain("Cargar partida");

    const returningHtml = renderWithSensory(
      React.createElement(WelcomeScreen, {
        campaigns: sampleCampaigns,
        onOpenCampaignsDrawer: () => {},
        onResumeCampaign: async () => {},
        onLaunchCampaign: async () => {},
      }),
    );
    expect(returningHtml).toContain('aria-label="Paso 1: Inicio"');
    expect(returningHtml).toContain('aria-current="step"');
    expect(returningHtml).toContain("Cargar partida");
    expect(returningHtml).toContain("Crónica más reciente");
  });

  it("exposes Partida nueva in NewChatButton, Nueva campaña in ChatHeader, and Cargar partida in AppSidebar", () => {
    const newBtnHtml = renderToStaticMarkup(
      React.createElement(NewChatButton, { onNewGame: () => {} }),
    );
    expect(newBtnHtml).toContain("Partida nueva");

    const welcomeHeaderHtml = renderWithSensory(
      React.createElement(ChatHeader, {
        hasActiveConversation: false,
        sceneOrAdventureTitle: "Aguas Quietas",
        questStageProgress: null,
        campaignId: null,
        roomState: null,
        onlineCount: 1,
        realtimeConnected: false,
        onOpenRoomDialog: () => {},
        hasGameAndActiveChar: false,
        partyChars: [],
        activeCharId: null,
        sidebarOpen: false,
        onToggleSidebar: () => {},
      }),
    );
    expect(welcomeHeaderHtml).toContain("Nueva campaña");

    const sidebarHtml = renderWithSensory(
      React.createElement(AppSidebar, {
        collapsed: false,
        onToggleCollapsed: () => {},
        mobileOpen: false,
        onMobileOpenChange: () => {},
        hasActiveConversation: false,
        activeCampaignId: null,
        campaigns: sampleCampaigns,
        onNewCampaign: () => {},
        panelOpen: false,
        activeSurface: "ficha",
        onSelectSurface: () => {},
      }),
    );
    expect(sidebarHtml).toContain("Cargar partida");
    expect(sidebarHtml).toContain("Crónica más reciente");
  });

  it("returns saved campaigns sorted with the latest campaign first in GET /api/game/campaigns?list=1", async () => {
    const guestId = randomUUID();
    const cookie = `${GUEST_COOKIE_NAME}=${createGuestSessionToken(guestId)}`;
    const store = getDefaultGameStore();

    const first = await store.createCampaign({
      guestId,
      presetId: "pc_kael",
      mode: "digital",
      ruleset: "5e-full",
    });
    await new Promise((r) => setTimeout(r, 15));
    const second = await store.createCampaign({
      guestId,
      presetId: "pc_brenna",
      mode: "digital",
      ruleset: "5e-full",
    });

    const res = await campaignsGet(
      new Request("http://localhost:3000/api/game/campaigns?list=1&limit=20", {
        headers: { cookie },
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      items: Array<{ campaignId: string }>;
    };
    expect(json.items).toHaveLength(2);
    expect(json.items[0]?.campaignId).toBe(second.campaignId);
    expect(json.items[1]?.campaignId).toBe(first.campaignId);
  });
});
