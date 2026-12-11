import type { SoundRole } from "./sound-roles";
import type { SoundSource } from "./engine";
import { crispPack, type SoundPackName } from "../sounds/packs";

// Re-export so consumers can import SoundPackName from this module
export type { SoundPackName };

/**
 * A complete mapping of every SoundRole to a SoundSource for one pack.
 */
export type SoundPack = Record<SoundRole, SoundSource>;

export const packRegistry: Record<SoundPackName, SoundPack> = {
  crisp: crispPack,
};

export const DEFAULT_PACK: SoundPackName = "crisp";

export const roleRegistry: SoundPack = crispPack;

