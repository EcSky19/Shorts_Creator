import {
  ContractValidationError,
  asRecord,
  expectArray,
  expectOneOf,
  expectString,
} from "../contracts/validation";
import { GeneratedScript, ServiceResult, VideoRequest } from "../services";
import { ScriptGenerationService } from "../services/script-generation.service";
import { deterministicId, normalizeWhitespace } from "../services/utils";
import { GeminiScriptProviderSettings } from "./config";
import { HttpJsonClientDeps } from "./http/http-client";

const STAGE = "script-generation";
const PROVIDER_NAME = "gemini-storyteller-provider";

interface GeminiRequestFailure {
  code: string;
  message: string;
  retriable: boolean;
  details?: Record<string, unknown>;
}

type GeminiRequestResult<T> = { ok: true; value: T } | { ok: false; error: GeminiRequestFailure };

const defaultSleep = async (durationMs: number): Promise<void> => {
  if (durationMs <= 0) {
    return;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });
};

const isAbortError = (error: unknown): boolean => error instanceof Error && error.name === "AbortError";

const toRetryDelay = (attempt: number): number => Math.min(250, Math.max(0, 25 * attempt));

const mapHttpFailure = (status: number, body: string): GeminiRequestFailure => {
  const bodySnippet = body.trim().slice(0, 250);

  if (status === 401 || status === 403) {
    return {
      code: "AUTHENTICATION_FAILED",
      message: `Gemini rejected credentials with HTTP ${status}.`,
      retriable: false,
      details: { status, body: bodySnippet },
    };
  }

  if (status === 429) {
    return {
      code: "RATE_LIMITED",
      message: "Gemini rate-limited the request.",
      retriable: true,
      details: { status, body: bodySnippet },
    };
  }

  if (status >= 500) {
    return {
      code: "UPSTREAM_ERROR",
      message: `Gemini returned HTTP ${status}.`,
      retriable: true,
      details: { status, body: bodySnippet },
    };
  }

  return {
    code: "REQUEST_REJECTED",
    message: `Gemini returned HTTP ${status}.`,
    retriable: false,
    details: { status, body: bodySnippet },
  };
};

const validateGenerateScriptRequest = (request: VideoRequest): void => {
  if (request.prompt.trim().length === 0) {
    throw new ContractValidationError("VideoRequest.prompt", "expected a non-empty string");
  }
  if (request.durationSec < 1) {
    throw new ContractValidationError("VideoRequest.durationSec", "expected value >= 1");
  }
};

const parseScriptOutput = (value: unknown): { hook: string; body: string; cta: string } => {
  const obj = asRecord(value, "GeminiStoryScript");
  const hook = expectString(obj.hook, "GeminiStoryScript.hook", { nonEmpty: true });
  const body = expectString(obj.body, "GeminiStoryScript.body", { nonEmpty: true });
  const cta = expectString(obj.cta, "GeminiStoryScript.cta", { nonEmpty: true });
  return { hook: normalizeWhitespace(hook), body: normalizeWhitespace(body), cta: normalizeWhitespace(cta) };
};

const parseCandidateText = (value: unknown): string => {
  const root = asRecord(value, "GeminiGenerateContentResponse");
  const candidates = expectArray(root.candidates, "GeminiGenerateContentResponse.candidates", (item) =>
    asRecord(item, "GeminiGenerateContentResponse.candidates[]"),
  );
  const first = candidates[0];
  if (!first) {
    throw new ContractValidationError("GeminiGenerateContentResponse.candidates", "expected at least one candidate");
  }
  const content = asRecord(first.content, "GeminiGenerateContentResponse.candidates[0].content");
  const parts = expectArray(content.parts, "GeminiGenerateContentResponse.candidates[0].content.parts", (item) =>
    asRecord(item, "GeminiGenerateContentResponse.candidates[0].content.parts[]"),
  );
  const firstPart = parts[0];
  if (!firstPart) {
    throw new ContractValidationError(
      "GeminiGenerateContentResponse.candidates[0].content.parts",
      "expected at least one part",
    );
  }
  return expectString(firstPart.text, "GeminiGenerateContentResponse.candidates[0].content.parts[0].text", {
    nonEmpty: true,
  });
};

const parseScriptSection = (value: unknown, index: number): GeneratedScript["sections"][number] => {
  const path = `GeneratedScript.sections[${index}]`;
  const obj = asRecord(value, path);
  return {
    label: expectOneOf(obj.label, ["hook", "body", "cta"], `${path}.label`),
    text: expectString(obj.text, `${path}.text`, { nonEmpty: true }),
  };
};

const parseGeneratedScript = (value: unknown, request: VideoRequest): GeneratedScript => {
  const candidateText = parseCandidateText(value);
  let output: unknown;
  try {
    output = JSON.parse(candidateText);
  } catch {
    throw new ContractValidationError("GeminiStoryScript", "candidate text was not valid JSON");
  }
  const parsed = parseScriptOutput(output);
  const sections = [
    { label: "hook", text: parsed.hook },
    { label: "body", text: parsed.body },
    { label: "cta", text: parsed.cta },
  ].map((section, index) => parseScriptSection(section, index));
  const fullText = normalizeWhitespace(`${parsed.hook} ${parsed.body} ${parsed.cta}`);

  return {
    scriptId: deterministicId("script", `${request.brandPresetId}:${request.prompt}:${fullText}`),
    provider: PROVIDER_NAME,
    targetDurationSec: request.durationSec,
    fullText,
    sections,
    wordCount: fullText.split(/\s+/).length,
  };
};

const toModelCandidates = (settings: GeminiScriptProviderSettings): string[] => {
  if (settings.modelCandidates && settings.modelCandidates.length > 0) {
    return settings.modelCandidates;
  }
  return [settings.model];
};

const isModelUnavailableFailure = (failure: GeminiRequestFailure): boolean => {
  if (failure.code !== "REQUEST_REJECTED") {
    return false;
  }
  const status = typeof failure.details?.status === "number" ? failure.details.status : undefined;
  if (status === 404) {
    return true;
  }
  const body = typeof failure.details?.body === "string" ? failure.details.body.toLowerCase() : "";
  return (
    body.includes("model") &&
    (body.includes("not found") || body.includes("not supported") || body.includes("unavailable"))
  );
};

const withAggregateFailureDetails = (
  details: Record<string, unknown> | undefined,
  attemptedModels: string[],
  lastProviderErrorCode: string,
): Record<string, unknown> => ({
  ...(details ?? {}),
  attemptedModels,
  lastProviderErrorCode,
});

const createPrompt = (request: VideoRequest): string =>
  [
    "Write a short-form video script in three sections.",
    `Topic: ${normalizeWhitespace(request.prompt)}.`,
    `Audience: ${request.audience}.`,
    `Tone: ${request.tone}.`,
    `Platform: ${request.platform}.`,
    `Duration target: ${request.durationSec} seconds.`,
    "Respond with JSON only, no markdown and no prose.",
    'JSON schema: {"hook":"string","body":"string","cta":"string"}',
  ].join("\n");

const requestGeminiScript = async (
  settings: GeminiScriptProviderSettings,
  modelName: string,
  request: VideoRequest,
  deps?: HttpJsonClientDeps,
): Promise<GeminiRequestResult<GeneratedScript>> => {
  const fetchImpl = deps?.fetchImpl ?? globalThis.fetch;
  const sleep = deps?.sleep ?? defaultSleep;
  const model = encodeURIComponent(modelName);
  const endpoint = new URL(`/v1beta/models/${model}:generateContent`, `${settings.baseUrl}/`);
  endpoint.searchParams.set("key", settings.apiKey);

  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: createPrompt(request) }] }],
    generationConfig: {
      temperature: 0.8,
      responseMimeType: "application/json",
    },
  });

  let failure: GeminiRequestFailure | undefined;
  const maxAttempts = settings.retryCount + 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    failure = undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body,
        signal: controller.signal,
      });
      const responseBody = await response.text();
      if (!response.ok) {
        failure = mapHttpFailure(response.status, responseBody);
      } else {
        let parsed: unknown;
        try {
          parsed = responseBody.length > 0 ? JSON.parse(responseBody) : {};
        } catch {
          failure = {
            code: "INVALID_JSON",
            message: "Gemini response was not valid JSON.",
            retriable: false,
            details: { status: response.status, body: responseBody.slice(0, 250) },
          };
        }

        if (failure?.code !== "INVALID_JSON") {
          try {
            return { ok: true, value: parseGeneratedScript(parsed, request) };
          } catch (error) {
            failure = {
              code: "INVALID_RESPONSE",
              message: error instanceof Error ? error.message : "Gemini response failed validation.",
              retriable: false,
              details: { status: response.status },
            };
          }
        }
      }
    } catch (error) {
      failure = isAbortError(error)
        ? {
            code: "TIMEOUT",
            message: `Gemini request timed out after ${settings.timeoutMs}ms.`,
            retriable: true,
            details: { timeoutMs: settings.timeoutMs },
          }
        : {
            code: "NETWORK_ERROR",
            message: error instanceof Error ? error.message : "Gemini network request failed.",
            retriable: true,
          };
    } finally {
      clearTimeout(timeout);
    }

    if (!failure?.retriable || attempt === maxAttempts) {
      break;
    }
    await sleep(toRetryDelay(attempt));
  }

  return {
    ok: false,
    error: failure ?? {
      code: "UNKNOWN_PROVIDER_ERROR",
      message: "Gemini request failed with an unknown error.",
      retriable: true,
    },
  };
};

export class GeminiStorytellerScriptGenerationService implements ScriptGenerationService {
  constructor(
    private readonly settings: GeminiScriptProviderSettings,
    private readonly deps?: HttpJsonClientDeps,
  ) {}

  async generate(request: VideoRequest): Promise<ServiceResult<GeneratedScript>> {
    try {
      validateGenerateScriptRequest(request);
    } catch (error) {
      return {
        ok: false,
        error: {
          stage: STAGE,
          code: "INVALID_SCRIPT_REQUEST",
          message: error instanceof Error ? error.message : "Invalid script generation request.",
          retriable: false,
        },
      };
    }

    const candidates = toModelCandidates(this.settings);
    const attemptedModels: string[] = [];
    let result: GeminiRequestResult<GeneratedScript> | undefined;

    for (let index = 0; index < candidates.length; index += 1) {
      const model = candidates[index];
      if (!model) {
        continue;
      }
      attemptedModels.push(model);
      result = await requestGeminiScript(this.settings, model, request, this.deps);
      if (result.ok) {
        break;
      }
      const hasNextCandidate = index < candidates.length - 1;
      if (!hasNextCandidate || !isModelUnavailableFailure(result.error)) {
        break;
      }
    }

    if (!result || !result.ok) {
      const failure = result?.error ?? {
        code: "UNKNOWN_PROVIDER_ERROR",
        message: "Gemini request failed with an unknown error.",
        retriable: true,
      };
      return {
        ok: false,
        error: {
          stage: STAGE,
          code: `SCRIPT_PROVIDER_${failure.code}`,
          message: failure.message,
          retriable: failure.retriable,
          details: withAggregateFailureDetails(failure.details, attemptedModels, failure.code),
        },
      };
    }
    return { ok: true, value: result.value };
  }
}
