import { randomBytes } from "node:crypto";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ALLOWED_CHARS = new Set(ROOM_CODE_ALPHABET.split(""));

/**
 * Generates an 8-character room code (`XXXX-XXXX`, 40 bits of entropy)
 * using an unambiguous 32-character alphabet (no 0/O/1/I).
 */
export function generateRoomCode(): string {
  const bytes = randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i += 1) {
    // 32 divides 256 evenly, so bitwise mask has zero modulo bias.
    raw += ROOM_CODE_ALPHABET[bytes[i]! & 31];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * Normalizes user input (spaces, lowercase, optional dash) into `XXXX-XXXX`.
 * Returns `null` if invalid.
 */
export function normalizeRoomCode(input: string): string | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
  if (cleaned.length !== 8) {
    return null;
  }
  for (const ch of cleaned) {
    if (!ALLOWED_CHARS.has(ch)) {
      return null;
    }
  }
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

/** Generates a 128-bit hex secret used as the private Realtime channel topic. */
export function generateRoomChannelSecret(): string {
  return randomBytes(16).toString("hex");
}
