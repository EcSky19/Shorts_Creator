import { describe, expect, it, vi } from "vitest";
import { HttpRenderingAdapter } from "../src/providers/render-provider.http";
import { HttpScriptGenerationService } from "../src/providers/script-provider.http";
import { HttpVoiceSynthesisService } from "../src/providers/voice-provider.http";
import { RenderManifest, VideoRequest, VoiceSynthesisRequest } from "../src/services";

const createScriptRequest = (): VideoRequest => ({
  prompt: "5 editing tricks for better retention",
  platform: "shorts",
  durationSec: 35,
  brandPresetId: "brand-1",
  audience: "content creators",
  tone: "educational",
  assets: [],
});

const createVoiceRequest = (): VoiceSynthesisRequest => ({
  scriptId: "script-1",
  text: "Hook. Body. Call to action.",
  voiceId: "voice-1",
  targetDurationSec: 30,
});

const createRenderManifest = (): RenderManifest => ({
  request: createScriptRequest(),
  script: {
    scriptId: "script-1",
    provider: "mock-local",
    targetDurationSec: 35,
    fullText: "Hook. Body. CTA.",
    sections: [
      { label: "hook", text: "Hook." },
      { label: "body", text: "Body." },
      { label: "cta", text: "CTA." },
    ],
    wordCount: 3,
  },
  voice: {
    voiceTrackId: "voice-1",
    provider: "mock-local",
    audioUri: "mock://audio/voice-1.wav",
    durationSec: 35,
    sampleRate: 48000,
    segments: [{ text: "Hook.", startSec: 0, endSec: 5 }],
  },
  scenePlan: {
    scenePlanId: "scene-1",
    provider: "mock-local",
    scenes: [
      {
        sceneId: "scene-a",
        startSec: 0,
        endSec: 5,
        visualPrompt: "camera pan",
        voiceText: "Hook.",
      },
    ],
    durationSec: 35,
  },
  captions: {
    captionTrackId: "caption-1",
    provider: "mock-local",
    cues: [{ cueId: "cue-1", startSec: 0, endSec: 5, text: "Hook." }],
  },
  music: {
    musicTrackId: "music-1",
    provider: "mock-local",
    sourceUri: "mock://music/source.wav",
    normalizedUri: "mock://music/normalized.wav",
    targetLufs: -14,
    durationSec: 35,
  },
});

describe("HTTP provider clients", () => {
  it("returns script output for successful provider response", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          scriptId: "script-200",
          targetDurationSec: 35,
          fullText: "Hook. Body. CTA.",
          sections: [
            { label: "hook", text: "Hook." },
            { label: "body", text: "Body." },
            { label: "cta", text: "CTA." },
          ],
          wordCount: 3,
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const service = new HttpScriptGenerationService(
      { baseUrl: "https://script.example.com", apiKey: "k-script", timeoutMs: 500, retryCount: 0 },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.generate(createScriptRequest());

    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://script.example.com/v1/scripts/generate");
  });

  it("maps invalid voice response to explicit validation error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          voiceTrackId: "voice-200",
          audioUri: "https://voice.example.com/a.wav",
          durationSec: 12,
          sampleRate: 48000,
          segments: "bad",
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const service = new HttpVoiceSynthesisService(
      { baseUrl: "https://voice.example.com", apiKey: "k-voice", timeoutMs: 500, retryCount: 0 },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await service.synthesize(createVoiceRequest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("VOICE_PROVIDER_INVALID_RESPONSE");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("retries render provider timeout and succeeds on next attempt", async () => {
    const timeoutError = new Error("timed out");
    timeoutError.name = "AbortError";
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(timeoutError)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            renderId: "render-1",
            videoUri: "https://render.example.com/render-1.mp4",
            width: 1080,
            height: 1920,
            durationSec: 35,
            fps: 30,
          }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch;

    const adapter = new HttpRenderingAdapter(
      { baseUrl: "https://render.example.com", apiKey: "k-render", timeoutMs: 100, retryCount: 1 },
      { fetchImpl, sleep: async () => undefined },
    );

    const result = await adapter.render(createRenderManifest());

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
  });
});

