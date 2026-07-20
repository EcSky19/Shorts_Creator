import { describe, expect, it } from "vitest";
import { QualityGateService } from "../src/quality";
import { RenderManifest, RenderedVideo } from "../src/services";

const buildManifest = (overrides?: Partial<RenderManifest>): RenderManifest => ({
  request: {
    prompt: "Build healthier coding habits",
    platform: "shorts",
    durationSec: 35,
    brandPresetId: "brand-default",
    audience: "engineers",
    tone: "educational",
    assets: [],
  },
  script: {
    scriptId: "script-1",
    provider: "mock-local",
    targetDurationSec: 35,
    fullText: "Build healthier coding habits with small daily improvements.",
    sections: [
      { label: "hook", text: "Hook" },
      { label: "body", text: "Body" },
      { label: "cta", text: "CTA" },
    ],
    wordCount: 10,
  },
  voice: {
    voiceTrackId: "voice-1",
    provider: "mock-local",
    audioUri: "mock://audio/voice-1.wav",
    durationSec: 35,
    sampleRate: 48000,
    segments: [{ text: "segment", startSec: 0, endSec: 35 }],
  },
  scenePlan: {
    scenePlanId: "scene-1",
    provider: "mock-local",
    durationSec: 35,
    scenes: [
      {
        sceneId: "scene-a",
        startSec: 0,
        endSec: 20,
        visualPrompt: "Scene A",
        voiceText: "Scene A voice",
      },
      {
        sceneId: "scene-b",
        startSec: 20,
        endSec: 35,
        visualPrompt: "Scene B",
        voiceText: "Scene B voice",
      },
    ],
  },
  captions: {
    captionTrackId: "captions-1",
    provider: "mock-local",
    cues: [
      { cueId: "cue-1", startSec: 0, endSec: 15, text: "Cue 1" },
      { cueId: "cue-2", startSec: 15, endSec: 35, text: "Cue 2" },
    ],
  },
  music: {
    musicTrackId: "music-1",
    provider: "mock-local",
    sourceUri: "mock://music/source.mp3",
    normalizedUri: "mock://music/normalized.mp3",
    targetLufs: -14,
    durationSec: 35,
  },
  ...overrides,
});

const buildRenderedVideo = (overrides?: Partial<RenderedVideo>): RenderedVideo => ({
  renderId: "render-1",
  provider: "mock-local",
  videoUri: "mock://render/render-1.mp4",
  width: 1080,
  height: 1920,
  durationSec: 35,
  fps: 30,
  ...overrides,
});

describe("QualityGateService", () => {
  it("passes for valid duration, captions, and safe text", () => {
    const qualityGate = new QualityGateService();

    const decision = qualityGate.evaluate(buildManifest(), buildRenderedVideo());

    expect(decision.passed).toBe(true);
    expect(decision.blockReasons).toEqual([]);
  });

  it("blocks durations below min and above max", () => {
    const qualityGate = new QualityGateService({ minDurationSec: 30, maxDurationSec: 45, blockedTerms: [] });

    const tooShort = qualityGate.evaluate(buildManifest(), buildRenderedVideo({ durationSec: 29.9 }));
    const tooLong = qualityGate.evaluate(buildManifest(), buildRenderedVideo({ durationSec: 45.1 }));

    expect(tooShort.blockReasons.map((r) => r.code)).toContain("DURATION_BELOW_MIN");
    expect(tooLong.blockReasons.map((r) => r.code)).toContain("DURATION_ABOVE_MAX");
  });

  it("blocks empty captions", () => {
    const qualityGate = new QualityGateService();
    const manifest = buildManifest({
      captions: {
        captionTrackId: "captions-empty",
        provider: "mock-local",
        cues: [],
      },
    });

    const decision = qualityGate.evaluate(manifest, buildRenderedVideo());

    expect(decision.passed).toBe(false);
    expect(decision.blockReasons.map((r) => r.code)).toContain("CAPTION_EMPTY");
  });

  it("blocks caption overlap and out-of-range timings", () => {
    const qualityGate = new QualityGateService();
    const manifest = buildManifest({
      captions: {
        captionTrackId: "captions-invalid",
        provider: "mock-local",
        cues: [
          { cueId: "cue-1", startSec: 0, endSec: 25, text: "Cue 1" },
          { cueId: "cue-2", startSec: 20, endSec: 36, text: "Cue 2" },
        ],
      },
    });

    const decision = qualityGate.evaluate(manifest, buildRenderedVideo({ durationSec: 35 }));
    const codes = decision.blockReasons.map((reason) => reason.code);

    expect(codes).toContain("CAPTION_NOT_MONOTONIC");
    expect(codes).toContain("CAPTION_OVERLAP");
    expect(codes).toContain("CAPTION_OUTSIDE_VIDEO_RANGE");
  });

  it("blocks unsafe content using case-insensitive term matching", () => {
    const qualityGate = new QualityGateService({ minDurationSec: 30, maxDurationSec: 45, blockedTerms: ["Extremist"] });
    const manifest = buildManifest({
      request: {
        ...buildManifest().request,
        prompt: "This contains extremist content",
      },
    });

    const decision = qualityGate.evaluate(manifest, buildRenderedVideo());

    expect(decision.passed).toBe(false);
    expect(decision.blockReasons.map((r) => r.code)).toContain("UNSAFE_CONTENT");
  });
});
