/**
 * Generated Sound Pack ("crisp" — active theme used in Dungeons).
 */

import type { SoundRole } from "../config/sound-roles";
import type {
  SoundSynthesizer,
  PlaySoundOptions,
  SoundPlayback,
} from "../config/engine";
import { CRISP_INSTRUMENT } from "./core/instruments";
import { generateCustomSoundPack } from "./core/pack-generator";

export type GeneratedSoundPack = Record<SoundRole, SoundSynthesizer>;

const NOTES = {
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5,
};

const crispHeroComplete: SoundSynthesizer = (
  ctx: AudioContext,
  opts: PlaySoundOptions,
): SoundPlayback => {
  const t = ctx.currentTime;
  const vol = (opts.volume ?? 1) * 0.45;
  const notes = [NOTES.C5, NOTES.D5, NOTES.E5, NOTES.G5, NOTES.A5, NOTES.C6];
  const oscs: OscillatorNode[] = [];

  notes.forEach((freq, i) => {
    const noteStart = t + i * 0.08;
    const isLast = i === notes.length - 1;
    const dur = isLast ? 0.35 : 0.06;

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq * 1.1;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, noteStart);
    g.gain.linearRampToValueAtTime(vol, noteStart + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, noteStart + dur);

    osc.connect(g);
    g.connect(ctx.destination);
    oscs.push(osc);

    osc.start(noteStart);
    osc.stop(noteStart + dur + 0.02);

    if (isLast) {
      osc.onended = () => {
        oscs.forEach((o) => {
          try {
            o.disconnect();
          } catch {}
        });
        opts.onEnd?.();
      };
    }
  });

  return {
    stop: () =>
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {}
      }),
  };
};

const crispHeroMilestone: SoundSynthesizer = (
  ctx: AudioContext,
  opts: PlaySoundOptions,
): SoundPlayback => {
  const t = ctx.currentTime;
  const vol = (opts.volume ?? 1) * 0.4;
  const notes = [NOTES.C5, NOTES.D5, NOTES.G5, NOTES.C6];
  const oscs: OscillatorNode[] = [];

  notes.forEach((freq, i) => {
    const noteStart = t + i * 0.07;
    const isLast = i === notes.length - 1;
    const dur = isLast ? 0.25 : 0.05;

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq * 1.1;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, noteStart);
    g.gain.linearRampToValueAtTime(vol, noteStart + 0.002);
    g.gain.exponentialRampToValueAtTime(0.001, noteStart + dur);

    osc.connect(g);
    g.connect(ctx.destination);
    oscs.push(osc);

    osc.start(noteStart);
    osc.stop(noteStart + dur + 0.02);

    if (isLast) {
      osc.onended = () => {
        oscs.forEach((o) => {
          try {
            o.disconnect();
          } catch {}
        });
        opts.onEnd?.();
      };
    }
  });

  return {
    stop: () =>
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {}
      }),
  };
};

export const crispPack: GeneratedSoundPack = {
  ...generateCustomSoundPack(
    CRISP_INSTRUMENT,
    {},
    {
      "notification.error": {
        frequency: 500,
        endFrequency: 150,
        filterFreq: 2000,
        filterQ: 3,
        duration: 0.18,
        meta: { endFilterFreq: 500, tonalGain: 0.35 },
      },
    },
  ),
  "hero.complete": crispHeroComplete,
  "hero.milestone": crispHeroMilestone,
};

export const soundPacks = {
  crisp: crispPack,
} as const;

export type SoundPackName = keyof typeof soundPacks;
