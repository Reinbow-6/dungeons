"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import * as React from "react";

import {
  isRemoteRoomActive,
  type RoomState,
} from "@/lib/game/permissions";
import {
  pruneTypingPeers,
  removeTypingPeer,
  shouldEmitTyping,
  TYPING_THROTTLE_MS,
  TYPING_TTL_MS,
  upsertTypingPeer,
  type TypingBroadcastPayload,
  type TypingPeerEntry,
} from "@/lib/game/typing-presence";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface RoomPeerSignal {
  reason: string;
  version?: number;
  dmBusy?: boolean;
  actorId?: string | null;
}

interface RoomSyncResponse<TCampaign> {
  ok?: boolean;
  changed?: boolean;
  incremental?: boolean;
  stateVersion?: number;
  logHeadSeq?: number;
  dmBusy?: boolean;
  dmBusyActorId?: string | null;
  campaign?: TCampaign;
}

export interface RoomSyncMeta {
  incremental: boolean;
}

export interface UseRoomSyncResult {
  onlineMemberIds: ReadonlySet<string>;
  realtimeConnected: boolean;
  remoteDmBusy: boolean;
  remoteDmBusyActorId: string | null;
  typingPeers: readonly TypingPeerEntry[];
  syncNow: (force?: boolean) => Promise<void>;
  notifyPeers: (signal: RoomPeerSignal) => void;
  notifyTyping: (isTyping: boolean) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_TYPING: readonly TypingPeerEntry[] = [];

export function useRoomSync<TCampaign>(params: {
  campaignId: string | null;
  room: RoomState | null;
  isLocalBusy: boolean;
  logHeadSeq?: number;
  hasAdventurePack?: boolean;
  onSyncedCampaign: (campaign: TCampaign, meta?: RoomSyncMeta) => void;
  onRoomRemoved: () => void;
}): UseRoomSyncResult {
  const {
    campaignId,
    room,
    isLocalBusy,
    logHeadSeq = 0,
    hasAdventurePack = false,
    onSyncedCampaign,
    onRoomRemoved,
  } = params;

  const active = Boolean(campaignId && room && isRemoteRoomActive(room));
  const hasMultipleHumans = Boolean(active && (room?.members.length ?? 0) >= 2);
  const channelSecret = active ? (room?.roomChannelSecret ?? null) : null;
  const myMemberId = room?.myMemberId ?? "";
  const myActorId = room?.myActorId ?? null;
  const myDisplayName =
    room?.members.find((m) => m.isSelf || m.memberId === myMemberId)
      ?.displayName ?? null;
  const currentVersion = room?.stateVersion ?? 0;

  const [presenceState, setPresenceState] = React.useState<{
    topic: string | null;
    online: ReadonlySet<string>;
    connected: boolean;
  }>({
    topic: null,
    online: EMPTY_SET,
    connected: false,
  });

  const [typingState, setTypingState] = React.useState<{
    topic: string | null;
    peers: Record<string, TypingPeerEntry>;
  }>({
    topic: null,
    peers: {},
  });

  const [busyOverride, setBusyOverride] = React.useState<{
    campaignId: string | null;
    busy: boolean;
    actorId: string | null;
  } | null>(null);

  const channelRef = React.useRef<RealtimeChannel | null>(null);
  const lastTypingSentAtRef = React.useRef(0);
  const sentTypingActiveRef = React.useRef(false);
  const myTypingMetaRef = React.useRef({
    enabled: hasMultipleHumans,
    memberId: myMemberId,
    actorId: myActorId,
    displayName: myDisplayName,
  });
  const syncingRef = React.useRef(false);
  const pendingSyncRef = React.useRef(false);
  const isLocalBusyRef = React.useRef(isLocalBusy);
  const versionRef = React.useRef(currentVersion);
  const logHeadSeqRef = React.useRef(logHeadSeq);
  const hasPackRef = React.useRef(hasAdventurePack);
  const campaignIdRef = React.useRef(campaignId);
  const onSyncedRef = React.useRef(onSyncedCampaign);
  const onRemovedRef = React.useRef(onRoomRemoved);

  React.useEffect(() => {
    isLocalBusyRef.current = isLocalBusy;
    versionRef.current = currentVersion;
    logHeadSeqRef.current = logHeadSeq;
    hasPackRef.current = hasAdventurePack;
    campaignIdRef.current = campaignId;
    onSyncedRef.current = onSyncedCampaign;
    onRemovedRef.current = onRoomRemoved;
    myTypingMetaRef.current = {
      enabled: hasMultipleHumans,
      memberId: myMemberId,
      actorId: myActorId,
      displayName: myDisplayName,
    };
  }, [
    campaignId,
    currentVersion,
    hasAdventurePack,
    hasMultipleHumans,
    isLocalBusy,
    logHeadSeq,
    myActorId,
    myDisplayName,
    myMemberId,
    onRoomRemoved,
    onSyncedCampaign,
  ]);

  const syncNow = React.useCallback(async (force = false) => {
    let shouldForce = force;
    for (;;) {
      const cid = campaignIdRef.current;
      if (!cid) return;
      if (isLocalBusyRef.current && !shouldForce) {
        pendingSyncRef.current = true;
        return;
      }
      if (syncingRef.current) {
        pendingSyncRef.current = true;
        return;
      }

      syncingRef.current = true;
      try {
        const query = new URLSearchParams({ campaignId: cid });
        if (!shouldForce) {
          query.set("sinceVersion", String(versionRef.current));
          if (logHeadSeqRef.current > 0) {
            query.set("sinceSeq", String(logHeadSeqRef.current));
            if (!hasPackRef.current) {
              query.set("includePack", "1");
            }
          }
        }
        const res = await fetch(`/api/game/rooms/sync?${query.toString()}`, {
          cache: "no-store",
        });

        if (res.status === 404) {
          if (campaignIdRef.current === cid) {
            onRemovedRef.current();
          }
          return;
        }
        if (!res.ok) return;

        const data = (await res.json()) as RoomSyncResponse<TCampaign>;
        if (campaignIdRef.current !== cid) return;

        if (typeof data.dmBusy === "boolean") {
          setBusyOverride({
            campaignId: cid,
            busy: data.dmBusy,
            actorId: data.dmBusyActorId ?? null,
          });
        }

        if (data.changed && data.campaign) {
          if (!isLocalBusyRef.current || shouldForce) {
            if (typeof data.stateVersion === "number") {
              versionRef.current = data.stateVersion;
            }
            if (typeof data.logHeadSeq === "number") {
              logHeadSeqRef.current = data.logHeadSeq;
            }
            onSyncedRef.current(data.campaign, {
              incremental: Boolean(data.incremental),
            });
          } else {
            pendingSyncRef.current = true;
          }
        }
      } catch {
        // Transient network hiccup; next poll/broadcast will recover
      } finally {
        syncingRef.current = false;
      }

      if (pendingSyncRef.current && !isLocalBusyRef.current) {
        pendingSyncRef.current = false;
        shouldForce = false;
        continue;
      }
      return;
    }
  }, []);

  const prevLocalBusyRef = React.useRef(isLocalBusy);
  React.useEffect(() => {
    const wasBusy = prevLocalBusyRef.current;
    prevLocalBusyRef.current = isLocalBusy;
    if (wasBusy && !isLocalBusy && pendingSyncRef.current && active) {
      pendingSyncRef.current = false;
      void syncNow(false);
    }
  }, [active, isLocalBusy, syncNow]);

  const activeTopic =
    active && channelSecret ? `dungeons:room:${channelSecret}` : null;

  React.useEffect(() => {
    if (!activeTopic || !campaignId || !myMemberId) {
      channelRef.current = null;
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      channelRef.current = null;
      return;
    }

    let cancelled = false;
    const channel = supabase.channel(activeTopic, {
      config: {
        broadcast: { self: false },
        presence: { key: myMemberId },
      },
    });
    channelRef.current = channel;

    channel
      .on("presence", { event: "sync" }, () => {
        if (cancelled) return;
        const raw = channel.presenceState();
        const onlineSet = new Set(Object.keys(raw));
        setPresenceState({
          topic: activeTopic,
          online: onlineSet,
          connected: true,
        });
        setTypingState((prev) => {
          if (prev.topic !== activeTopic) return prev;
          const pruned = pruneTypingPeers(prev.peers, Date.now(), onlineSet);
          return pruned === prev.peers ? prev : { topic: activeTopic, peers: pruned };
        });
      })
      .on("broadcast", { event: "typing" }, (msg) => {
        if (cancelled) return;
        const payload = (msg.payload ?? {}) as Partial<TypingBroadcastPayload>;
        if (!payload.memberId || payload.memberId === myMemberId) return;
        const memberId = payload.memberId;
        const now = Date.now();
        setTypingState((prev) => {
          const base = prev.topic === activeTopic ? prev.peers : {};
          const nextPeers = payload.typing
            ? upsertTypingPeer(
                base,
                {
                  memberId,
                  actorId: payload.actorId ?? null,
                  displayName: payload.displayName ?? null,
                },
                now,
                TYPING_TTL_MS,
              )
            : removeTypingPeer(base, memberId);
          return { topic: activeTopic, peers: nextPeers };
        });
      })
      .on("broadcast", { event: "room_sync" }, (msg) => {
        if (cancelled) return;
        const payload = (msg.payload ?? {}) as RoomPeerSignal;
        if (typeof payload.dmBusy === "boolean") {
          setBusyOverride({
            campaignId,
            busy: payload.dmBusy,
            actorId: payload.actorId ?? null,
          });
        }
        if (payload.reason !== "dm_busy_only") {
          if (
            typeof payload.version !== "number" ||
            payload.version > versionRef.current
          ) {
            void syncNow(false);
          }
        }
      })
      .subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          setPresenceState((prev) => ({
            topic: activeTopic,
            online: prev.topic === activeTopic ? prev.online : EMPTY_SET,
            connected: true,
          }));
          void channel.track({
            memberId: myMemberId,
            actorId: myActorId,
          });
        } else if (
          status === "CLOSED" ||
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT"
        ) {
          setPresenceState((prev) => ({
            topic: activeTopic,
            online: prev.topic === activeTopic ? prev.online : EMPTY_SET,
            connected: false,
          }));
        }
      });

    return () => {
      cancelled = true;
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [activeTopic, campaignId, myMemberId, myActorId, syncNow]);

  const realtimeConnected =
    Boolean(activeTopic) &&
    presenceState.topic === activeTopic &&
    presenceState.connected;

  const onlineMemberIds =
    activeTopic && presenceState.topic === activeTopic
      ? presenceState.online
      : EMPTY_SET;

  // Fallback polling (3s without Realtime, 5s safety net with Realtime) + focus + cross-tab sync.
  React.useEffect(() => {
    if (!active || !campaignId) return;

    const intervalMs = realtimeConnected ? 5_000 : 3_000;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void syncNow(false);
    }, intervalMs);

    const onVisibility = () => {
      if (!document.hidden) {
        void syncNow(false);
      }
    };
    const onFocus = () => {
      void syncNow(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel("dungeons-room-sync");
        bc.onmessage = (event: MessageEvent<{ campaignId?: string; version?: number }>) => {
          if (event.data?.campaignId !== campaignId) return;
          if (
            typeof event.data.version !== "number" ||
            event.data.version > versionRef.current
          ) {
            void syncNow(false);
          }
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      bc?.close();
    };
  }, [active, campaignId, realtimeConnected, syncNow]);

  const typingEntries = React.useMemo(() => {
    if (!hasMultipleHumans || !activeTopic || typingState.topic !== activeTopic) {
      return EMPTY_TYPING;
    }
    return Object.values(typingState.peers);
  }, [activeTopic, hasMultipleHumans, typingState]);

  // Expire stale typing indicators automatically at their 5s TTL without polling.
  React.useEffect(() => {
    if (!activeTopic || typingEntries.length === 0) return;
    const earliest = typingEntries.reduce(
      (min, entry) => (entry.expiresAt < min ? entry.expiresAt : min),
      typingEntries[0]!.expiresAt,
    );
    const delayMs = Math.max(50, earliest - Date.now() + 25);
    const timer = window.setTimeout(() => {
      setTypingState((prev) => {
        if (prev.topic !== activeTopic) return prev;
        const pruned = pruneTypingPeers(prev.peers, Date.now());
        return pruned === prev.peers ? prev : { topic: activeTopic, peers: pruned };
      });
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeTopic, typingEntries]);

  const notifyPeers = React.useCallback((signal: RoomPeerSignal) => {
    const channel = channelRef.current;
    if (channel) {
      void channel.send({
        type: "broadcast",
        event: "room_sync",
        payload: signal,
      });
    }
    if (
      signal.reason !== "dm_busy_only" &&
      campaignIdRef.current &&
      typeof BroadcastChannel !== "undefined"
    ) {
      try {
        const bc = new BroadcastChannel("dungeons-room-sync");
        bc.postMessage({
          campaignId: campaignIdRef.current,
          version: signal.version,
        });
        bc.close();
      } catch {
        // Non-fatal cross-tab broadcast failure
      }
    }
  }, []);

  const notifyTyping = React.useCallback((isTyping: boolean) => {
    const channel = channelRef.current;
    const meta = myTypingMetaRef.current;
    if (!channel || !meta.enabled || !meta.memberId) return;

    const now = Date.now();
    if (isTyping) {
      if (!shouldEmitTyping(lastTypingSentAtRef.current, now, TYPING_THROTTLE_MS)) {
        return;
      }
      lastTypingSentAtRef.current = now;
      sentTypingActiveRef.current = true;
    } else {
      if (!sentTypingActiveRef.current) return;
      lastTypingSentAtRef.current = 0;
      sentTypingActiveRef.current = false;
    }

    const payload: TypingBroadcastPayload = {
      memberId: meta.memberId,
      actorId: meta.actorId,
      displayName: meta.displayName,
      typing: isTyping,
    };
    void channel.send({
      type: "broadcast",
      event: "typing",
      payload,
    });
  }, []);

  const effectiveBusy =
    active && busyOverride?.campaignId === campaignId
      ? busyOverride.busy
      : Boolean(active && room?.dmBusy);
  const effectiveBusyActorId =
    active && busyOverride?.campaignId === campaignId
      ? busyOverride.actorId
      : active
        ? (room?.dmBusyActorId ?? null)
        : null;

  return {
    onlineMemberIds,
    realtimeConnected,
    remoteDmBusy: effectiveBusy && !isLocalBusy,
    remoteDmBusyActorId: effectiveBusy && !isLocalBusy ? effectiveBusyActorId : null,
    typingPeers: typingEntries,
    syncNow,
    notifyPeers,
    notifyTyping,
  };
}
