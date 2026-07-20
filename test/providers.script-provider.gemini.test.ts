import { describe, expect, it, vi } from "vitest";
import { GeminiStorytellerScriptGenerationService } from "../src/providers/script-provider.gemini";
import { VideoRequest } from "../src/services";

const createScriptRequest = (): VideoRequest => ({
  prompt: "how to tell better creator stories",
  platform: "shorts",
  durationSec: 35,
  brandPresetId: "brand-1",
  audience: "new creators",
  tone: "storytime",
  assets: [],
});

describe("Gemini storyteller script provider", () => {
  it("returns generated hook/body/cta sections for successful Gemini response", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ hook: "Hook line.", body: "Body line.", cta: "CTA line." }) }],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    const service = new GeminiStorytellerScriptGenerationService(
      {
        apiKey: "g-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://generativelanguage.googleapis.com",
        timeoutMs: 500,
        retryCount: 0,
      },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.generate(createScriptRequest());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.provider).toBe("gemini-storyteller-provider");
      expect(result.value.sections.map((section) => section.label)).toEqual(["hook", "body", "cta"]);
      expect(result.value.sections.map((section) => section.text)).toEqual(["Hook line.", "Body line.", "CTA line."]);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      "/v1beta/models/gemini-2.5-flash:generateContent?key=g-key",
    );
  });

  it("maps Gemini HTTP errors to script provider error code", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 }),
    ) as unknown as typeof fetch;
    const service = new GeminiStorytellerScriptGenerationService(
      {
        apiKey: "g-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://generativelanguage.googleapis.com",
        timeoutMs: 500,
        retryCount: 0,
      },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.generate(createScriptRequest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SCRIPT_PROVIDER_RATE_LIMITED");
      expect(result.error.retriable).toBe(true);
    }
  });

  it("maps invalid Gemini response shape to non-retriable validation error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const service = new GeminiStorytellerScriptGenerationService(
      {
        apiKey: "g-key",
        model: "gemini-2.5-flash",
        baseUrl: "https://generativelanguage.googleapis.com",
        timeoutMs: 500,
        retryCount: 0,
      },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.generate(createScriptRequest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SCRIPT_PROVIDER_INVALID_RESPONSE");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("falls back to next candidate model when first model is unavailable", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ hook: "Hook line.", body: "Body line.", cta: "CTA line." }) }],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch;

    const service = new GeminiStorytellerScriptGenerationService(
      {
        apiKey: "g-key",
        model: "gemini-2.5-flash",
        modelCandidates: ["gemini-2.5-flash-lite", "gemini-2.5-flash"],
        baseUrl: "https://generativelanguage.googleapis.com",
        timeoutMs: 500,
        retryCount: 0,
      },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.generate(createScriptRequest());

    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("/v1beta/models/gemini-2.5-flash-lite:generateContent");
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("/v1beta/models/gemini-2.5-flash:generateContent");
  });

  it("returns attempted models and last provider code when all candidates fail", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 }),
    ).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "still not found" } }), { status: 404 }),
    ) as unknown as typeof fetch;

    const service = new GeminiStorytellerScriptGenerationService(
      {
        apiKey: "g-key",
        model: "gemini-2.5-flash",
        modelCandidates: ["gemini-2.5-flash-lite", "gemini-2.5-pro-exp"],
        baseUrl: "https://generativelanguage.googleapis.com",
        timeoutMs: 500,
        retryCount: 0,
      },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.generate(createScriptRequest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SCRIPT_PROVIDER_REQUEST_REJECTED");
      expect(result.error.details).toMatchObject({
        attemptedModels: ["gemini-2.5-flash-lite", "gemini-2.5-pro-exp"],
        lastProviderErrorCode: "REQUEST_REJECTED",
      });
    }
  });
});
