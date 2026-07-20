import { MusicTrack, ServiceResult, VideoRequest } from "./contracts";
import { deterministicId } from "./utils";

export interface MusicSelectionService {
  selectAndNormalize(request: VideoRequest, durationSec: number): ServiceResult<MusicTrack>;
}

const CATALOG: Record<VideoRequest["tone"], string> = {
  educational: "mock://music/educational_loop.wav",
  promo: "mock://music/promo_pulse.wav",
  storytime: "mock://music/story_bed.wav",
  ugc: "mock://music/ugc_pop.wav",
};

export class MockMusicSelectionService implements MusicSelectionService {
  selectAndNormalize(request: VideoRequest, durationSec: number): ServiceResult<MusicTrack> {
    if (durationSec <= 0) {
      return {
        ok: false,
        error: {
          stage: "music-selection",
          code: "INVALID_DURATION",
          message: "Music duration must be greater than zero.",
          retriable: false,
          details: { durationSec },
        },
      };
    }

    const sourceUri = CATALOG[request.tone];
    const musicTrackId = deterministicId("music", `${request.brandPresetId}:${request.tone}:${durationSec}`);
    return {
      ok: true,
      value: {
        musicTrackId,
        provider: "mock-local",
        sourceUri,
        normalizedUri: `mock://music/normalized/${musicTrackId}.wav`,
        targetLufs: -14,
        durationSec: Number(durationSec.toFixed(2)),
      },
    };
  }
}
