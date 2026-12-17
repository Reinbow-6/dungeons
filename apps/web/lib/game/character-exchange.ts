import {
  CharacterSchema,
  createDefaultAuthority,
  type Character,
} from "@dungeons/rules";

import type { GameStore, LibraryOwnerRef } from "@/lib/game/store/types";

export const CHARACTER_EXPORT_FORMAT = "dungeons-character-v1" as const;
export const MAX_CHARACTER_JSON_BYTES = 256 * 1024;
export const MAX_SAVED_CHARACTERS_PER_OWNER = 30;

export interface CharacterExportEnvelope {
  format: typeof CHARACTER_EXPORT_FORMAT;
  exportedAt: string;
  character: Character;
}

export type ParseImportedCharacterResult =
  | {
      ok: true;
      character: Character;
    }
  | {
      ok: false;
      code: "INVALID_CHARACTER_SCHEMA";
      messageEs: string;
      errors: string[];
    };

export function serializeCharacterExport(
  character: Character,
): CharacterExportEnvelope {
  return {
    format: CHARACTER_EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    character,
  };
}

/**
 * Valida un personaje importado (formato `dungeons-character-v1` o `Character` plano)
 * en la frontera Zod v3 de `@dungeons/rules`.
 */
export function parseImportedCharacter(
  raw: unknown,
): ParseImportedCharacterResult {
  const candidate =
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    "character" in raw &&
    (raw as { character?: unknown }).character !== undefined
      ? (raw as { character: unknown }).character
      : raw;

  const parsed = CharacterSchema.safeParse(candidate);
  if (!parsed.success) {
    const errors = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join(".") || "character"}: ${issue.message}`);
    return {
      ok: false,
      code: "INVALID_CHARACTER_SCHEMA",
      messageEs:
        "El archivo no cumple el esquema válido de personaje (dungeons-character-v1).",
      errors,
    };
  }

  return {
    ok: true,
    character: parsed.data,
  };
}

function slugifyActorToken(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return ascii || "heroe";
}

/**
 * Clona una ficha de personaje para incorporarla a una campaña evitando colisión de `id`
 * y adaptando `rollAuthority` / `authority` / `playerName` a la mesa de destino.
 */
export function prepareCharacterForCampaign(
  sheet: Character,
  options: {
    tableMode: "digital" | "hybrid";
    playerName?: string;
    existingIds?: Iterable<string>;
  },
): Character {
  const used = new Set(options.existingIds ?? []);
  const baseSlug = slugifyActorToken(sheet.name);
  let candidateId = `pc_${baseSlug}`;
  let suffix = 2;
  while (used.has(candidateId)) {
    candidateId = `pc_${baseSlug}_${suffix}`;
    suffix += 1;
  }

  const cleanPlayer =
    (options.playerName?.trim() || sheet.playerName?.trim() || "").slice(0, 40) ||
    undefined;

  const cloned: Character = {
    ...structuredClone(sheet),
    id: candidateId,
    authority: createDefaultAuthority(options.tableMode),
    rollAuthority:
      options.tableMode === "hybrid" ? "player-declared" : "engine-rolled",
    conditions: [...sheet.conditions],
    inventory: sheet.inventory.map((item) => ({ ...item })),
    ...(cleanPlayer ? { playerName: cleanPlayer } : {}),
  };

  if (!cleanPlayer) {
    delete cloned.playerName;
  }

  return cloned;
}

export interface JoinRequestCharacterSummary {
  name: string;
  classId: string;
  className: string;
  speciesId?: string;
  level: number;
  hpCurrent: number;
  hpMax: number;
  ac: number;
  knownSpellsCount: number;
  inventoryCount: number;
}

export function summarizeCharacterForJoinRequest(
  character: Character,
): JoinRequestCharacterSummary {
  return {
    name: character.name,
    classId: character.classId ?? "fighter",
    className: character.className,
    ...(character.speciesId ? { speciesId: character.speciesId } : {}),
    level: character.level,
    hpCurrent: character.hp.current,
    hpMax: character.hp.max,
    ac: character.ac,
    knownSpellsCount: character.knownSpells?.length ?? 0,
    inventoryCount: character.inventory.length,
  };
}

export type ResolveCharacterSourceResult =
  | { ok: true; character: Character; savedCharacterId: string | null }
  | { ok: false; status: number; code: string; messageEs: string; errors?: string[] };

export async function resolveCharacterSource(params: {
  store: GameStore;
  owner: LibraryOwnerRef;
  savedCharacterId?: string;
  rawCharacter?: unknown;
}): Promise<ResolveCharacterSourceResult> {
  if (params.savedCharacterId) {
    const saved = await params.store.getSavedCharacter(
      params.savedCharacterId,
      params.owner,
    );
    if (!saved) {
      return {
        ok: false,
        status: 404,
        code: "SAVED_CHARACTER_NOT_FOUND",
        messageEs: "Personaje guardado no encontrado en tu biblioteca.",
      };
    }
    return { ok: true, character: saved.sheet, savedCharacterId: saved.id };
  }

  const parsed = parseImportedCharacter(params.rawCharacter);
  if (!parsed.ok) {
    return {
      ok: false,
      status: 400,
      code: parsed.code,
      messageEs: parsed.messageEs,
      errors: parsed.errors,
    };
  }
  return { ok: true, character: parsed.character, savedCharacterId: null };
}
