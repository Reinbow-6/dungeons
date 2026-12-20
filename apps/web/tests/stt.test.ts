import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as sttPostRoute } from "@/app/api/stt/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { chatSpendCap } from "@/lib/guardrails/spend-cap";
import {
  STT_DEFAULT_LANGUAGE,
  STT_MAX_AUDIO_BYTES,
  STT_MIN_AUDIO_BYTES,
  STT_MODEL_ID,
  SttError,
  normalizeAudioMediaType,
  stripSttSpeakerTags,
  transcribeAudioWithOpenRouter,
} from "../lib/ai/stt";

describe("normalizeAudioMediaType", () => {
  it("strips codec parameters for webm, ogg, mp4, and wav", () => {
    expect(normalizeAudioMediaType("audio/webm;codecs=opus")).toEqual({
      mimeType: "audio/webm",
      extension: "webm",
    });
    expect(normalizeAudioMediaType("audio/ogg; codecs=opus")).toEqual({
      mimeType: "audio/ogg",
      extension: "ogg",
    });
    expect(normalizeAudioMediaType("audio/mp4")).toEqual({
      mimeType: "audio/mp4",
      extension: "m4a",
    });
    expect(normalizeAudioMediaType("audio/wav")).toEqual({
      mimeType: "audio/wav",
      extension: "wav",
    });
  });

  it("falls back to file extension when MIME is empty or application/octet-stream", () => {
    expect(normalizeAudioMediaType("", "grabacion.webm")).toEqual({
      mimeType: "audio/webm",
      extension: "webm",
    });
    expect(
      normalizeAudioMediaType("application/octet-stream", "nota.m4a"),
    ).toEqual({
      mimeType: "audio/mp4",
      extension: "m4a",
    });
    expect(normalizeAudioMediaType(undefined, "clip.WAV")).toEqual({
      mimeType: "audio/wav",
      extension: "wav",
    });
  });

  it("rejects non-audio MIME types and unsupported extensions", () => {
    expect(normalizeAudioMediaType("application/pdf", "doc.pdf")).toBeNull();
    expect(normalizeAudioMediaType("text/plain", "notes.txt")).toBeNull();
    expect(
      normalizeAudioMediaType("application/octet-stream", "archive.zip"),
    ).toBeNull();
    expect(normalizeAudioMediaType("", "sin-extension")).toBeNull();
  });
});

describe("transcribeAudioWithOpenRouter", () => {
  it("throws MISSING_API_KEY when no key is provided or set in env", async () => {
    const previousKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      await expect(
        transcribeAudioWithOpenRouter({
          audioBytes: new Uint8Array(256),
          mimeType: "audio/webm",
          apiKey: "",
        }),
      ).rejects.toMatchObject({
        name: "SttError",
        code: "MISSING_API_KEY",
      });
    } finally {
      if (previousKey !== undefined) {
        process.env.OPENROUTER_API_KEY = previousKey;
      }
    }
  });

  it("throws AUDIO_TOO_SHORT when audio buffer is below minimum bytes", async () => {
    await expect(
      transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(STT_MIN_AUDIO_BYTES - 1),
        mimeType: "audio/webm",
        apiKey: "or_test_key",
      }),
    ).rejects.toMatchObject({
      name: "SttError",
      code: "AUDIO_TOO_SHORT",
    });
  });

  it("throws AUDIO_TOO_LARGE when audio buffer exceeds maximum bytes", async () => {
    await expect(
      transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(STT_MAX_AUDIO_BYTES + 1),
        mimeType: "audio/webm",
        apiKey: "or_test_key",
      }),
    ).rejects.toMatchObject({
      name: "SttError",
      code: "AUDIO_TOO_LARGE",
    });
  });

  it("throws UNSUPPORTED_MEDIA_TYPE for unsupported MIME or extension", async () => {
    await expect(
      transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(256),
        mimeType: "application/pdf",
        fileName: "script.pdf",
        apiKey: "or_test_key",
      }),
    ).rejects.toMatchObject({
      name: "SttError",
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
  });

  it("throws PROVIDER_UNAVAILABLE on upstream HTTP 500 without leaking secrets or raw body", async () => {
    const secret = "or_super_secret_should_never_leak";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(`upstream error ${secret}`, {
        status: 500,
        statusText: "Internal Server Error",
      }),
    );

    let caught: unknown;
    try {
      await transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(256),
        mimeType: "audio/webm;codecs=opus",
        apiKey: secret,
        fetchImpl: fetchMock,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SttError);
    expect((caught as SttError).code).toBe("PROVIDER_UNAVAILABLE");
    expect((caught as SttError).message).not.toContain(secret);
    expect((caught as SttError).message).not.toContain("upstream error");
  });

  it("throws PROVIDER_UNAVAILABLE when fetch rejects", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("ECONNREFUSED"));

    await expect(
      transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(256),
        mimeType: "audio/ogg;codecs=opus",
        apiKey: "or_test_key",
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "SttError",
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("throws EMPTY_TRANSCRIPT when OpenRouter returns blank text", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ text: "   \n  " }, { status: 200 }));

    await expect(
      transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(256),
        mimeType: "audio/wav",
        apiKey: "or_test_key",
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "SttError",
      code: "EMPTY_TRANSCRIPT",
    });
  });

  it("posts JSON input_audio to OpenRouter Fish Audio and returns normalized transcript", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      capturedInit = init;
      return Response.json(
        { text: "  Investigo la estatua de piedra con sigilo.  " },
        { status: 200 },
      );
    });

    const audioBytes = new Uint8Array(512);
    audioBytes.fill(42);
    const result = await transcribeAudioWithOpenRouter({
      audioBytes,
      mimeType: "audio/webm;codecs=opus",
      apiKey: "or_test_123",
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedUrl).toBe(
      "https://openrouter.ai/api/v1/audio/transcriptions",
    );
    expect(capturedInit?.method).toBe("POST");
    expect(capturedInit?.headers).toEqual({
      Authorization: "Bearer or_test_123",
      "Content-Type": "application/json",
    });

    const parsedBody = JSON.parse(String(capturedInit?.body)) as {
      model: string;
      input_audio: { data: string; format: string };
      language: string;
    };
    expect(parsedBody).toEqual({
      model: STT_MODEL_ID,
      input_audio: {
        data: Buffer.from(audioBytes).toString("base64"),
        format: "webm",
      },
      language: STT_DEFAULT_LANGUAGE,
    });

    expect(result).toEqual({
      text: "Investigo la estatua de piedra con sigilo.",
      modelId: STT_MODEL_ID,
      language: STT_DEFAULT_LANGUAGE,
      durationMs: expect.any(Number),
    });
  });

  it("strips <|speaker:N|> provider tags from the returned transcript", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        { text: "<|speaker:0|> Convencerlos de que no somos tropas del sur." },
        { status: 200 },
      ),
    );

    const result = await transcribeAudioWithOpenRouter({
      audioBytes: new Uint8Array(256),
      mimeType: "audio/wav",
      apiKey: "or_test_key",
      fetchImpl: fetchMock,
    });

    expect(result.text).toBe("Convencerlos de que no somos tropas del sur.");
    expect(result.text).not.toContain("speaker");
  });

  it("throws EMPTY_TRANSCRIPT when the provider only returns speaker tags", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ text: "<|speaker:0|>   " }, { status: 200 }));

    await expect(
      transcribeAudioWithOpenRouter({
        audioBytes: new Uint8Array(256),
        mimeType: "audio/wav",
        apiKey: "or_test_key",
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "SttError",
      code: "EMPTY_TRANSCRIPT",
    });
  });
});

describe("stripSttSpeakerTags", () => {
  it("removes speaker tags anywhere in the text and collapses the leftover spaces", () => {
    expect(
      stripSttSpeakerTags("<|speaker:0|>  Ataco al trasgo.  <|speaker:1|>"),
    ).toBe("Ataco al trasgo.");
    expect(stripSttSpeakerTags("Tiro 1d20 <| speaker:12 |> para Sigilo")).toBe(
      "Tiro 1d20 para Sigilo",
    );
    expect(stripSttSpeakerTags("Texto sin marcas.")).toBe("Texto sin marcas.");
  });
});

describe("POST /api/stt spend-cap accounting", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    chatSpendCap.reset();
  });

  it("counts EMPTY_TRANSCRIPT calls against guest daily spend cap", async () => {
    const prevKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = "or_test_empty_cap";
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ text: "   " }, { status: 200 })),
    );

    const guestId = "99999999-9999-4999-8999-999999999999";
    const token = createGuestSessionToken(guestId);
    const audioBlob = new Blob([new Uint8Array(256)], { type: "audio/webm" });
    const req = new Request("http://localhost:3000/api/stt", {
      method: "POST",
      headers: {
        cookie: `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
        "x-forwarded-for": "198.51.100.88",
      },
    });
    vi.spyOn(req, "formData").mockResolvedValue({
      get: (name: string) => (name === "audio" ? audioBlob : null),
    } as unknown as FormData);

    try {
      const res = await sttPostRoute(req);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean; empty?: boolean };
      expect(body.ok).toBe(true);
      expect(body.empty).toBe(true);

      await new Promise((r) => setTimeout(r, 0));
      expect(chatSpendCap.checkLimit(guestId).usage.requests).toBe(1);
    } finally {
      if (prevKey === undefined) {
        delete process.env.OPENROUTER_API_KEY;
      } else {
        process.env.OPENROUTER_API_KEY = prevKey;
      }
    }
  });
});
