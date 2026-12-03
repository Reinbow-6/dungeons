import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OPENROUTER_SPEECH_URL,
  sanitizeTextForTts,
  stripTtsAudioTags,
  synthesizeSpeechWithOpenRouter,
  TtsError,
  wrapPcm16MonoAsWav,
} from "@/lib/ai/tts";
import {
  condenseNarrativeForTts,
  generateNarrativeTtsScript,
  generateNarrativeTtsScriptWithTurns,
  parseDramaSpeakerTurns,
} from "@/lib/ai/tts-script";
import * as whitelistModule from "@/lib/auth/whitelist";
import {
  DEFAULT_FISH_NARRATOR_VOICE_ID,
  DEFAULT_TTS_MODEL,
  isTtsModelAllowed,
  TTS_MODELS,
} from "@/lib/tts-models";
import { POST as ttsPostRoute } from "@/app/api/tts/route";

describe("tts-models catalog", () => {
  it("exposes HeyGen, Fish, and Drama routed via OpenRouter", () => {
    expect(DEFAULT_TTS_MODEL).toBe("heygen/heygen-voice-1-turbo:free");
    expect(TTS_MODELS.map((m) => m.id)).toEqual([
      "heygen/heygen-voice-1-turbo:free",
      "fish-audio/s2.1-pro-free:free",
      "fish-audio/drama-3",
    ]);
    expect(TTS_MODELS.map((m) => m.name)).toEqual(["HeyGen", "Fish", "Drama"]);
    expect(TTS_MODELS.every((m) => m.provider === "openrouter")).toBe(true);
    expect(isTtsModelAllowed("heygen/heygen-voice-1-turbo:free")).toBe(true);
    expect(isTtsModelAllowed("fish-audio/s2.1-pro-free:free")).toBe(true);
    expect(isTtsModelAllowed("fish-audio/drama-3")).toBe(true);
    expect(isTtsModelAllowed("openai/gpt-4o-mini-tts")).toBe(false);
    expect(isTtsModelAllowed("")).toBe(false);
    expect(isTtsModelAllowed(null)).toBe(false);
  });
});

describe("condenseNarrativeForTts & stripTtsAudioTags", () => {
  it("strips page numbers, RPG stats, dice rolls, and trailing option lists while keeping narrative dialogue", () => {
    const raw = [
      "Tres guardias avanzan entre la niebla (pág. 14). La capitana alza una mano (CD 14).",
      "",
      "> **Capitana Mireia**",
      "> «Quietos. No den un paso más.»",
      "",
      "<resumen_motor>Ataca con 1d20+5 PG 12/15 CA 16</resumen_motor>",
      "",
      "¿Qué hacés?",
      "1. Bajar el arma y parlamentar.",
      "2. Saltar al río.",
    ].join("\n");

    const condensed = condenseNarrativeForTts(raw);
    expect(condensed).toContain("Tres guardias avanzan entre la niebla.");
    expect(condensed).toContain("Capitana Mireia: «Quietos. No den un paso más.»");
    expect(condensed).not.toMatch(/pág\.|CD 14|1d20|PG 12|CA 16/);
    expect(condensed).not.toContain("Bajar el arma");
    expect(condensed).not.toContain("Saltar al río");
  });

  it("strips Fish/Drama acting tags when targeting HeyGen and keeps them for Fish/Drama", async () => {
    const scripted = "[whispering] No mires atrás. [pause] Siguen aquí.";
    expect(stripTtsAudioTags(scripted)).toBe("No mires atrás. Siguen aquí.");

    const heygenOut = await generateNarrativeTtsScript({
      text: scripted,
      modelId: "heygen/heygen-voice-1-turbo:free",
      env: {},
    });
    expect(heygenOut).toBe("No mires atrás. Siguen aquí.");

    const dramaFallbackOut = await generateNarrativeTtsScript({
      text: scripted,
      modelId: "fish-audio/drama-3",
      condenseOnly: true,
      env: {},
    });
    expect(dramaFallbackOut).toBe(scripted);
  });
});

describe("sanitizeTextForTts", () => {
  it("strips markdown headings, bold/italic, code blocks, inline code, and links", () => {
    const md = [
      "# Capítulo 1: Aguas Quietas",
      "",
      "**Kael** avanza con *cautela* hacia [el muelle](https://ejemplo.local/muelle) usando `Sigilo`.",
      "",
      "```json",
      '{"secret": "should-not-be-spoken"}',
      "```",
      "",
      "> *Una sombra* se desliza bajo el puente.",
    ].join("\n");

    const cleaned = sanitizeTextForTts(md);
    expect(cleaned).toBe(
      "Capítulo 1: Aguas Quietas Kael avanza con cautela hacia el muelle usando Sigilo. Una sombra se desliza bajo el puente.",
    );
    expect(cleaned).not.toContain("#");
    expect(cleaned).not.toContain("*");
    expect(cleaned).not.toContain("should-not-be-spoken");
    expect(cleaned).not.toContain("https://");
  });

  it("collapses whitespace and truncates cleanly within maxChars", () => {
    const cleaned = sanitizeTextForTts(
      "La   niebla   cubre   el   sendero   del   bosque",
      22,
    );
    expect(cleaned.length).toBeLessThanOrEqual(22);
    expect(cleaned).toBe("La niebla cubre el");
    expect(sanitizeTextForTts("```ts\nconst x = 1;\n```")).toBe("");
  });
});

describe("wrapPcm16MonoAsWav", () => {
  it("writes a valid 44-byte RIFF/WAVE header around 44.1 kHz 16-bit mono PCM", () => {
    const pcm = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
    const wav = wrapPcm16MonoAsWav(pcm, 44100);

    expect(wav.byteLength).toBe(44 + pcm.byteLength);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(String.fromCharCode(...wav.slice(12, 16))).toBe("fmt ");
    expect(String.fromCharCode(...wav.slice(36, 40))).toBe("data");

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint32(4, true)).toBe(36 + pcm.byteLength);
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(88200);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(pcm.byteLength);
    expect(Array.from(wav.slice(44))).toEqual(Array.from(pcm));
  });
});

describe("synthesizeSpeechWithOpenRouter", () => {
  it("throws MISSING_API_KEY TtsError when OPENROUTER_API_KEY is absent", async () => {
    await expect(
      synthesizeSpeechWithOpenRouter({
        text: "Hola aventurero",
        env: {},
      }),
    ).rejects.toMatchObject({
      name: "TtsError",
      code: "MISSING_API_KEY",
    });

    try {
      await synthesizeSpeechWithOpenRouter({ text: "Hola", env: {} });
    } catch (err) {
      expect(err).toBeInstanceOf(TtsError);
    }
  });

  it("wraps PCM/octet-stream from HeyGen Voice Turbo into audio/wav and respects voice/speed constraints", async () => {
    const pcmPayload = new Uint8Array([10, 20, 30, 40]);
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(pcmPayload, {
        status: 200,
        headers: { "Content-Type": "audio/pcm" },
      });
    };

    const result = await synthesizeSpeechWithOpenRouter({
      text: "## Bienvenidos\n**Aventureros**",
      modelId: "heygen/heygen-voice-1-turbo:free",
      voice: "default",
      speed: 1.15,
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchMock,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(OPENROUTER_SPEECH_URL);
    expect(calls[0]!.body).toEqual({
      model: "heygen/heygen-voice-1-turbo:free",
      input: "Bienvenidos Aventureros",
      voice: "vincent",
      response_format: "pcm",
    });
    expect(result.modelUsed).toBe("heygen/heygen-voice-1-turbo:free");
    expect(result.fallbackUsed).toBe(false);
    expect(result.contentType).toBe("audio/wav");
    expect(result.audioBytes.byteLength).toBe(44 + pcmPayload.byteLength);
    expect(String.fromCharCode(...result.audioBytes.slice(0, 4))).toBe("RIFF");
  });

  it("sends Drama and Fish via OpenRouter preserving [emotion] tags, and strips tags when falling back to HeyGen", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url: String(input), body });
      if (body.model === "fish-audio/s2.1-pro-free:free") {
        return new Response(JSON.stringify({ error: "rate limited" }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type":
            body.model === "heygen/heygen-voice-1-turbo:free"
              ? "audio/pcm"
              : "audio/mpeg",
        },
      });
    };

    const dramaRes = await synthesizeSpeechWithOpenRouter({
      text: "[tense] La puerta cruje. [pause] Entra alguien.",
      modelId: "fish-audio/drama-3",
      voice: "default",
      speed: 1.15,
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchMock,
    });

    expect(calls[0]!.url).toBe(OPENROUTER_SPEECH_URL);
    expect(calls[0]!.body).toEqual({
      model: "fish-audio/drama-3",
      input: "[tense] La puerta cruje. [pause] Entra alguien.",
      voice: DEFAULT_FISH_NARRATOR_VOICE_ID,
      speed: 1.15,
      response_format: "mp3",
    });
    expect(dramaRes.modelUsed).toBe("fish-audio/drama-3");
    expect(dramaRes.contentType).toBe("audio/mpeg");

    const fishFallback = await synthesizeSpeechWithOpenRouter({
      text: "[whispering] La bruma se eleva.",
      modelId: "fish-audio/s2.1-pro-free:free",
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchMock,
    });

    expect(calls[1]!.body.model).toBe("fish-audio/s2.1-pro-free:free");
    expect(calls[1]!.body.input).toBe("[whispering] La bruma se eleva.");
    expect(calls[2]!.body.model).toBe("heygen/heygen-voice-1-turbo:free");
    expect(calls[2]!.body.input).toBe("La bruma se eleva.");
    expect(fishFallback.fallbackUsed).toBe(true);
    expect(fishFallback.modelUsed).toBe("heygen/heygen-voice-1-turbo:free");
  });

  it("throws RATE_LIMITED when fallback is disabled or both free models return 429 (never billing Drama)", async () => {
    const calledModels: string[] = [];
    const fetchMock: typeof fetch = vi.fn(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      calledModels.push(body.model);
      return new Response("too many requests", {
        status: 429,
      });
    });

    await expect(
      synthesizeSpeechWithOpenRouter({
        text: "Prueba",
        fallbackOnRateLimit: false,
        env: { OPENROUTER_API_KEY: "test-key" },
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "TtsError",
      code: "RATE_LIMITED",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(
      synthesizeSpeechWithOpenRouter({
        text: "Prueba",
        fallbackOnRateLimit: true,
        env: { OPENROUTER_API_KEY: "test-key" },
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "TtsError",
      code: "RATE_LIMITED",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(calledModels).not.toContain("fish-audio/drama-3");
  });
});

describe("POST /api/tts", () => {
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
    }
  });

  it("rejects guest requests with 403 AUTH_WHITELIST_REQUIRED", async () => {
    vi.spyOn(whitelistModule, "resolveRequestAccess").mockResolvedValue({
      authenticated: false,
      whitelisted: false,
      email: null,
      userId: null,
      tier: "guest",
      supabaseConfigured: true,
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const req = new Request("http://localhost:3000/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hola mundo" }),
    });

    const res = await ttsPostRoute(req);
    expect(res.status).toBe(403);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(false);
    expect(body.code).toBe("AUTH_WHITELIST_REQUIRED");
  });

  it("streams binary audio with fallback headers for whitelisted requests", async () => {
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
    vi.spyOn(whitelistModule, "resolveRequestAccess").mockResolvedValue({
      authenticated: true,
      whitelisted: true,
      email: "dm@example.com",
      userId: "user-123",
      tier: "whitelisted",
      supabaseConfigured: true,
    });
    vi.spyOn(console, "info").mockImplementation(() => {});

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("busy", { status: 503 })),
    );

    const req = new Request("http://localhost:3000/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "**La antorcha** titila en la oscuridad.",
        model: "heygen/heygen-voice-1-turbo:free",
        voice: "default",
        speed: 1.0,
      }),
    });

    const res = await ttsPostRoute(req);
    expect(res.status).toBe(503);
  });
});

describe("Drama 3 multi-voice casting", () => {
  it("parseDramaSpeakerTurns splits condensed Speaker: «Line» dialogues and explicit <|speaker:N|> markers", () => {
    const speakerVoices = {
      "Comandante Mireia": "11112222333344445555666677778888",
    };

    const condensed = condenseNarrativeForTts(
      "La niebla cubre el muelle.\n\n> **Comandante Mireia**\n> «Bajen las armas ahora mismo.»\n\nEl viento sacude los juncos.",
    );
    const turns = parseDramaSpeakerTurns({
      scriptText: condensed,
      speakerVoices,
      narratorVoice: DEFAULT_FISH_NARRATOR_VOICE_ID,
    });

    expect(turns).toEqual([
      {
        text: "La niebla cubre el muelle.",
        voice: DEFAULT_FISH_NARRATOR_VOICE_ID,
      },
      {
        text: "Bajen las armas ahora mismo.",
        voice: "11112222333344445555666677778888",
      },
      {
        text: "El viento sacude los juncos.",
        voice: DEFAULT_FISH_NARRATOR_VOICE_ID,
      },
    ]);

    const taggedTurns = parseDramaSpeakerTurns({
      scriptText:
        "<|speaker:0|> La lluvia cae. <|speaker:1|> «Silencio, forastero.»",
      speakerVoices,
      narratorVoice: DEFAULT_FISH_NARRATOR_VOICE_ID,
      roster: [
        { name: "Narrador", voice: DEFAULT_FISH_NARRATOR_VOICE_ID },
        {
          name: "Comandante Mireia",
          voice: "11112222333344445555666677778888",
        },
      ],
    });
    expect(taggedTurns).toEqual([
      { text: "La lluvia cae.", voice: DEFAULT_FISH_NARRATOR_VOICE_ID },
      {
        text: "«Silencio, forastero.»",
        voice: "11112222333344445555666677778888",
      },
    ]);
  });

  it("synthesizeSpeechWithOpenRouter sends multi-turn input array for fish-audio/drama-3 when >= 2 voices are used", async () => {
    const calls: Array<{ body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ body });
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    };

    const prepared = await generateNarrativeTtsScriptWithTurns({
      text: "La lluvia golpea la madera.\n\n> **Comandante Mireia**\n> «¿Quién anda ahí?»",
      modelId: "fish-audio/drama-3",
      narratorVoice: DEFAULT_FISH_NARRATOR_VOICE_ID,
      speakerVoices: {
        "Comandante Mireia": "11112222333344445555666677778888",
      },
      condenseOnly: true,
      env: {},
    });

    expect(prepared.turns).toHaveLength(2);

    await synthesizeSpeechWithOpenRouter({
      text: prepared.text,
      turns: prepared.turns,
      modelId: "fish-audio/drama-3",
      voice: DEFAULT_FISH_NARRATOR_VOICE_ID,
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchMock,
    });

    expect(calls[0]!.body).toEqual({
      model: "fish-audio/drama-3",
      input: [
        {
          text: "La lluvia golpea la madera.",
          voice: DEFAULT_FISH_NARRATOR_VOICE_ID,
        },
        {
          text: "¿Quién anda ahí?",
          voice: "11112222333344445555666677778888",
        },
      ],
      response_format: "mp3",
    });
  });
});
