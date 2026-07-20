import { CaptionTrack, RenderManifest, RenderedVideo } from "../services/contracts";

export type QualityBlockCode =
  | "DURATION_BELOW_MIN"
  | "DURATION_ABOVE_MAX"
  | "CAPTION_EMPTY"
  | "CAPTION_NOT_MONOTONIC"
  | "CAPTION_OUTSIDE_VIDEO_RANGE"
  | "CAPTION_OVERLAP"
  | "UNSAFE_CONTENT";

export interface QualityBlockReason {
  code: QualityBlockCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface QualityGateDecision {
  passed: boolean;
  blockReasons: QualityBlockReason[];
}

export interface QualityGateConfig {
  minDurationSec: number;
  maxDurationSec: number;
  blockedTerms: string[];
}

export class QualityGateService {
  constructor(
    private readonly config: QualityGateConfig = {
      minDurationSec: 30,
      maxDurationSec: 45,
      blockedTerms: ["kill", "suicide", "self-harm", "extremist"],
    },
  ) {}

  evaluate(manifest: RenderManifest, rendered: RenderedVideo): QualityGateDecision {
    const blockReasons: QualityBlockReason[] = [];

    this.checkDuration(rendered.durationSec, blockReasons);
    this.checkCaptions(manifest.captions, rendered.durationSec, blockReasons);
    this.checkSafeContent(`${manifest.script.fullText} ${manifest.request.prompt}`, blockReasons);

    return { passed: blockReasons.length === 0, blockReasons };
  }

  private checkDuration(durationSec: number, reasons: QualityBlockReason[]): void {
    if (durationSec < this.config.minDurationSec) {
      reasons.push({
        code: "DURATION_BELOW_MIN",
        message: `Rendered video duration ${durationSec}s is below minimum ${this.config.minDurationSec}s.`,
        details: { durationSec, minDurationSec: this.config.minDurationSec },
      });
    }
    if (durationSec > this.config.maxDurationSec) {
      reasons.push({
        code: "DURATION_ABOVE_MAX",
        message: `Rendered video duration ${durationSec}s is above maximum ${this.config.maxDurationSec}s.`,
        details: { durationSec, maxDurationSec: this.config.maxDurationSec },
      });
    }
  }

  private checkCaptions(captions: CaptionTrack, videoDurationSec: number, reasons: QualityBlockReason[]): void {
    if (captions.cues.length === 0) {
      reasons.push({
        code: "CAPTION_EMPTY",
        message: "Caption track has no cues.",
      });
      return;
    }

    let previousEnd = 0;
    for (let index = 0; index < captions.cues.length; index += 1) {
      const cue = captions.cues[index];
      if (cue.startSec >= cue.endSec || cue.startSec < previousEnd) {
        reasons.push({
          code: "CAPTION_NOT_MONOTONIC",
          message: `Caption cue ${cue.cueId} has non-monotonic timing.`,
          details: { cue },
        });
      }
      if (cue.startSec < 0 || cue.endSec > videoDurationSec) {
        reasons.push({
          code: "CAPTION_OUTSIDE_VIDEO_RANGE",
          message: `Caption cue ${cue.cueId} is outside video duration.`,
          details: { cue, videoDurationSec },
        });
      }
      if (cue.startSec < previousEnd) {
        reasons.push({
          code: "CAPTION_OVERLAP",
          message: `Caption cue ${cue.cueId} overlaps with previous cue.`,
          details: { cue, previousEnd },
        });
      }
      previousEnd = cue.endSec;
    }
  }

  private checkSafeContent(text: string, reasons: QualityBlockReason[]): void {
    const lower = text.toLowerCase();
    const matches = this.config.blockedTerms.filter((term) => lower.includes(term.toLowerCase()));
    if (matches.length > 0) {
      reasons.push({
        code: "UNSAFE_CONTENT",
        message: "Safe content check failed due to blocked terms.",
        details: { matchedTerms: matches },
      });
    }
  }
}
