import {
  ScenePlan,
  ScenePlanItem,
  ServiceResult,
  VideoRequest,
  VoiceTrack,
} from "./contracts";
import { deterministicId } from "./utils";

export interface ScenePlanningService {
  plan(request: VideoRequest, voice: VoiceTrack): ServiceResult<ScenePlan>;
}

export class MockScenePlanningService implements ScenePlanningService {
  plan(request: VideoRequest, voice: VoiceTrack): ServiceResult<ScenePlan> {
    if (voice.segments.length === 0) {
      return {
        ok: false,
        error: {
          stage: "scene-planning",
          code: "NO_VOICE_SEGMENTS",
          message: "Cannot create scenes without voice segments.",
          retriable: false,
        },
      };
    }

    const scenes: ScenePlanItem[] = voice.segments.map((segment, index) => {
      const asset = request.assets?.[index % Math.max(1, request.assets?.length ?? 1)];
      return {
        sceneId: deterministicId("scene", `${voice.voiceTrackId}:${index}`),
        startSec: segment.startSec,
        endSec: segment.endSec,
        visualPrompt: `Visual for: ${segment.text}`,
        sourceAssetUri: asset?.uri,
        voiceText: segment.text,
      };
    });

    const scenePlanId = deterministicId("sceneplan", voice.voiceTrackId);
    return {
      ok: true,
      value: {
        scenePlanId,
        provider: "mock-local",
        scenes,
        durationSec: voice.durationSec,
      },
    };
  }
}
