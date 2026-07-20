import { describe, expect, it } from "vitest";
import { QualityGateService } from "../src/quality";
import {
  MockCaptionGenerationService,
  MockMusicSelectionService,
  MockRenderingAdapter,
  MockScenePlanningService,
  MockScriptGenerationService,
  MockVoiceSynthesisService,
  GeneratedScript,
  ScriptGenerationService,
  ServiceResult,
  VideoRequest,
} from "../src/services";
import { InMemoryIdempotencyStore, PipelineOrchestrator } from "../src/orchestrator";

const buildRequest = (): VideoRequest => ({
  prompt: "3 practical onboarding tips for new engineers",
  platform: "shorts",
  durationSec: 45,
  brandPresetId: "brand-default",
  audience: "new developers",
  tone: "educational",
  assets: [],
});

describe("PipelineOrchestrator", () => {
  it("runs the linear MVP pipeline end-to-end", async () => {
    const orchestrator = new PipelineOrchestrator({
      scriptGenerationService: new MockScriptGenerationService(),
      voiceSynthesisService: new MockVoiceSynthesisService(),
      scenePlanningService: new MockScenePlanningService(),
      captionGenerationService: new MockCaptionGenerationService(),
      musicSelectionService: new MockMusicSelectionService(),
      renderingAdapter: new MockRenderingAdapter(),
      qualityGateService: new QualityGateService(),
    });

    const result = await orchestrator.runJob({
      jobId: "job-1",
      idempotencyKey: "idem-1",
      request: buildRequest(),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.qualityDecision.passed).toBe(true);
      expect(result.stageAttempts.script).toBe(1);
      expect(result.stageAttempts["quality-gate"]).toBe(1);
    }
  });

  it("retries retriable stage errors", async () => {
    class FlakyScriptService implements ScriptGenerationService {
      private attempts = 0;
      private readonly fallback = new MockScriptGenerationService();

      generate(request: VideoRequest): ServiceResult<GeneratedScript> {
        this.attempts += 1;
        if (this.attempts === 1) {
          return {
            ok: false,
            error: {
              stage: "script-generation",
              code: "TRANSIENT_UPSTREAM_FAILURE",
              message: "temporary failure",
              retriable: true,
            },
          };
        }
        return this.fallback.generate(request);
      }
    }

    const orchestrator = new PipelineOrchestrator({
      scriptGenerationService: new FlakyScriptService(),
      voiceSynthesisService: new MockVoiceSynthesisService(),
      scenePlanningService: new MockScenePlanningService(),
      captionGenerationService: new MockCaptionGenerationService(),
      musicSelectionService: new MockMusicSelectionService(),
      renderingAdapter: new MockRenderingAdapter(),
      qualityGateService: new QualityGateService(),
      retryPolicy: {
        maxAttempts: 3,
        baseDelayMs: 1,
        maxDelayMs: 5,
        backoffMultiplier: 2,
      },
    });

    const result = await orchestrator.runJob({
      jobId: "job-2",
      idempotencyKey: "idem-2",
      request: buildRequest(),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stageAttempts.script).toBe(2);
    }
  });

  it("returns cached result for same idempotency key", async () => {
    const idempotencyStore = new InMemoryIdempotencyStore();
    const orchestrator = new PipelineOrchestrator({
      scriptGenerationService: new MockScriptGenerationService(),
      voiceSynthesisService: new MockVoiceSynthesisService(),
      scenePlanningService: new MockScenePlanningService(),
      captionGenerationService: new MockCaptionGenerationService(),
      musicSelectionService: new MockMusicSelectionService(),
      renderingAdapter: new MockRenderingAdapter(),
      qualityGateService: new QualityGateService(),
      idempotencyStore,
    });

    const first = await orchestrator.runJob({
      jobId: "job-3",
      idempotencyKey: "idem-3",
      request: buildRequest(),
    });
    const second = await orchestrator.runJob({
      jobId: "job-4",
      idempotencyKey: "idem-3",
      request: buildRequest(),
    });

    expect(first).toEqual(second);
  });

  it("passes quality gate for 30s request with short script text", async () => {
    class ShortScriptService implements ScriptGenerationService {
      generate(request: VideoRequest): ServiceResult<GeneratedScript> {
        return {
          ok: true,
          value: {
            scriptId: "short-script",
            provider: "mock-local",
            targetDurationSec: request.durationSec,
            fullText: "Quick tip.",
            sections: [
              { label: "hook", text: "Quick tip." },
              { label: "body", text: "Quick tip." },
              { label: "cta", text: "Quick tip." },
            ],
            wordCount: 2,
          },
        };
      }
    }

    const orchestrator = new PipelineOrchestrator({
      scriptGenerationService: new ShortScriptService(),
      voiceSynthesisService: new MockVoiceSynthesisService(),
      scenePlanningService: new MockScenePlanningService(),
      captionGenerationService: new MockCaptionGenerationService(),
      musicSelectionService: new MockMusicSelectionService(),
      renderingAdapter: new MockRenderingAdapter(),
      qualityGateService: new QualityGateService(),
    });

    const result = await orchestrator.runJob({
      jobId: "job-5",
      idempotencyKey: "idem-5",
      request: { ...buildRequest(), durationSec: 30 },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.renderedVideo.durationSec).toBeGreaterThanOrEqual(30);
      expect(result.qualityDecision.passed).toBe(true);
    }
  });
});
