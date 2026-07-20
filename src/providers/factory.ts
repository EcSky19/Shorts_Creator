import {
  MockRenderingAdapter,
  MockScriptGenerationService,
  MockVoiceSynthesisService,
  ServiceExecutionResult,
  ServiceResult,
  VideoRequest,
  VoiceSynthesisRequest,
  RenderManifest,
  RenderedVideo,
  GeneratedScript,
  VoiceTrack,
} from "../services";
import { RenderingAdapter } from "../services/rendering.adapter";
import { FfmpegRenderingAdapter } from "./render-provider.ffmpeg";
import { GeminiStorytellerScriptGenerationService } from "./script-provider.gemini";
import { ScriptGenerationService } from "../services/script-generation.service";
import { VoiceSynthesisService } from "../services/voice-synthesis.service";
import { HttpRenderingAdapter } from "./render-provider.http";
import { HttpScriptGenerationService } from "./script-provider.http";
import { loadProviderRuntimeConfig, ProviderRuntimeConfig } from "./config";
import { HttpVoiceSynthesisService } from "./voice-provider.http";

export interface ProviderStageServices {
  scriptGenerationService: ScriptGenerationService;
  voiceSynthesisService: VoiceSynthesisService;
  renderingAdapter: RenderingAdapter;
}

const applyFallback = async <T>(
  runPrimary: () => ServiceExecutionResult<T>,
  runFallback: () => ServiceExecutionResult<T>,
): Promise<ServiceResult<T>> => {
  const primaryResult = await runPrimary();
  if (primaryResult.ok || !primaryResult.error.retriable) {
    return primaryResult;
  }

  const fallbackResult = await runFallback();
  if (fallbackResult.ok) {
    return fallbackResult;
  }

  return {
    ok: false,
    error: {
      ...primaryResult.error,
      details: {
        ...primaryResult.error.details,
        fallbackErrorCode: fallbackResult.error.code,
      },
    },
  };
};

const createHttpStageServices = (config: ProviderRuntimeConfig): ProviderStageServices => ({
  scriptGenerationService: new HttpScriptGenerationService(config.script),
  voiceSynthesisService: new HttpVoiceSynthesisService(config.voice),
  renderingAdapter: new HttpRenderingAdapter(config.render),
});

const createMockStageServices = (): ProviderStageServices => ({
  scriptGenerationService: new MockScriptGenerationService(),
  voiceSynthesisService: new MockVoiceSynthesisService(),
  renderingAdapter: new MockRenderingAdapter(),
});

const createLocalFfmpegStageServices = (config: ProviderRuntimeConfig): ProviderStageServices => ({
  scriptGenerationService: new MockScriptGenerationService(),
  voiceSynthesisService: new MockVoiceSynthesisService(),
  renderingAdapter: new FfmpegRenderingAdapter(config.localFfmpeg),
});

const createCreatorStackStageServices = (config: ProviderRuntimeConfig): ProviderStageServices => ({
  scriptGenerationService: new GeminiStorytellerScriptGenerationService(config.geminiScript),
  voiceSynthesisService: new MockVoiceSynthesisService(),
  renderingAdapter: new FfmpegRenderingAdapter(config.localFfmpeg),
});

const withControlledFallback = (
  primary: ProviderStageServices,
  fallback: ProviderStageServices,
): ProviderStageServices => ({
  scriptGenerationService: {
    generate: (request: VideoRequest): Promise<ServiceResult<GeneratedScript>> =>
      applyFallback(
        () => primary.scriptGenerationService.generate(request),
        () => fallback.scriptGenerationService.generate(request),
      ),
  },
  voiceSynthesisService: {
    synthesize: (request: VoiceSynthesisRequest): Promise<ServiceResult<VoiceTrack>> =>
      applyFallback(
        () => primary.voiceSynthesisService.synthesize(request),
        () => fallback.voiceSynthesisService.synthesize(request),
      ),
  },
  renderingAdapter: {
    render: (manifest: RenderManifest): Promise<ServiceResult<RenderedVideo>> =>
      applyFallback(
        () => primary.renderingAdapter.render(manifest),
        () => fallback.renderingAdapter.render(manifest),
      ),
  },
});

export const createProviderStageServices = (
  config: ProviderRuntimeConfig = loadProviderRuntimeConfig(),
): ProviderStageServices => {
  if (config.mode === "mock") {
    return createMockStageServices();
  }
  if (config.mode === "local-ffmpeg") {
    return createLocalFfmpegStageServices(config);
  }
  if (config.mode === "creator-stack") {
    const creatorStack = createCreatorStackStageServices(config);
    if (!config.allowMockFallback) {
      return creatorStack;
    }
    return withControlledFallback(creatorStack, createMockStageServices());
  }

  const production = createHttpStageServices(config);
  if (!config.allowMockFallback) {
    return production;
  }

  return withControlledFallback(production, createMockStageServices());
};
