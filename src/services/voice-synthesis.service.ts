import {
  ServiceExecutionResult,
  ServiceResult,
  SpeechSegment,
  VoiceSynthesisRequest,
  VoiceTrack,
} from "./contracts";
import { deterministicId, splitSentences } from "./utils";

export interface VoiceSynthesisService {
  synthesize(request: VoiceSynthesisRequest): ServiceExecutionResult<VoiceTrack>;
}

const DEFAULT_SAMPLE_RATE = 48000;
const WORDS_PER_SEC = 2.6;
const MIN_SEGMENT_DURATION_SEC = 0.01;
const roundSeconds = (seconds: number): number => Number(seconds.toFixed(2));

export class MockVoiceSynthesisService implements VoiceSynthesisService {
  synthesize(request: VoiceSynthesisRequest): ServiceResult<VoiceTrack> {
    if (!request.text.trim()) {
      return {
        ok: false,
        error: {
          stage: "voice-synthesis",
          code: "EMPTY_SCRIPT",
          message: "Script text is required for voice synthesis.",
          retriable: false,
        },
      };
    }

    const sentences = splitSentences(request.text);
    if (sentences.length === 0) {
      return {
        ok: false,
        error: {
          stage: "voice-synthesis",
          code: "NO_SPEAKABLE_CONTENT",
          message: "Script did not contain speakable content.",
          retriable: false,
        },
      };
    }

    const words = request.text.trim().split(/\s+/).length;
    const estimatedDuration = Math.max(5, roundSeconds(words / WORDS_PER_SEC));
    const durationSec = roundSeconds(Math.max(request.targetDurationSec, estimatedDuration));

    const segments = this.buildSegments(sentences, durationSec);
    const voiceTrackId = deterministicId("voice", `${request.scriptId}:${request.voiceId}:${durationSec}`);

    return {
      ok: true,
      value: {
        voiceTrackId,
        provider: "mock-local",
        audioUri: `mock://audio/${voiceTrackId}.wav`,
        durationSec,
        sampleRate: DEFAULT_SAMPLE_RATE,
        segments,
      },
    };
  }

  private buildSegments(sentences: string[], durationSec: number): SpeechSegment[] {
    const totalChars = sentences.reduce((sum, sentence) => sum + sentence.length, 0);
    let cursor = 0;
    return sentences.map((sentence, index) => {
      const weight = sentence.length / Math.max(1, totalChars);
      const startSec = roundSeconds(cursor);
      const remainingSegments = sentences.length - index - 1;
      const maxEndSec = Math.max(startSec + MIN_SEGMENT_DURATION_SEC, durationSec - remainingSegments * MIN_SEGMENT_DURATION_SEC);
      const weightedEndSec = roundSeconds(cursor + durationSec * weight);
      const provisionalEndSec = Math.max(startSec + MIN_SEGMENT_DURATION_SEC, weightedEndSec);
      const endSec = index === sentences.length - 1 ? roundSeconds(durationSec) : Math.min(maxEndSec, provisionalEndSec);
      cursor = endSec;
      return { text: sentence, startSec, endSec };
    });
  }
}
