"use client";

import type { useChat } from "@ai-sdk/react";
import {
  AGUAS_QUIETAS_PACK,
  type AdventurePack,
  type Character,
  type CustomCharacterInput,
  type GameEvent,
  type GameState,
  type NpcProfileState,
  type NpcVoiceArchetype,
  type RulesetProfile,
} from "@dungeons/rules";
import * as React from "react";

import type { EconomyActionPayload } from "@/components/game/game-sidebar";
import type { LevelUpConfirmPayload } from "@/components/game/level-up-dialog";
import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { pushToast } from "@/components/ui/toaster";
import type { RoomPeerSignal } from "@/hooks/use-room-sync";
import type { AdventurePackSummary } from "@/lib/game/adventure-packs";
import {
  buildSeqMapFromApiMessages,
  extractMaxSeqFromParts,
  type CampaignApiPayload,
  type PausedQueueDraft,
} from "@/lib/game/chat-helpers";
import {
  buildChronicleFilename,
  buildChronicleMarkdown,
} from "@/lib/game/chronicle";
import type { RoomState } from "@/lib/game/permissions";
import {
  isPresetPartyMember,
  type CharacterPresetId,
  type CharacterPresetInfo,
  type PartyMemberSpec,
} from "@/lib/game/presets";
import type {
  CampaignSummary,
  SessionSummaryItem,
  StoredMemoryFact,
} from "@/lib/game/store";
import type { ReasoningEffort } from "@/lib/models";
import type { ChatUIMessage } from "@/tools";

export interface UseCampaignActionsParams {
  campaignId: string | null;
  campaignIdRef: React.MutableRefObject<string | null>;
  ensuringCampaignRef: React.MutableRefObject<Promise<string | null> | null>;
  selectedAdventureId: string;
  setSelectedAdventureId: React.Dispatch<React.SetStateAction<string>>;
  setCampaignId: React.Dispatch<React.SetStateAction<string | null>>;
  sessionNumber: number;
  setSessionNumber: React.Dispatch<React.SetStateAction<number>>;
  adventurePack: AdventurePack | null;
  setAdventurePack: React.Dispatch<React.SetStateAction<AdventurePack | null>>;
  activePack: AdventurePack;
  activeCampaignTitle: string;
  setRoomState: React.Dispatch<React.SetStateAction<RoomState | null>>;
  setHostOverrideActive: React.Dispatch<React.SetStateAction<boolean>>;
  gameState: GameState | null;
  setGameState: React.Dispatch<React.SetStateAction<GameState | null>>;
  events: GameEvent[];
  setEvents: React.Dispatch<React.SetStateAction<GameEvent[]>>;
  sessionSummaries: SessionSummaryItem[];
  setSessionSummaries: React.Dispatch<
    React.SetStateAction<SessionSummaryItem[]>
  >;
  memoryFacts: StoredMemoryFact[];
  setMemoryFacts: React.Dispatch<React.SetStateAction<StoredMemoryFact[]>>;
  setPresets: React.Dispatch<React.SetStateAction<CharacterPresetInfo[]>>;
  campaignsList: CampaignSummary[];
  setCampaignsList: React.Dispatch<React.SetStateAction<CampaignSummary[]>>;
  selectedActorId: string | null;
  setSelectedActorId: React.Dispatch<React.SetStateAction<string | null>>;
  setPausedMode: React.Dispatch<React.SetStateAction<boolean>>;
  setPausedQueue: React.Dispatch<React.SetStateAction<PausedQueueDraft[]>>;
  setSidebarOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  setCampaignMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  seedingIntro: boolean;
  setSeedingIntro: React.Dispatch<React.SetStateAction<boolean>>;
  setStreamingIntroId: React.Dispatch<React.SetStateAction<string | null>>;
  rollingBackSeq: number | null;
  setRollingBackSeq: React.Dispatch<React.SetStateAction<number | null>>;
  messages: ChatUIMessage[];
  setMessages: ReturnType<typeof useChat<ChatUIMessage>>["setMessages"];
  messageSeqMap: Record<string, number>;
  setMessageSeqMap: React.Dispatch<
    React.SetStateAction<Record<string, number>>
  >;
  regenerate: ReturnType<typeof useChat<ChatUIMessage>>["regenerate"];
  isBusy: boolean;
  effectiveModel: string;
  reasoningEffort: ReasoningEffort;
  activeActorId: string | null;
  updateTransportBody: (next: {
    model: string;
    campaignId: string | null;
    reasoningEffort: ReasoningEffort;
    activeActorId?: string | null;
    clientStateVersion?: number;
    hostOverride?: boolean;
  }) => void;
  fetchCampaignsList: () => Promise<void>;
  fetchAdventurePacks: () => Promise<void>;
  notifyNewEvents: (
    nextEvents: readonly GameEvent[],
    silent?: boolean,
    resetWatermark?: boolean,
  ) => void;
  applyCampaignPayload: (
    data: CampaignApiPayload,
    restoreMessages?: boolean,
    silentEvents?: boolean,
  ) => void;
  resetToEmptyCampaign: () => void;
  notifyPeers: (signal: RoomPeerSignal) => void;
  playSound: ReturnType<typeof useSensoryUI>["playSound"];
}

export function useCampaignActions({
  campaignId,
  campaignIdRef,
  ensuringCampaignRef,
  selectedAdventureId,
  setSelectedAdventureId,
  setCampaignId,
  sessionNumber,
  setSessionNumber,
  adventurePack,
  setAdventurePack,
  activePack,
  activeCampaignTitle,
  setRoomState,
  setHostOverrideActive,
  gameState,
  setGameState,
  events,
  setEvents,
  sessionSummaries,
  setSessionSummaries,
  memoryFacts,
  setMemoryFacts,
  setPresets,
  campaignsList,
  setCampaignsList,
  selectedActorId,
  setSelectedActorId,
  setPausedMode,
  setPausedQueue,
  setSidebarOpen,
  setCampaignMenuOpen,
  seedingIntro,
  setSeedingIntro,
  setStreamingIntroId,
  rollingBackSeq,
  setRollingBackSeq,
  messages,
  setMessages,
  messageSeqMap,
  setMessageSeqMap,
  regenerate,
  isBusy,
  effectiveModel,
  reasoningEffort,
  activeActorId,
  updateTransportBody,
  fetchCampaignsList,
  fetchAdventurePacks,
  notifyNewEvents,
  applyCampaignPayload,
  resetToEmptyCampaign,
  notifyPeers,
  playSound,
}: UseCampaignActionsParams) {
  const handleImportPack = React.useCallback(
    async (
      rawPack: unknown,
    ): Promise<{ ok: boolean; errorEs?: string }> => {
      try {
        const res = await fetch("/api/game/packs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(rawPack),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          pack?: AdventurePackSummary;
          messageEs?: string;
          errors?: string[];
        };
        if (!res.ok || !data.ok) {
          const detail = data.errors?.[0];
          return {
            ok: false,
            errorEs: detail
              ? `${data.messageEs ?? "Pack inválido"} (${detail})`
              : (data.messageEs ?? "No se pudo importar el módulo."),
          };
        }
        await fetchAdventurePacks();
        if (data.pack?.id) {
          setSelectedAdventureId(data.pack.id);
        }
        pushToast({
          title: "Módulo importado",
          description: data.pack
            ? `${data.pack.titleEs} (${data.pack.sceneCount} escenas)`
            : "Listo para crear campaña.",
          tone: "amber",
        });
        return { ok: true };
      } catch {
        return { ok: false, errorEs: "Error de red al importar el JSON." };
      }
    },
    [fetchAdventurePacks, setSelectedAdventureId],
  );

  const handleDeletePack = React.useCallback(
    async (slug: string): Promise<boolean> => {
      try {
        const res = await fetch(
          `/api/game/packs?slug=${encodeURIComponent(slug)}`,
          { method: "DELETE" },
        );
        if (!res.ok) return false;
        await fetchAdventurePacks();
        setSelectedAdventureId((prev) =>
          prev === slug ? "aguas-quietas" : prev,
        );
        pushToast({
          title: "Módulo eliminado",
          tone: "neutral",
        });
        return true;
      } catch {
        return false;
      }
    },
    [fetchAdventurePacks, setSelectedAdventureId],
  );

  const ensureCampaignId = React.useCallback(async (): Promise<string | null> => {
    if (campaignIdRef.current) {
      return campaignIdRef.current;
    }
    if (ensuringCampaignRef.current) {
      return ensuringCampaignRef.current;
    }

    const pending = (async () => {
      try {
        const res = await fetch("/api/game/campaigns", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            adventureId: selectedAdventureId,
            presetId: "pc_kael",
            mode: "digital",
          }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as CampaignApiPayload;
        if (!data.campaignId) return null;
        const defaultActorId = data.state
          ? (Object.keys(data.state.characters)[0] ?? null)
          : null;
        campaignIdRef.current = data.campaignId;
        setCampaignId(data.campaignId);
        setSessionNumber(data.sessionNumber ?? 1);
        if ("adventurePack" in data) {
          setAdventurePack(data.adventurePack ?? null);
        }
        setRoomState(data.room ?? null);
        setHostOverrideActive(false);
        setGameState(data.state);
        setEvents(data.events);
        notifyNewEvents(data.events, true, true);
        setSessionSummaries(data.sessionSummaries ?? []);
        setMemoryFacts(data.memoryFacts ?? []);
        if (Array.isArray(data.presets)) {
          setPresets(data.presets);
        }
        setSelectedActorId(defaultActorId);
        setPausedMode(false);
        setPausedQueue([]);
        updateTransportBody({
          model: effectiveModel,
          campaignId: data.campaignId,
          reasoningEffort,
          activeActorId: defaultActorId,
        });
        void fetchCampaignsList();
        return data.campaignId;
      } catch {
        return null;
      } finally {
        ensuringCampaignRef.current = null;
      }
    })();

    ensuringCampaignRef.current = pending;
    return pending;
  }, [
    campaignIdRef,
    effectiveModel,
    ensuringCampaignRef,
    fetchCampaignsList,
    notifyNewEvents,
    reasoningEffort,
    selectedAdventureId,
    setAdventurePack,
    setCampaignId,
    setEvents,
    setGameState,
    setHostOverrideActive,
    setMemoryFacts,
    setPausedMode,
    setPausedQueue,
    setPresets,
    setRoomState,
    setSelectedActorId,
    setSessionNumber,
    setSessionSummaries,
    updateTransportBody,
  ]);

  async function handleNewCampaign(
    party: PartyMemberSpec[],
    mode: "digital" | "hybrid",
    ruleset: RulesetProfile,
    overrideAdventureId?: string,
  ): Promise<string | null> {
    const targetAdventureId = overrideAdventureId ?? selectedAdventureId;
    const firstMember = party[0];
    const fallbackPresetId: CharacterPresetId =
      firstMember && isPresetPartyMember(firstMember)
        ? firstMember.presetId
        : "pc_kael";
    const res = await fetch("/api/game/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adventureId: targetAdventureId,
        presetId: fallbackPresetId,
        party,
        mode,
        ruleset,
      }),
    });
    if (!res.ok) {
      let errMsg = "No se pudo crear la campaña.";
      try {
        const errData = (await res.json()) as {
          messageEs?: string;
          error?: string;
        };
        errMsg = errData.messageEs ?? errData.error ?? errMsg;
      } catch {
        // Ignore non-JSON error body
      }
      pushToast({
        title: "No se pudo crear la campaña",
        description: errMsg,
        tone: "rose",
      });
      return null;
    }
    const data = (await res.json()) as CampaignApiPayload;
    const firstActorId = data.state
      ? (Object.keys(data.state.characters)[0] ?? null)
      : null;
    campaignIdRef.current = data.campaignId;
    setCampaignId(data.campaignId);
    setSessionNumber(data.sessionNumber ?? 1);
    if ("adventurePack" in data) {
      setAdventurePack(data.adventurePack ?? null);
    }
    setRoomState(data.room ?? null);
    setHostOverrideActive(false);
    if (data.adventurePack?.id) {
      setSelectedAdventureId(data.adventurePack.id);
    }
    setGameState(data.state);
    setEvents(data.events);
    notifyNewEvents(data.events, true, true);
    setSessionSummaries(data.sessionSummaries ?? []);
    setMemoryFacts(data.memoryFacts ?? []);
    if (Array.isArray(data.presets)) {
      setPresets(data.presets);
    }
    setMessages([]);
    setMessageSeqMap({});
    setSelectedActorId(firstActorId);
    setPausedMode(false);
    setPausedQueue([]);
    setSidebarOpen(false);
    updateTransportBody({
      model: effectiveModel,
      campaignId: data.campaignId,
      reasoningEffort,
      activeActorId: firstActorId,
    });
    void fetchCampaignsList();
    pushToast({
      title:
        party.length > 1
          ? `Mesa local lista (${party.length} jugadores)`
          : "Nueva campaña lista",
      description: `${data.title || data.adventurePack?.titleEs || "Aventura"} · ${ruleset}`,
      tone: "amber",
    });
    return data.campaignId;
  }

  async function handleSelectCampaign(targetId: string) {
    if (!targetId || targetId === campaignId || isBusy) return;
    const res = await fetch(
      `/api/game/campaigns?campaignId=${encodeURIComponent(targetId)}`,
    );
    if (!res.ok) return;
    const data = (await res.json()) as CampaignApiPayload;
    applyCampaignPayload(data, true);
    const preferredActorId =
      data.room?.myActorId && data.state?.characters[data.room.myActorId]
        ? data.room.myActorId
        : data.state
          ? (Object.keys(data.state.characters)[0] ?? null)
          : null;
    setSelectedActorId(preferredActorId);
    setPausedMode(false);
    setPausedQueue([]);
    setCampaignMenuOpen(false);
    playSound("navigation.forward");
    void fetchCampaignsList();
    if (data.messages.length === 0) {
      await handleStartCampaignIntro(targetId);
    }
  }

  async function handleDeleteCampaign(targetId: string) {
    if (!targetId || isBusy) return;
    try {
      const res = await fetch(
        `/api/game/campaigns?campaignId=${encodeURIComponent(targetId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        pushToast({
          title: "No se pudo borrar la partida",
          description: "Intentá nuevamente en unos instantes.",
          tone: "rose",
        });
        return;
      }

      const wasActive = targetId === campaignIdRef.current;
      let nextItems: CampaignSummary[] = [];
      const listRes = await fetch("/api/game/campaigns?list=1&limit=20");
      if (listRes.ok) {
        const listData = (await listRes.json()) as { items?: CampaignSummary[] };
        if (Array.isArray(listData.items)) {
          nextItems = listData.items;
          setCampaignsList(nextItems);
        }
      } else {
        nextItems = campaignsList.filter((item) => item.campaignId !== targetId);
        setCampaignsList(nextItems);
      }

      if (wasActive) {
        const nextCampaign = nextItems[0];
        if (nextCampaign) {
          const loadRes = await fetch(
            `/api/game/campaigns?campaignId=${encodeURIComponent(nextCampaign.campaignId)}`,
          );
          if (loadRes.ok) {
            const data = (await loadRes.json()) as CampaignApiPayload;
            applyCampaignPayload(data, true);
            setSelectedActorId(
              data.state
                ? (Object.keys(data.state.characters)[0] ?? null)
                : null,
            );
            setPausedMode(false);
            setPausedQueue([]);
            setRollingBackSeq(null);
            setStreamingIntroId(null);
          } else {
            resetToEmptyCampaign();
          }
        } else {
          resetToEmptyCampaign();
        }
      }

      playSound("interaction.tap");
      pushToast({
        title: "Partida eliminada",
        description: wasActive
          ? nextItems[0]
            ? `Cargada "${nextItems[0].title}".`
            : "No quedan partidas guardadas."
          : undefined,
        tone: "neutral",
      });
    } catch {
      pushToast({
        title: "No se pudo borrar la partida",
        description: "Error de red al conectar con el servidor.",
        tone: "rose",
      });
    }
  }

  async function handleDeleteAllCampaigns() {
    if (isBusy) return;
    try {
      const res = await fetch("/api/game/campaigns?all=1", {
        method: "DELETE",
      });
      if (!res.ok) {
        pushToast({
          title: "No se pudieron borrar las partidas",
          description: "Intentá nuevamente en unos instantes.",
          tone: "rose",
        });
        return;
      }
      const data = (await res.json()) as { ok?: boolean; deletedCount?: number };
      setCampaignsList([]);
      resetToEmptyCampaign();
      playSound("interaction.tap");
      pushToast({
        title: "Partidas eliminadas",
        description:
          typeof data.deletedCount === "number" && data.deletedCount > 0
            ? `Se eliminaron ${data.deletedCount} partida${data.deletedCount === 1 ? "" : "s"}.`
            : "Tu mesa quedó vacía y lista para empezar.",
        tone: "neutral",
      });
    } catch {
      pushToast({
        title: "No se pudieron borrar las partidas",
        description: "Error de red al conectar con el servidor.",
        tone: "rose",
      });
    }
  }

  async function handleStartCampaignIntro(overrideCampaignId?: string | null) {
    if (seedingIntro || isBusy) return;
    setSeedingIntro(true);
    try {
      const targetId = overrideCampaignId ?? (await ensureCampaignId());
      if (!targetId) {
        pushToast({
          title: "No se pudo iniciar la campaña",
          description: "Intentá nuevamente en unos instantes.",
          tone: "rose",
        });
        return;
      }
      const res = await fetch("/api/game/campaigns/intro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId: targetId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok: boolean;
        adventurePack?: AdventurePack | null;
        state?: GameState;
        events?: GameEvent[];
        messages?: CampaignApiPayload["messages"];
      };
      if (data.ok && Array.isArray(data.messages)) {
        if ("adventurePack" in data) {
          setAdventurePack(data.adventurePack ?? null);
        }
        const resolvedPack =
          data.adventurePack ?? adventurePack ?? AGUAS_QUIETAS_PACK;
        if (data.state) setGameState(data.state);
        if (data.events) {
          setEvents(data.events);
          notifyNewEvents(data.events, true);
        }
        setMessages(
          data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            parts: m.parts,
          })),
        );
        setMessageSeqMap(buildSeqMapFromApiMessages(data.messages));
        const introId = data.messages[0]?.id ?? null;
        if (introId) {
          setStreamingIntroId(introId);
          window.setTimeout(() => {
            setStreamingIntroId((prev) => (prev === introId ? null : prev));
          }, 2800);
        }
        void fetchCampaignsList();
        playSound("notification.info");
        pushToast({
          title: "Nuevo objetivo",
          description: `${resolvedPack.quest.titleEs} — ${resolvedPack.quest.objectiveEs}`,
          tone: "amber",
          meta: "Objetivo principal",
          durationMs: 7000,
        });
      }
    } finally {
      setSeedingIntro(false);
    }
  }

  async function handleStartNewSession() {
    if (!campaignId) return;
    const res = await fetch("/api/game/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      ok: boolean;
      sessionNumber?: number;
      sessionSummaries?: SessionSummaryItem[];
      memoryFacts?: StoredMemoryFact[];
      state?: GameState;
      events?: GameEvent[];
    };
    if (data.ok) {
      if (data.sessionNumber) setSessionNumber(data.sessionNumber);
      if (data.sessionSummaries) setSessionSummaries(data.sessionSummaries);
      if (data.memoryFacts) setMemoryFacts(data.memoryFacts);
      if (data.state) setGameState(data.state);
      if (data.events) {
        setEvents(data.events);
        notifyNewEvents(data.events, true);
      }
      pushToast({
        title: `Sesión #${data.sessionNumber ?? sessionNumber + 1} abierta`,
        description: "Resumen guardado en la memoria de campaña.",
        tone: "emerald",
      });
      notifyPeers({ reason: "session_rotated" });
    }
  }

  async function handleToggleMode(mode: "digital" | "hybrid") {
    if (!campaignId) return;
    const res = await fetch("/api/game/mode", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId, mode }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { ok: boolean; state: GameState };
    if (data.ok) {
      setGameState(data.state);
      notifyPeers({ reason: "mode_changed" });
      pushToast({
        title: mode === "hybrid" ? "Modo Híbrido" : "Modo Digital",
        description:
          mode === "hybrid"
            ? "Toda la mesa declara sus dados físicos reales."
            : "El motor resolverá las tiradas automáticamente.",
        tone: "amber",
      });
    }
  }

  const refreshCampaignMemoryFacts = React.useCallback(
    async (targetCampaignId: string) => {
      try {
        const res = await fetch(
          `/api/game/campaigns?campaignId=${encodeURIComponent(targetCampaignId)}`,
        );
        if (!res.ok) return;
        const payload = (await res.json()) as Partial<CampaignApiPayload>;
        if (
          campaignIdRef.current === targetCampaignId &&
          Array.isArray(payload.memoryFacts)
        ) {
          setMemoryFacts(payload.memoryFacts);
        }
      } catch {
        // Non-fatal memory refresh
      }
    },
    [campaignIdRef, setMemoryFacts],
  );

  async function handleAddPartyMember(
    presetId: CharacterPresetId,
    playerName?: string,
  ) {
    if (!campaignId) return;
    const res = await fetch("/api/game/party", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId, presetId, playerName }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      state?: GameState;
      event?: GameEvent;
      memoryFacts?: StoredMemoryFact[];
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.state) {
      pushToast({
        title: "No se pudo sumar personaje",
        description: data.messageEs ?? "Revisá las condiciones de la mesa.",
        tone: "rose",
      });
      return;
    }
    setGameState(data.state);
    if (data.event) {
      setEvents((prev) => [...prev, data.event!]);
      notifyNewEvents([data.event], false);
      setSelectedActorId(data.event.actor);
    }
    if (Array.isArray(data.memoryFacts)) {
      setMemoryFacts(data.memoryFacts);
    } else {
      void refreshCampaignMemoryFacts(campaignId);
    }
    notifyPeers({ reason: "party_changed" });
  }

  async function handleAddCustomPartyMember(
    custom: CustomCharacterInput,
    playerName?: string,
  ) {
    if (!campaignId) return;
    const res = await fetch("/api/game/party", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId,
        custom,
        ...(playerName ? { playerName } : {}),
      }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      state?: GameState;
      event?: GameEvent;
      memoryFacts?: StoredMemoryFact[];
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.state) {
      const msg =
        data.messageEs ?? "Revisá los datos del personaje e intentá nuevamente.";
      pushToast({
        title: "No se pudo sumar personaje propio",
        description: msg,
        tone: "rose",
      });
      throw new Error(msg);
    }
    setGameState(data.state);
    if (data.event) {
      setEvents((prev) => [...prev, data.event!]);
      notifyNewEvents([data.event], false);
      setSelectedActorId(data.event.actor);
    }
    if (Array.isArray(data.memoryFacts)) {
      setMemoryFacts(data.memoryFacts);
    } else {
      void refreshCampaignMemoryFacts(campaignId);
    }
    notifyPeers({ reason: "party_changed" });
  }

  async function handleAddSavedPartyMember(
    payload: { savedCharacterId?: string; character?: Character },
    playerName?: string,
  ) {
    if (!campaignId) return;
    const res = await fetch("/api/game/party", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId,
        ...(payload.savedCharacterId
          ? { savedCharacterId: payload.savedCharacterId }
          : { character: payload.character }),
        ...(playerName ? { playerName } : {}),
      }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      state?: GameState;
      event?: GameEvent;
      memoryFacts?: StoredMemoryFact[];
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.state) {
      const msg =
        data.messageEs ?? "No se pudo incorporar el personaje a la mesa.";
      pushToast({
        title: "No se pudo sumar personaje",
        description: msg,
        tone: "rose",
      });
      throw new Error(msg);
    }
    setGameState(data.state);
    if (data.event) {
      setEvents((prev) => [...prev, data.event!]);
      notifyNewEvents([data.event], false);
      setSelectedActorId(data.event.actor);
    }
    if (Array.isArray(data.memoryFacts)) {
      setMemoryFacts(data.memoryFacts);
    } else {
      void refreshCampaignMemoryFacts(campaignId);
    }
    notifyPeers({ reason: "party_changed" });
  }

  async function handleLevelUp(payload: LevelUpConfirmPayload) {
    if (!campaignId) return;
    const res = await fetch("/api/game/level-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId,
        ...payload,
      }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      state?: GameState;
      event?: GameEvent;
      memoryFacts?: StoredMemoryFact[];
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.state) {
      const msg =
        data.messageEs ?? "No se pudo completar la subida de nivel.";
      pushToast({
        title: "Error al subir de nivel",
        description: msg,
        tone: "rose",
      });
      throw new Error(msg);
    }
    setGameState(data.state);
    if (data.event) {
      setEvents((prev) => [...prev, data.event!]);
      notifyNewEvents([data.event], false);
    }
    if (Array.isArray(data.memoryFacts)) {
      setMemoryFacts(data.memoryFacts);
    } else {
      void refreshCampaignMemoryFacts(campaignId);
    }
    notifyPeers({ reason: "level_up" });
  }

  async function handleEconomyAction(payload: EconomyActionPayload) {
    if (!campaignId) return;
    const res = await fetch("/api/game/economy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId,
        ...payload,
      }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      state?: GameState;
      event?: GameEvent;
      events?: GameEvent[];
      memoryFacts?: StoredMemoryFact[];
      messageEs?: string;
      strRequirementWarningEs?: string;
    };
    if (!res.ok || !data.ok || !data.state) {
      const msg =
        data.messageEs ??
        "No se pudo completar la operación de economía o equipo.";
      pushToast({
        title: "Error de economía",
        description: msg,
        tone: "rose",
      });
      throw new Error(msg);
    }
    setGameState(data.state);
    const addedEvents =
      Array.isArray(data.events) && data.events.length > 0
        ? data.events
        : data.event
          ? [data.event]
          : [];
    if (addedEvents.length > 0) {
      setEvents((prev) => [...prev, ...addedEvents]);
      notifyNewEvents(addedEvents, false);
    }
    if (data.strRequirementWarningEs) {
      pushToast({
        title: "Aviso de armadura",
        description: data.strRequirementWarningEs,
        tone: "amber",
      });
    }
    if (Array.isArray(data.memoryFacts)) {
      setMemoryFacts(data.memoryFacts);
    } else {
      void refreshCampaignMemoryFacts(campaignId);
    }
    notifyPeers({ reason: "economy_changed" });
  }

  async function handleRemovePartyMember(actorId: string) {
    if (!campaignId) return;
    const res = await fetch("/api/game/party", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId, actorId }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      state?: GameState;
      event?: GameEvent;
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.state) {
      pushToast({
        title: "No se pudo retirar personaje",
        description: data.messageEs ?? "Debe quedar al menos 1 personaje.",
        tone: "rose",
      });
      return;
    }
    setGameState(data.state);
    setPausedQueue((prev) => prev.filter((item) => item.actorId !== actorId));
    if (selectedActorId === actorId) {
      setSelectedActorId(Object.keys(data.state.characters)[0] ?? null);
    }
    if (data.event) {
      setEvents((prev) => [...prev, data.event!]);
      notifyNewEvents([data.event], false);
    }
    notifyPeers({ reason: "party_changed" });
  }

  async function handleRollback(targetSeq: number): Promise<boolean> {
    if (!campaignId) return false;
    const res = await fetch("/api/game/rollback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId, targetSeq }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as {
      ok: boolean;
      state: GameState;
      events: GameEvent[];
      messages?: CampaignApiPayload["messages"];
      memoryFacts?: StoredMemoryFact[];
    };
    if (data.ok) {
      setGameState(data.state);
      setEvents(data.events);
      notifyNewEvents(data.events, true, true);
      setPausedQueue([]);
      if (Array.isArray(data.memoryFacts)) {
        setMemoryFacts(data.memoryFacts);
      }
      if (Array.isArray(data.messages)) {
        setMessages(
          data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            parts: m.parts,
          })),
        );
        setMessageSeqMap(buildSeqMapFromApiMessages(data.messages));
      }
      pushToast({
        title: "Línea temporal restaurada",
        description: `Estado devuelto a secuencia #${targetSeq}.`,
        tone: "amber",
        meta: `#${targetSeq}`,
      });
      notifyPeers({ reason: "rollback" });
      return true;
    }
    return false;
  }

  async function handleRetryAssistantMessage(
    message: ChatUIMessage,
    idx: number,
  ) {
    if (isBusy || rollingBackSeq !== null) return;
    const body = {
      model: effectiveModel,
      campaignId,
      reasoningEffort,
      activeActorId,
    };

    const hasPrecedingUser = messages
      .slice(0, idx)
      .some((m) => m.role === "user");
    const msgSeq =
      messageSeqMap[message.id] ?? extractMaxSeqFromParts(message.parts);

    let prevSeq = 0;
    for (let j = idx - 1; j >= 0; j -= 1) {
      const earlier = messages[j];
      if (!earlier || earlier.role !== "assistant") continue;
      const seq =
        messageSeqMap[earlier.id] ?? extractMaxSeqFromParts(earlier.parts);
      if (typeof seq === "number") {
        prevSeq = seq;
        break;
      }
    }

    if (hasPrecedingUser && campaignId && msgSeq !== null && msgSeq > prevSeq) {
      const rolledBack = await handleRollback(prevSeq);
      if (!rolledBack) {
        pushToast({
          title: "No se pudo deshacer el turno antes de rehacer",
          description: "Usá «Volver aquí» desde un punto anterior.",
          tone: "rose",
        });
        return;
      }
      void regenerate({ body });
      return;
    }

    void regenerate({ messageId: message.id, body });
  }

  async function handleEditAssistantMessage(
    message: ChatUIMessage,
    newText: string,
  ) {
    if (!campaignId) {
      throw new Error("No hay una campaña activa.");
    }
    const previousText = message.parts
      .filter(
        (part): part is Extract<typeof part, { type: "text" }> =>
          part.type === "text",
      )
      .map((part) => part.text)
      .join("")
      .trim();

    const res = await fetch("/api/game/messages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaignId,
        messageId: message.id,
        text: newText,
        previousText,
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      messageEs?: string;
      message?: { id: string };
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.messageEs ?? "No se pudo guardar la edición.");
    }

    const canonicalId = data.message?.id ?? message.id;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== message.id) return m;
        const nextParts: ChatUIMessage["parts"] = [];
        let inserted = false;
        for (const p of m.parts) {
          if (p.type === "text") {
            if (!inserted) {
              nextParts.push({ type: "text", text: newText });
              inserted = true;
            }
          } else {
            nextParts.push(p);
          }
        }
        if (!inserted) {
          nextParts.push({ type: "text", text: newText });
        }
        return {
          ...m,
          id: canonicalId,
          parts: nextParts,
        };
      }),
    );

    if (canonicalId !== message.id) {
      setMessageSeqMap((prev) => {
        const existingSeq = prev[message.id];
        if (existingSeq === undefined) return prev;
        const next = { ...prev };
        delete next[message.id];
        next[canonicalId] = existingSeq;
        return next;
      });
    }
    playSound("notification.success");
    notifyPeers({ reason: "message_edited" });
  }

  const buildCurrentChronicleMarkdown = React.useCallback(() => {
    if (!gameState) return null;
    return buildChronicleMarkdown({
      title: activeCampaignTitle,
      state: gameState,
      adventurePack: activePack,
      events,
      messages,
      sessionSummaries,
      memoryFacts,
      sessionNumber,
    });
  }, [
    activeCampaignTitle,
    activePack,
    events,
    gameState,
    memoryFacts,
    messages,
    sessionNumber,
    sessionSummaries,
  ]);

  const handleAddMemoryFact = React.useCallback(
    async (input: {
      category: "npc" | "promise" | "milestone" | "scene" | "item";
      content: string;
    }) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          category: input.category,
          content: input.content,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageEs?: string;
        memoryFacts?: StoredMemoryFact[];
      };
      if (!res.ok || !data.ok) {
        pushToast({
          title: "No se pudo guardar el recuerdo",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      if (Array.isArray(data.memoryFacts)) {
        setMemoryFacts(data.memoryFacts);
      }
    },
    [campaignId, setMemoryFacts],
  );

  const handleUpdateMemoryFact = React.useCallback(
    async (
      factId: string,
      updates: {
        category?: "npc" | "promise" | "milestone" | "scene" | "item";
        content?: string;
      },
    ) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/memory", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          factId,
          ...updates,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageEs?: string;
        memoryFacts?: StoredMemoryFact[];
      };
      if (!res.ok || !data.ok) {
        pushToast({
          title: "No se pudo actualizar el recuerdo",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      if (Array.isArray(data.memoryFacts)) {
        setMemoryFacts(data.memoryFacts);
      }
    },
    [campaignId, setMemoryFacts],
  );

  const handleDeleteMemoryFact = React.useCallback(
    async (factId: string) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/memory", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, factId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageEs?: string;
        memoryFacts?: StoredMemoryFact[];
      };
      if (!res.ok || !data.ok) {
        pushToast({
          title: "No se pudo borrar el recuerdo",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      if (Array.isArray(data.memoryFacts)) {
        setMemoryFacts(data.memoryFacts);
      }
    },
    [campaignId, setMemoryFacts],
  );

  const handleUpdateNpc = React.useCallback(
    async (input: {
      npcId?: string;
      name?: string;
      roleEs?: string;
      affinity?: number;
      affinityDelta?: number;
      voiceArchetype?: NpcVoiceArchetype;
      voiceId?: string;
      addSceneId?: string;
      addMemory?: string;
      removeMemory?: string;
    }) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/npcs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          ...input,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageEs?: string;
        npc?: NpcProfileState;
        state?: GameState;
        event?: GameEvent;
        memoryFacts?: StoredMemoryFact[];
      };
      if (!res.ok || !data.ok || !data.state) {
        pushToast({
          title: "No se pudo actualizar el NPC",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      setGameState(data.state);
      if (data.event) {
        setEvents((prev) => [...prev, data.event!]);
        notifyNewEvents([data.event], true);
      }
      if (Array.isArray(data.memoryFacts)) {
        setMemoryFacts(data.memoryFacts);
      }
    },
    [campaignId, notifyNewEvents, setEvents, setGameState, setMemoryFacts],
  );

  const handleExportChronicle = React.useCallback(() => {
    const markdown = buildCurrentChronicleMarkdown();
    if (!markdown || typeof window === "undefined") return;
    const filename = buildChronicleFilename(activeCampaignTitle);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    playSound("notification.success");
    pushToast({
      title: "Crónica exportada",
      description: filename,
      tone: "emerald",
    });
  }, [activeCampaignTitle, buildCurrentChronicleMarkdown, playSound]);

  const handleCopyChronicle = React.useCallback(async (): Promise<boolean> => {
    const markdown = buildCurrentChronicleMarkdown();
    if (!markdown || typeof navigator === "undefined" || !navigator.clipboard) {
      return false;
    }
    try {
      await navigator.clipboard.writeText(markdown);
      playSound("notification.success");
      pushToast({
        title: "Crónica copiada",
        description: "Texto en Markdown listo en el portapapeles.",
        tone: "emerald",
      });
      return true;
    } catch {
      pushToast({
        title: "No se pudo copiar la crónica",
        description: "Probá descargar el archivo .md.",
        tone: "rose",
      });
      return false;
    }
  }, [buildCurrentChronicleMarkdown, playSound]);

  return {
    handleImportPack,
    handleDeletePack,
    ensureCampaignId,
    handleNewCampaign,
    handleSelectCampaign,
    handleDeleteCampaign,
    handleDeleteAllCampaigns,
    handleStartCampaignIntro,
    handleStartNewSession,
    handleToggleMode,
    handleAddPartyMember,
    handleAddCustomPartyMember,
    handleAddSavedPartyMember,
    handleLevelUp,
    handleEconomyAction,
    handleRemovePartyMember,
    handleRollback,
    handleRetryAssistantMessage,
    handleEditAssistantMessage,
    handleAddMemoryFact,
    handleUpdateMemoryFact,
    handleDeleteMemoryFact,
    handleUpdateNpc,
    handleExportChronicle,
    handleCopyChronicle,
  };
}
