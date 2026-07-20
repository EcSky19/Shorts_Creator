import { describe, expect, it } from "vitest";
import { MockVoiceSynthesisService } from "../src/services/voice-synthesis.service";

describe("MockVoiceSynthesisService", () => {
  it("does not undershoot target duration for short scripts", () => {
    const service = new MockVoiceSynthesisService();
    const result = service.synthesize({
      scriptId: "script-short",
      text: "Quick tip.",
      voiceId: "voice-a",
      targetDurationSec: 30,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.durationSec).toBeGreaterThanOrEqual(30);
    }
  });

  it("keeps segments monotonic and bounded by total duration", () => {
    const service = new MockVoiceSynthesisService();
    const result = service.synthesize({
      scriptId: "script-segments",
      text: "A. B. C. D.",
      voiceId: "voice-a",
      targetDurationSec: 30,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const { segments, durationSec } = result.value;
      expect(segments[0]?.startSec).toBe(0);
      expect(segments[segments.length - 1]?.endSec).toBe(durationSec);

      let previousEnd = 0;
      for (const segment of segments) {
        expect(segment.startSec).toBeGreaterThanOrEqual(previousEnd);
        expect(segment.endSec).toBeGreaterThan(segment.startSec);
        expect(segment.endSec).toBeLessThanOrEqual(durationSec);
        previousEnd = segment.endSec;
      }
    }
  });
});
