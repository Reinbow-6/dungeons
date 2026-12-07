export const TYPING_THROTTLE_MS = 2_000;
export const TYPING_TTL_MS = 5_000;

export interface TypingBroadcastPayload {
  memberId: string;
  actorId: string | null;
  displayName: string | null;
  typing: boolean;
}

export interface TypingPeerEntry {
  memberId: string;
  actorId: string | null;
  displayName: string | null;
  expiresAt: number;
}

export function shouldEmitTyping(
  lastSentAt: number,
  now: number,
  throttleMs = TYPING_THROTTLE_MS,
): boolean {
  return lastSentAt <= 0 || now - lastSentAt >= throttleMs;
}

export function upsertTypingPeer(
  current: Readonly<Record<string, TypingPeerEntry>>,
  entry: Omit<TypingPeerEntry, "expiresAt">,
  now: number,
  ttlMs = TYPING_TTL_MS,
): Record<string, TypingPeerEntry> {
  return {
    ...current,
    [entry.memberId]: {
      ...entry,
      expiresAt: now + ttlMs,
    },
  };
}

export function removeTypingPeer(
  current: Readonly<Record<string, TypingPeerEntry>>,
  memberId: string,
): Record<string, TypingPeerEntry> {
  if (!(memberId in current)) return current as Record<string, TypingPeerEntry>;
  const next = { ...current };
  delete next[memberId];
  return next;
}

/**
 * Drops typing entries that expired (> 5s without renewal) or whose member
 * disconnected from room presence.
 */
export function pruneTypingPeers(
  current: Readonly<Record<string, TypingPeerEntry>>,
  now: number,
  onlineMemberIds?: ReadonlySet<string>,
): Record<string, TypingPeerEntry> {
  let changed = false;
  const next: Record<string, TypingPeerEntry> = {};
  for (const [memberId, entry] of Object.entries(current)) {
    const expired = entry.expiresAt <= now;
    const offline =
      onlineMemberIds !== undefined && !onlineMemberIds.has(memberId);
    if (expired || offline) {
      changed = true;
      continue;
    }
    next[memberId] = entry;
  }
  return changed ? next : (current as Record<string, TypingPeerEntry>);
}

export function formatTypingLabel(
  entries: ReadonlyArray<{
    actorName?: string | null;
    displayName?: string | null;
  }>,
): string | null {
  const names = entries
    .map((e) => e.actorName?.trim() || e.displayName?.trim() || "Jugador")
    .filter(Boolean);
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} está escribiendo…`;
  if (names.length === 2) return `${names[0]} y ${names[1]} están escribiendo…`;
  return `${names[0]}, ${names[1]} y ${names.length - 2} más están escribiendo…`;
}
