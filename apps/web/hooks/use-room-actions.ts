"use client";

import type { GameState } from "@dungeons/rules";
import * as React from "react";

import { useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { pushToast } from "@/components/ui/toaster";
import type { RoomPeerSignal } from "@/hooks/use-room-sync";
import type {
  CampaignApiPayload,
  PausedQueueDraft,
} from "@/lib/game/chat-helpers";
import type { RoomState } from "@/lib/game/permissions";

export interface UseRoomActionsParams {
  campaignId: string | null;
  gameState: GameState | null;
  roomState: RoomState | null;
  setRoomState: React.Dispatch<React.SetStateAction<RoomState | null>>;
  setSelectedActorId: React.Dispatch<React.SetStateAction<string | null>>;
  setRoomDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setPausedMode: React.Dispatch<React.SetStateAction<boolean>>;
  setPausedQueue: React.Dispatch<React.SetStateAction<PausedQueueDraft[]>>;
  setHostOverrideActive: React.Dispatch<React.SetStateAction<boolean>>;
  isHost: boolean;
  isRemote: boolean;
  fetchCampaignsList: () => Promise<void>;
  applyCampaignPayload: (
    data: CampaignApiPayload,
    restoreMessages?: boolean,
    silentEvents?: boolean,
  ) => void;
  resetToEmptyCampaign: () => void;
  notifyPeers: (signal: RoomPeerSignal) => void;
  playSound: ReturnType<typeof useSensoryUI>["playSound"];
}

export function useRoomActions({
  campaignId,
  gameState,
  roomState,
  setRoomState,
  setSelectedActorId,
  setRoomDialogOpen,
  setPausedMode,
  setPausedQueue,
  setHostOverrideActive,
  isHost,
  isRemote,
  fetchCampaignsList,
  applyCampaignPayload,
  resetToEmptyCampaign,
  notifyPeers,
  playSound,
}: UseRoomActionsParams) {
  const handleOpenRoom = React.useCallback(async () => {
    if (!campaignId) return;
    const res = await fetch("/api/game/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "open", campaignId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      room?: RoomState;
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.room) {
      pushToast({
        title: "No se pudo abrir la sala",
        description: data.messageEs,
        tone: "rose",
      });
      return;
    }
    setRoomState(data.room);
    void fetchCampaignsList();
    playSound("notification.success");
    pushToast({
      title: "Sala remota abierta",
      description: `Código: ${data.room.roomCode}`,
      tone: "emerald",
    });
  }, [campaignId, fetchCampaignsList, playSound, setRoomState]);

  const handleRegenerateRoomCode = React.useCallback(async () => {
    if (!campaignId) return;
    const res = await fetch("/api/game/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "regenerate", campaignId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      room?: RoomState;
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.room) {
      pushToast({
        title: "No se pudo regenerar el código",
        description: data.messageEs,
        tone: "rose",
      });
      return;
    }
    setRoomState(data.room);
    void fetchCampaignsList();
    playSound("notification.info");
    pushToast({
      title: "Nuevo código generado",
      description: data.room.roomCode ?? undefined,
      tone: "amber",
    });
  }, [campaignId, fetchCampaignsList, playSound, setRoomState]);

  const handleCloseRoom = React.useCallback(async () => {
    if (!campaignId) return;
    const res = await fetch("/api/game/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", campaignId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      room?: RoomState;
      messageEs?: string;
    };
    if (!res.ok || !data.ok || !data.room) {
      pushToast({
        title: "No se pudo cerrar la sala",
        description: data.messageEs,
        tone: "rose",
      });
      return;
    }
    notifyPeers({ reason: "room_closed", version: data.room.stateVersion });
    setRoomState(data.room);
    void fetchCampaignsList();
    playSound("interaction.tap");
    pushToast({
      title: "Código de sala cerrado",
      description:
        "Ya no pueden sumarse nuevos invitados con el código anterior.",
      tone: "neutral",
    });
  }, [campaignId, fetchCampaignsList, notifyPeers, playSound, setRoomState]);

  const handleClaimActor = React.useCallback(
    async (
      actorId: string | null,
      options?: { memberId?: string; displayName?: string; reclaim?: boolean },
    ) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/rooms/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          actorId,
          memberId: options?.memberId,
          displayName: options?.displayName,
          ...(options?.reclaim ? { reclaim: true } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        room?: RoomState;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.room) {
        pushToast({
          title: "No se pudo actualizar el personaje",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      setRoomState(data.room);
      if (data.room.myActorId && gameState?.characters[data.room.myActorId]) {
        setSelectedActorId(data.room.myActorId);
      }
      notifyPeers({ reason: "claim_changed", version: data.room.stateVersion });
      playSound("interaction.tap");
    },
    [
      campaignId,
      gameState?.characters,
      notifyPeers,
      playSound,
      setRoomState,
      setSelectedActorId,
    ],
  );

  const handleKickMember = React.useCallback(
    async (memberId: string) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "kick", campaignId, memberId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        room?: RoomState;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.room) {
        pushToast({
          title: "No se pudo expulsar al integrante",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      setRoomState(data.room);
      notifyPeers({ reason: "member_kicked", version: data.room.stateVersion });
      playSound("interaction.tap");
    },
    [campaignId, notifyPeers, playSound, setRoomState],
  );

  const handleLeaveRoom = React.useCallback(async () => {
    if (!campaignId) return;
    const res = await fetch("/api/game/rooms/join", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId }),
    });
    if (!res.ok) {
      pushToast({
        title: "No se pudo salir de la sala",
        tone: "rose",
      });
      return;
    }
    notifyPeers({ reason: "member_left" });
    setRoomDialogOpen(false);
    resetToEmptyCampaign();
    void fetchCampaignsList();
    playSound("navigation.backward");
    pushToast({
      title: "Saliste de la sala remota",
      tone: "neutral",
    });
  }, [
    campaignId,
    fetchCampaignsList,
    notifyPeers,
    playSound,
    resetToEmptyCampaign,
    setRoomDialogOpen,
  ]);

  const handleJoinRoom = React.useCallback(
    async (
      roomCode: string,
      displayName?: string,
      characterAttach?: { savedCharacterId?: string; character?: unknown },
    ): Promise<{ ok: boolean; errorEs?: string }> => {
      try {
        const res = await fetch("/api/game/rooms/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode,
            displayName,
            ...(characterAttach?.savedCharacterId
              ? { savedCharacterId: characterAttach.savedCharacterId }
              : {}),
            ...(characterAttach?.character !== undefined
              ? { character: characterAttach.character }
              : {}),
          }),
        });
        const data = (await res.json()) as CampaignApiPayload & {
          ok?: boolean;
          messageEs?: string;
        };
        if (!res.ok || !data.ok || !data.campaignId) {
          return {
            ok: false,
            errorEs:
              data.messageEs ?? "No se encontró ninguna sala con ese código.",
          };
        }
        applyCampaignPayload(data, true, true);
        setPausedMode(false);
        setPausedQueue([]);
        setHostOverrideActive(false);
        void fetchCampaignsList();
        const hasPendingReq = Boolean(
          data.room?.joinRequests?.some(
            (r) => r.isMine && r.status === "pending",
          ),
        );
        if (hasPendingReq) {
          notifyPeers({
            reason: "join_request_created",
            version: data.room?.stateVersion,
          });
        }
        pushToast({
          title: "Conectado a la sala remota",
          description: hasPendingReq
            ? "Tu solicitud con personaje propio quedó pendiente de aprobación."
            : (data.title ?? "Elegí tu personaje para empezar."),
          tone: "emerald",
        });
        if (data.room && !data.room.myActorId && data.room.myRole !== "owner") {
          setRoomDialogOpen(true);
        }
        return { ok: true };
      } catch {
        return { ok: false, errorEs: "Error de red al ingresar a la sala." };
      }
    },
    [
      applyCampaignPayload,
      fetchCampaignsList,
      notifyPeers,
      setHostOverrideActive,
      setPausedMode,
      setPausedQueue,
      setRoomDialogOpen,
    ],
  );

  const handleCreateJoinRequest = React.useCallback(
    async (payload: {
      savedCharacterId?: string;
      character?: unknown;
      displayName?: string;
    }): Promise<{ ok: boolean; errorEs?: string }> => {
      if (!campaignId) return { ok: false, errorEs: "Sin campaña activa." };
      const res = await fetch("/api/game/rooms/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          campaignId,
          ...payload,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        room?: RoomState;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.room) {
        pushToast({
          title: "No se pudo enviar la solicitud",
          description: data.messageEs,
          tone: "rose",
        });
        return { ok: false, errorEs: data.messageEs };
      }
      setRoomState(data.room);
      notifyPeers({
        reason: "join_request_created",
        version: data.room.stateVersion,
      });
      playSound("notification.success");
      pushToast({
        title: "Solicitud enviada al anfitrión",
        tone: "emerald",
      });
      return { ok: true };
    },
    [campaignId, notifyPeers, playSound, setRoomState],
  );

  const handleCancelJoinRequest = React.useCallback(
    async (requestId: string) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/rooms/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          campaignId,
          requestId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        room?: RoomState;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.room) {
        pushToast({
          title: "No se pudo cancelar la solicitud",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      setRoomState(data.room);
      notifyPeers({
        reason: "join_request_cancelled",
        version: data.room.stateVersion,
      });
      playSound("interaction.tap");
    },
    [campaignId, notifyPeers, playSound, setRoomState],
  );

  const handleApproveJoinRequest = React.useCallback(
    async (requestId: string) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/rooms/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          campaignId,
          requestId,
        }),
      });
      const data = (await res.json()) as CampaignApiPayload & {
        ok?: boolean;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.campaignId) {
        pushToast({
          title: "No se pudo aprobar la solicitud",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      applyCampaignPayload(data, false, false);
      notifyPeers({
        reason: "join_request_approved",
        version: data.room?.stateVersion,
      });
      playSound("notification.success");
      pushToast({
        title: "Personaje incorporado a la mesa",
        tone: "emerald",
      });
    },
    [applyCampaignPayload, campaignId, notifyPeers, playSound],
  );

  const handleRejectJoinRequest = React.useCallback(
    async (requestId: string, note?: string) => {
      if (!campaignId) return;
      const res = await fetch("/api/game/rooms/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reject",
          campaignId,
          requestId,
          ...(note?.trim() ? { note: note.trim() } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        room?: RoomState;
        messageEs?: string;
      };
      if (!res.ok || !data.ok || !data.room) {
        pushToast({
          title: "No se pudo rechazar la solicitud",
          description: data.messageEs,
          tone: "rose",
        });
        return;
      }
      setRoomState(data.room);
      notifyPeers({
        reason: "join_request_rejected",
        version: data.room.stateVersion,
      });
      playSound("interaction.tap");
    },
    [campaignId, notifyPeers, playSound, setRoomState],
  );

  const handleTogglePausedMode = React.useCallback(async () => {
    if (!isRemote) {
      setPausedMode((prev) => !prev);
      return;
    }
    if (!campaignId || !isHost) return;
    const nextPaused = !roomState?.paused;
    const res = await fetch("/api/game/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_paused",
        campaignId,
        paused: nextPaused,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; room?: RoomState };
    if (res.ok && data.ok && data.room) {
      setRoomState(data.room);
      notifyPeers({ reason: "pause_toggled", version: data.room.stateVersion });
    }
  }, [
    campaignId,
    isHost,
    isRemote,
    notifyPeers,
    roomState?.paused,
    setPausedMode,
    setRoomState,
  ]);

  const handleRemovePausedEntry = React.useCallback(
    async (entryId: string) => {
      if (!isRemote) {
        setPausedQueue((prev) => prev.filter((item) => item.id !== entryId));
        return;
      }
      if (!campaignId) return;
      const res = await fetch("/api/game/rooms/queue", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, entryId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        queue?: RoomState["queue"];
        stateVersion?: number;
      };
      if (res.ok && data.ok && Array.isArray(data.queue)) {
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                queue: data.queue!,
                stateVersion: data.stateVersion ?? prev.stateVersion + 1,
              }
            : prev,
        );
        notifyPeers({ reason: "queue_removed", version: data.stateVersion });
      }
    },
    [campaignId, isRemote, notifyPeers, setPausedQueue, setRoomState],
  );

  const handleClearPaused = React.useCallback(async () => {
    if (!isRemote) {
      setPausedQueue([]);
      return;
    }
    if (!campaignId || !isHost) return;
    const res = await fetch("/api/game/rooms/queue", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      queue?: RoomState["queue"];
      stateVersion?: number;
    };
    if (res.ok && data.ok) {
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              queue: data.queue ?? [],
              stateVersion: data.stateVersion ?? prev.stateVersion + 1,
            }
          : prev,
      );
      notifyPeers({ reason: "queue_cleared", version: data.stateVersion });
    }
  }, [campaignId, isHost, isRemote, notifyPeers, setPausedQueue, setRoomState]);

  return {
    handleOpenRoom,
    handleRegenerateRoomCode,
    handleCloseRoom,
    handleClaimActor,
    handleKickMember,
    handleLeaveRoom,
    handleJoinRoom,
    handleCreateJoinRequest,
    handleCancelJoinRequest,
    handleApproveJoinRequest,
    handleRejectJoinRequest,
    handleTogglePausedMode,
    handleRemovePausedEntry,
    handleClearPaused,
  };
}
