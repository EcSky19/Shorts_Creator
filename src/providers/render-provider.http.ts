import {
  asRecord,
  expectNumber,
  expectString,
} from "../contracts/validation";
import {
  RenderManifest,
  RenderedVideo,
  ServiceError,
  ServiceResult,
} from "../services";
import { RenderingAdapter } from "../services/rendering.adapter";
import { ProviderHttpSettings } from "./config";
import { HttpJsonClientDeps, HttpRequestFailure, postJsonWithRetry } from "./http/http-client";

const STAGE = "rendering";
const ENDPOINT_PATH = "/v1/render";
const PROVIDER_NAME = "http-render-provider";

const validateRenderManifest = (manifest: RenderManifest): void => {
  if (manifest.script.fullText.trim().length === 0) {
    throw new Error("RenderManifest.script.fullText must be non-empty.");
  }
  if (manifest.scenePlan.scenes.length === 0) {
    throw new Error("RenderManifest.scenePlan.scenes must contain at least one scene.");
  }
  if (manifest.captions.cues.length === 0) {
    throw new Error("RenderManifest.captions.cues must contain at least one caption cue.");
  }
};

const parseRenderedVideo = (value: unknown): RenderedVideo => {
  const obj = asRecord(value, "RenderedVideo");
  return {
    renderId: expectString(obj.renderId, "RenderedVideo.renderId", { nonEmpty: true }),
    provider: PROVIDER_NAME,
    videoUri: expectString(obj.videoUri, "RenderedVideo.videoUri", { nonEmpty: true }),
    width: expectNumber(obj.width, "RenderedVideo.width", { integer: true, min: 1 }),
    height: expectNumber(obj.height, "RenderedVideo.height", { integer: true, min: 1 }),
    durationSec: expectNumber(obj.durationSec, "RenderedVideo.durationSec", { min: 0.1 }),
    fps: expectNumber(obj.fps, "RenderedVideo.fps", { min: 1, max: 240 }),
  };
};

const toServiceError = (error: HttpRequestFailure): ServiceError => ({
  stage: STAGE,
  code: `RENDER_PROVIDER_${error.code}`,
  message: error.message,
  retriable: error.retriable,
  details: error.details,
});

export class HttpRenderingAdapter implements RenderingAdapter {
  constructor(
    private readonly settings: ProviderHttpSettings,
    private readonly deps?: HttpJsonClientDeps,
  ) {}

  async render(manifest: RenderManifest): Promise<ServiceResult<RenderedVideo>> {
    try {
      validateRenderManifest(manifest);
    } catch (error) {
      return {
        ok: false,
        error: {
          stage: STAGE,
          code: "INVALID_RENDER_REQUEST",
          message: error instanceof Error ? error.message : "Invalid render manifest.",
          retriable: false,
        },
      };
    }

    const result = await postJsonWithRetry({
      settings: this.settings,
      path: ENDPOINT_PATH,
      body: manifest,
      validate: parseRenderedVideo,
      deps: this.deps,
    });

    if (!result.ok) {
      return { ok: false, error: toServiceError(result.error) };
    }
    return { ok: true, value: result.value };
  }
}
