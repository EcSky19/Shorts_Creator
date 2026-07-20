import { RenderManifest, RenderedVideo, ServiceExecutionResult, ServiceResult } from "./contracts";
import { deterministicId } from "./utils";

export interface RenderingAdapter {
  render(manifest: RenderManifest): ServiceExecutionResult<RenderedVideo>;
}

const PLATFORM_DIMENSIONS: Record<RenderManifest["request"]["platform"], [number, number]> = {
  tiktok: [1080, 1920],
  reels: [1080, 1920],
  shorts: [1080, 1920],
};

export class MockRenderingAdapter implements RenderingAdapter {
  render(manifest: RenderManifest): ServiceResult<RenderedVideo> {
    if (!manifest.scenePlan.scenes.length) {
      return {
        ok: false,
        error: {
          stage: "rendering",
          code: "EMPTY_SCENE_PLAN",
          message: "Render manifest must contain at least one scene.",
          retriable: false,
        },
      };
    }

    if (!manifest.captions.cues.length) {
      return {
        ok: false,
        error: {
          stage: "rendering",
          code: "MISSING_CAPTIONS",
          message: "Render manifest must contain captions.",
          retriable: false,
        },
      };
    }

    const renderId = deterministicId(
      "render",
      `${manifest.request.brandPresetId}:${manifest.request.prompt}:${manifest.voice.voiceTrackId}`,
    );
    const [width, height] = PLATFORM_DIMENSIONS[manifest.request.platform];
    const durationSec = Number(manifest.voice.durationSec.toFixed(2));

    return {
      ok: true,
      value: {
        renderId,
        provider: "mock-local",
        videoUri: `mock://render/${renderId}.mp4`,
        width,
        height,
        durationSec,
        fps: 30,
      },
    };
  }
}
