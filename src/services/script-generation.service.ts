import {
  GeneratedScript,
  ServiceExecutionResult,
  ServiceResult,
  VideoRequest,
} from "./contracts";
import { deterministicId, normalizeWhitespace } from "./utils";

export interface ScriptGenerationService {
  generate(request: VideoRequest): ServiceExecutionResult<GeneratedScript>;
}

const MIN_DURATION_SEC = 15;
const MAX_DURATION_SEC = 90;

export class MockScriptGenerationService implements ScriptGenerationService {
  generate(request: VideoRequest): ServiceResult<GeneratedScript> {
    const prompt = normalizeWhitespace(request.prompt);
    if (!prompt) {
      return {
        ok: false,
        error: {
          stage: "script-generation",
          code: "EMPTY_PROMPT",
          message: "Prompt is required for script generation.",
          retriable: false,
        },
      };
    }

    if (request.durationSec < MIN_DURATION_SEC || request.durationSec > MAX_DURATION_SEC) {
      return {
        ok: false,
        error: {
          stage: "script-generation",
          code: "DURATION_OUT_OF_RANGE",
          message: `Requested duration ${request.durationSec}s is outside supported range ${MIN_DURATION_SEC}-${MAX_DURATION_SEC}s.`,
          retriable: false,
          details: { durationSec: request.durationSec },
        },
      };
    }

    const hook = `Stop scrolling: ${prompt}.`;
    const body = `Here is the core idea for ${request.audience}: ${prompt}. Keep it ${request.tone} and practical.`;
    const cta = "Follow for more short, actionable videos.";
    const fullText = `${hook} ${body} ${cta}`;
    const scriptId = deterministicId("script", `${request.brandPresetId}:${prompt}:${request.durationSec}`);

    return {
      ok: true,
      value: {
        scriptId,
        provider: "mock-local",
        targetDurationSec: request.durationSec,
        fullText,
        sections: [
          { label: "hook", text: hook },
          { label: "body", text: body },
          { label: "cta", text: cta },
        ],
        wordCount: fullText.split(/\s+/).length,
      },
    };
  }
}
