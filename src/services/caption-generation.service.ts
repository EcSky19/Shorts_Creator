import {
  CaptionCue,
  CaptionTrack,
  ScenePlan,
  ServiceResult,
  VoiceTrack,
} from "./contracts";
import { deterministicId } from "./utils";

export interface CaptionGenerationService {
  generate(voice: VoiceTrack, scenePlan: ScenePlan): ServiceResult<CaptionTrack>;
}

export class MockCaptionGenerationService implements CaptionGenerationService {
  generate(voice: VoiceTrack, scenePlan: ScenePlan): ServiceResult<CaptionTrack> {
    if (voice.segments.length === 0) {
      return {
        ok: false,
        error: {
          stage: "caption-generation",
          code: "NO_VOICE_SEGMENTS",
          message: "Cannot generate captions without voice segments.",
          retriable: false,
        },
      };
    }

    if (scenePlan.scenes.length === 0) {
      return {
        ok: false,
        error: {
          stage: "caption-generation",
          code: "NO_SCENES",
          message: "Cannot generate captions without a scene plan.",
          retriable: false,
        },
      };
    }

    const cues: CaptionCue[] = voice.segments.map((segment, index) => ({
      cueId: deterministicId("cue", `${voice.voiceTrackId}:${index}`),
      startSec: segment.startSec,
      endSec: segment.endSec,
      text: segment.text,
    }));

    return {
      ok: true,
      value: {
        captionTrackId: deterministicId("caption", scenePlan.scenePlanId),
        provider: "mock-local",
        cues,
      },
    };
  }
}
