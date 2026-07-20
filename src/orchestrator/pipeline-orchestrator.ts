import { QualityGateService } from "../quality";
import { createProviderStageServices } from "../providers";
import {
  CaptionGenerationService,
  MockCaptionGenerationService,
  MockMusicSelectionService,
  MockRenderingAdapter,
  MockScenePlanningService,
  MockScriptGenerationService,
  MockVoiceSynthesisService,
  MusicSelectionService,
  RenderManifest,
  RenderingAdapter,
  ScenePlanningService,
  ScriptGenerationService,
  VideoRequest,
  VoiceSynthesisService,
} from "../services";
import { IdempotencyStore, InMemoryIdempotencyStore } from "./idempotency-store";
import { executeWithRetry } from "./retry-policy";
import {
  DEFAULT_RETRY_POLICY,
  OrchestratorFailure,
  OrchestratorJobInput,
  OrchestratorResult,
  PipelineStage,
  RetryPolicy,
} from "./types";

const DEFAULT_VOICE_ID = "default-voice";

export class OrchestrationError extends Error {
  constructor(
    public readonly stage: PipelineStage,
    public readonly errorCode: string,
    message: string,
    public readonly retriable: boolean,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "OrchestrationError";
  }
}

export interface OrchestratorDependencies {
  scriptGenerationService: ScriptGenerationService;
  voiceSynthesisService: VoiceSynthesisService;
  scenePlanningService: ScenePlanningService;
  captionGenerationService: CaptionGenerationService;
  musicSelectionService: MusicSelectionService;
  renderingAdapter: RenderingAdapter;
  qualityGateService: QualityGateService;
  idempotencyStore?: IdempotencyStore;
  retryPolicy?: RetryPolicy;
}

const createStageAttempts = (): Record<PipelineStage, number> => ({
  script: 0,
  voice: 0,
  scenes: 0,
  captions: 0,
  music: 0,
  render: 0,
  "quality-gate": 0,
});

const serviceStageToPipelineStage: Record<
  "script-generation" | "voice-synthesis" | "scene-planning" | "caption-generation" | "music-selection" | "rendering",
  PipelineStage
> = {
  "script-generation": "script",
  "voice-synthesis": "voice",
  "scene-planning": "scenes",
  "caption-generation": "captions",
  "music-selection": "music",
  rendering: "render",
};

export class PipelineOrchestrator {
  private readonly idempotencyStore: IdempotencyStore;
  private readonly retryPolicy: RetryPolicy;

  constructor(private readonly deps: OrchestratorDependencies) {
    this.idempotencyStore = deps.idempotencyStore ?? new InMemoryIdempotencyStore();
    this.retryPolicy = deps.retryPolicy ?? DEFAULT_RETRY_POLICY;
  }

  async runJob(input: OrchestratorJobInput): Promise<OrchestratorResult> {
    const stageAttempts = createStageAttempts();
    const completed = this.idempotencyStore.getCompleted(input.idempotencyKey);
    if (completed) {
      return completed;
    }

    if (!this.idempotencyStore.tryStart(input.idempotencyKey, input.jobId)) {
      const inProgressJobId = this.idempotencyStore.getInProgressJobId(input.idempotencyKey);
      return this.createFailure({
        input,
        stage: "script",
        errorCode: "IDEMPOTENCY_KEY_IN_PROGRESS",
        message: `Idempotency key "${input.idempotencyKey}" is already being processed by job "${inProgressJobId}".`,
        retriable: true,
        stageAttempts,
        details: { inProgressJobId },
      });
    }

    try {
      const script = await this.runScriptStage(input.request, stageAttempts);
      const voice = await this.runVoiceStage(script.scriptId, script.fullText, script.targetDurationSec, input, stageAttempts);
      const scenePlan = await this.runScenesStage(input.request, voice, stageAttempts);
      const captions = await this.runCaptionsStage(voice, scenePlan, stageAttempts);
      const music = await this.runMusicStage(input.request, voice.durationSec, stageAttempts);
      const manifest = await this.runRenderManifestStage(input.request, script, voice, scenePlan, captions, music);
      const renderedVideo = await this.runRenderStage(manifest, stageAttempts);
      const qualityDecision = this.runQualityGateStage(manifest, renderedVideo, stageAttempts);

      if (!qualityDecision.passed) {
        const failure = this.createFailure({
          input,
          stage: "quality-gate",
          errorCode: "QUALITY_GATE_BLOCKED",
          message: "Quality gate blocked generated video.",
          retriable: false,
          stageAttempts,
          blockReasons: qualityDecision.blockReasons,
        });
        this.idempotencyStore.saveCompleted(input.idempotencyKey, failure);
        return failure;
      }

      const success: OrchestratorResult = {
        ok: true,
        jobId: input.jobId,
        idempotencyKey: input.idempotencyKey,
        manifest,
        renderedVideo,
        qualityDecision,
        stageAttempts,
        completedAt: new Date().toISOString(),
      };
      this.idempotencyStore.saveCompleted(input.idempotencyKey, success);
      return success;
    } catch (error) {
      const failure = this.toFailure(input, stageAttempts, error);
      this.idempotencyStore.saveCompleted(input.idempotencyKey, failure);
      return failure;
    } finally {
      this.idempotencyStore.finish(input.idempotencyKey);
    }
  }

  private async runScriptStage(request: VideoRequest, stageAttempts: Record<PipelineStage, number>) {
    return this.runServiceStage("script", stageAttempts, () => this.deps.scriptGenerationService.generate(request));
  }

  private async runVoiceStage(
    scriptId: string,
    text: string,
    targetDurationSec: number,
    input: OrchestratorJobInput,
    stageAttempts: Record<PipelineStage, number>,
  ) {
    return this.runServiceStage("voice", stageAttempts, () =>
      this.deps.voiceSynthesisService.synthesize({
        scriptId,
        text,
        voiceId: input.voiceId ?? DEFAULT_VOICE_ID,
        targetDurationSec,
      }),
    );
  }

  private async runScenesStage(
    request: VideoRequest,
    voice: Awaited<ReturnType<PipelineOrchestrator["runVoiceStage"]>>,
    stageAttempts: Record<PipelineStage, number>,
  ) {
    return this.runServiceStage("scenes", stageAttempts, () => this.deps.scenePlanningService.plan(request, voice));
  }

  private async runCaptionsStage(
    voice: Awaited<ReturnType<PipelineOrchestrator["runVoiceStage"]>>,
    scenePlan: Awaited<ReturnType<PipelineOrchestrator["runScenesStage"]>>,
    stageAttempts: Record<PipelineStage, number>,
  ) {
    return this.runServiceStage("captions", stageAttempts, () =>
      this.deps.captionGenerationService.generate(voice, scenePlan),
    );
  }

  private async runMusicStage(
    request: VideoRequest,
    durationSec: number,
    stageAttempts: Record<PipelineStage, number>,
  ) {
    return this.runServiceStage("music", stageAttempts, () =>
      this.deps.musicSelectionService.selectAndNormalize(request, durationSec),
    );
  }

  private async runRenderManifestStage(
    request: VideoRequest,
    script: Awaited<ReturnType<PipelineOrchestrator["runScriptStage"]>>,
    voice: Awaited<ReturnType<PipelineOrchestrator["runVoiceStage"]>>,
    scenePlan: Awaited<ReturnType<PipelineOrchestrator["runScenesStage"]>>,
    captions: Awaited<ReturnType<PipelineOrchestrator["runCaptionsStage"]>>,
    music: Awaited<ReturnType<PipelineOrchestrator["runMusicStage"]>>,
  ): Promise<RenderManifest> {
    return {
      request,
      script,
      voice,
      scenePlan,
      captions,
      music,
    };
  }

  private async runRenderStage(manifest: RenderManifest, stageAttempts: Record<PipelineStage, number>) {
    return this.runServiceStage("render", stageAttempts, () => this.deps.renderingAdapter.render(manifest));
  }

  private runQualityGateStage(
    manifest: RenderManifest,
    renderedVideo: Awaited<ReturnType<PipelineOrchestrator["runRenderStage"]>>,
    stageAttempts: Record<PipelineStage, number>,
  ) {
    stageAttempts["quality-gate"] = 1;
    return this.deps.qualityGateService.evaluate(manifest, renderedVideo);
  }

  private async runServiceStage<T>(
    stage: PipelineStage,
    stageAttempts: Record<PipelineStage, number>,
    operation: () =>
      | { ok: true; value: T }
      | { ok: false; error: { stage: string; code: string; message: string; retriable: boolean; details?: Record<string, unknown> } }
      | Promise<
          | { ok: true; value: T }
          | {
              ok: false;
              error: { stage: string; code: string; message: string; retriable: boolean; details?: Record<string, unknown> };
            }
        >,
  ): Promise<T> {
    const execution = await executeWithRetry({
      policy: this.retryPolicy,
      operation: async () => {
        const result = await operation();
        if (!result.ok) {
          const mapped = serviceStageToPipelineStage[result.error.stage as keyof typeof serviceStageToPipelineStage] ?? stage;
          throw new OrchestrationError(
            mapped,
            result.error.code,
            result.error.message,
            result.error.retriable,
            result.error.details,
          );
        }
        return result.value;
      },
      shouldRetry: (error) => error instanceof OrchestrationError && error.retriable,
    });

    stageAttempts[stage] = execution.attempts;
    return execution.value;
  }

  private toFailure(
    input: OrchestratorJobInput,
    stageAttempts: Record<PipelineStage, number>,
    error: unknown,
  ): OrchestratorFailure {
    if (error instanceof OrchestrationError) {
      return this.createFailure({
        input,
        stage: error.stage,
        errorCode: error.errorCode,
        message: error.message,
        retriable: error.retriable,
        stageAttempts,
        details: error.details,
      });
    }

    return this.createFailure({
      input,
      stage: "script",
      errorCode: "UNEXPECTED_ORCHESTRATION_ERROR",
      message: error instanceof Error ? error.message : "Unexpected orchestration failure.",
      retriable: true,
      stageAttempts,
      details: { error: error instanceof Error ? error.stack ?? error.message : String(error) },
    });
  }

  private createFailure(params: {
    input: OrchestratorJobInput;
    stage: PipelineStage;
    errorCode: string;
    message: string;
    retriable: boolean;
    stageAttempts: Record<PipelineStage, number>;
    blockReasons?: OrchestratorFailure["blockReasons"];
    details?: Record<string, unknown>;
  }): OrchestratorFailure {
    return {
      ok: false,
      jobId: params.input.jobId,
      idempotencyKey: params.input.idempotencyKey,
      stage: params.stage,
      errorCode: params.errorCode,
      message: params.message,
      retriable: params.retriable,
      stageAttempts: params.stageAttempts,
      blockReasons: params.blockReasons,
      details: params.details,
    };
  }
}

export const createDefaultPipelineOrchestrator = (): PipelineOrchestrator =>
  (() => {
    const providerStages = createProviderStageServices();
    return new PipelineOrchestrator({
      scriptGenerationService: providerStages.scriptGenerationService,
      voiceSynthesisService: providerStages.voiceSynthesisService,
      scenePlanningService: new MockScenePlanningService(),
      captionGenerationService: new MockCaptionGenerationService(),
      musicSelectionService: new MockMusicSelectionService(),
      renderingAdapter: providerStages.renderingAdapter,
      qualityGateService: new QualityGateService(),
    });
  })();
