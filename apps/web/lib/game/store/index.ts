import { isDbConfigured } from "@/lib/db/client";
import { InMemoryGameStore } from "./memory-store";
import { SupabaseGameStore } from "./supabase-store";
import type { GameStore } from "./types";

export * from "./types";
export { InMemoryGameStore } from "./memory-store";
export { SupabaseGameStore } from "./supabase-store";

const supabaseStore = new SupabaseGameStore();
const fallbackMemoryStore = new InMemoryGameStore();

export function getDefaultGameStore(): GameStore {
  if (isDbConfigured()) {
    return supabaseStore;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "DATABASE_URL es obligatoria en producción (no se permite fallback en memoria).",
    );
  }
  return fallbackMemoryStore;
}
