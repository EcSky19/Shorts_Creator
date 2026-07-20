import {
  ContractValidationError,
  asRecord,
  expectArray,
  expectNumber,
  expectString,
} from "../contracts/validation";
import {
  ServiceError,
  ServiceResult,
  VoiceSynthesisRequest,
  VoiceTrack,
} from "../services";
import { VoiceSynthesisService } from "../services/voice-synthesis.service";
import { ProviderHttpSettings } from "./config";
import { HttpJsonClientDeps, HttpRequestFailure, postJsonWithRetry } from "./http/http-client";

const STAGE = "voice-synthesis";
const ENDPOINT_PATH = "/v1/voice/synthesize";
const PROVIDER_NAME = "http-voice-provider";

const validateVoiceRequest = (request: VoiceSynthesisRequest): void => {
  if (request.scriptId.trim().length === 0) {
    throw new ContractValidationError("VoiceSynthesisRequest.scriptId", "expected a non-empty string");
  }
  if (request.text.trim().length === 0) {
    throw new ContractValidationError("VoiceSynthesisRequest.text", "expected a non-empty string");
  }
  if (request.voiceId.trim().length === 0) {
    throw new ContractValidationError("VoiceSynthesisRequest.voiceId", "expected a non-empty string");
  }
};

const parseSegment = (value: unknown, index: number): VoiceTrack["segments"][number] => {
  const path = `VoiceTrack.segments[${index}]`;
  const obj = asRecord(value, path);
  const startSec = expectNumber(obj.startSec, `${path}.startSec`, { min: 0 });
  const endSec = expectNumber(obj.endSec, `${path}.endSec`, { min: 0 });
  if (endSec < startSec) {
    throw new ContractValidationError(`${path}.endSec`, "must be >= startSec");
  }
  return {
    text: expectString(obj.text, `${path}.text`, { nonEmpty: true }),
    startSec,
    endSec,
  };
};

const parseVoiceTrack = (value: unknown): VoiceTrack => {
  const obj = asRecord(value, "VoiceTrack");
  return {
    voiceTrackId: expectString(obj.voiceTrackId, "VoiceTrack.voiceTrackId", { nonEmpty: true }),
    provider: PROVIDER_NAME,
    audioUri: expectString(obj.audioUri, "VoiceTrack.audioUri", { nonEmpty: true }),
    durationSec: expectNumber(obj.durationSec, "VoiceTrack.durationSec", { min: 0.1 }),
    sampleRate: expectNumber(obj.sampleRate, "VoiceTrack.sampleRate", { integer: true, min: 8_000 }),
    segments: expectArray(obj.segments, "VoiceTrack.segments", parseSegment),
  };
};

const toServiceError = (error: HttpRequestFailure): ServiceError => ({
  stage: STAGE,
  code: `VOICE_PROVIDER_${error.code}`,
  message: error.message,
  retriable: error.retriable,
  details: error.details,
});

export class HttpVoiceSynthesisService implements VoiceSynthesisService {
  constructor(
    private readonly settings: ProviderHttpSettings,
    private readonly deps?: HttpJsonClientDeps,
  ) {}

  async synthesize(request: VoiceSynthesisRequest): Promise<ServiceResult<VoiceTrack>> {
    try {
      validateVoiceRequest(request);
    } catch (error) {
      return {
        ok: false,
        error: {
          stage: STAGE,
          code: "INVALID_VOICE_REQUEST",
          message: error instanceof Error ? error.message : "Invalid voice synthesis request.",
          retriable: false,
        },
      };
    }

    const result = await postJsonWithRetry({
      settings: this.settings,
      path: ENDPOINT_PATH,
      body: request,
      validate: parseVoiceTrack,
      deps: this.deps,
    });

    if (!result.ok) {
      return { ok: false, error: toServiceError(result.error) };
    }
    return { ok: true, value: result.value };
  }
}
