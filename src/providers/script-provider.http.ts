import {
  ContractValidationError,
  asRecord,
  expectArray,
  expectNumber,
  expectOneOf,
  expectString,
} from "../contracts/validation";
import {
  GeneratedScript,
  ServiceError,
  ServiceResult,
  VideoRequest,
} from "../services";
import { ScriptGenerationService } from "../services/script-generation.service";
import { ProviderHttpSettings } from "./config";
import { HttpJsonClientDeps, HttpRequestFailure, postJsonWithRetry } from "./http/http-client";

const STAGE = "script-generation";
const ENDPOINT_PATH = "/v1/scripts/generate";
const PROVIDER_NAME = "http-script-provider";

const validateGenerateScriptRequest = (request: VideoRequest): void => {
  if (request.prompt.trim().length === 0) {
    throw new ContractValidationError("VideoRequest.prompt", "expected a non-empty string");
  }
  if (request.durationSec < 1) {
    throw new ContractValidationError("VideoRequest.durationSec", "expected value >= 1");
  }
};

const parseScriptSection = (value: unknown, index: number): GeneratedScript["sections"][number] => {
  const path = `GeneratedScript.sections[${index}]`;
  const obj = asRecord(value, path);
  return {
    label: expectOneOf(obj.label, ["hook", "body", "cta"], `${path}.label`),
    text: expectString(obj.text, `${path}.text`, { nonEmpty: true }),
  };
};

const parseGeneratedScript = (value: unknown): GeneratedScript => {
  const obj = asRecord(value, "GeneratedScript");
  return {
    scriptId: expectString(obj.scriptId, "GeneratedScript.scriptId", { nonEmpty: true }),
    provider: PROVIDER_NAME,
    targetDurationSec: expectNumber(obj.targetDurationSec, "GeneratedScript.targetDurationSec", { min: 1 }),
    fullText: expectString(obj.fullText, "GeneratedScript.fullText", { nonEmpty: true }),
    sections: expectArray(obj.sections, "GeneratedScript.sections", parseScriptSection),
    wordCount: expectNumber(obj.wordCount, "GeneratedScript.wordCount", { integer: true, min: 1 }),
  };
};

const toServiceError = (error: HttpRequestFailure): ServiceError => ({
  stage: STAGE,
  code: `SCRIPT_PROVIDER_${error.code}`,
  message: error.message,
  retriable: error.retriable,
  details: error.details,
});

export class HttpScriptGenerationService implements ScriptGenerationService {
  constructor(
    private readonly settings: ProviderHttpSettings,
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

    const result = await postJsonWithRetry({
      settings: this.settings,
      path: ENDPOINT_PATH,
      body: request,
      validate: parseGeneratedScript,
      deps: this.deps,
    });

    if (!result.ok) {
      return { ok: false, error: toServiceError(result.error) };
    }
    return { ok: true, value: result.value };
  }
}
