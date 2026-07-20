import { Platform, VideoAsset, VideoRequest } from "../services";
import { ApiValidationError } from "./errors";
import {
  GenerateVideoRequestPayload,
  ListVideosFilters,
  PublishVideoRequestPayload,
  UpdateVideoRequestPayload,
  VideoRequestPayload,
  VideoStatus,
} from "./types";

type JsonRecord = Record<string, unknown>;

const asRecord = (value: unknown, path: string): JsonRecord => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiValidationError(path, "expected an object");
  }
  return value as JsonRecord;
};

const expectString = (value: unknown, path: string, nonEmpty = true): string => {
  if (typeof value !== "string") {
    throw new ApiValidationError(path, "expected a string");
  }
  if (nonEmpty && value.trim().length === 0) {
    throw new ApiValidationError(path, "expected a non-empty string");
  }
  return value.trim();
};

const expectNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || Number.isNaN(value)) {
    throw new ApiValidationError(path, "expected a finite number");
  }
  if (!Number.isInteger(value)) {
    throw new ApiValidationError(path, "expected an integer");
  }
  return value;
};

const expectOneOf = <T extends string>(value: unknown, choices: readonly T[], path: string): T => {
  if (typeof value !== "string" || !choices.includes(value as T)) {
    throw new ApiValidationError(path, `expected one of: ${choices.join(", ")}`);
  }
  return value as T;
};

const parseVideoAsset = (value: unknown, path: string): VideoAsset => {
  const obj = asRecord(value, path);
  return {
    type: expectOneOf(obj.type, ["image", "video"], `${path}.type`),
    uri: expectString(obj.uri, `${path}.uri`),
  };
};

const parseVideoRequest = (value: unknown, path: string): VideoRequestPayload => {
  const obj = asRecord(value, path);
  const assetsRaw = obj.assets;
  const assets: VideoAsset[] =
    assetsRaw === undefined
      ? []
      : Array.isArray(assetsRaw)
        ? assetsRaw.map((asset, index) => parseVideoAsset(asset, `${path}.assets[${index}]`))
        : (() => {
            throw new ApiValidationError(`${path}.assets`, "expected an array");
          })();

  const durationSec = expectNumber(obj.durationSec, `${path}.durationSec`);
  if (durationSec < 1 || durationSec > 600) {
    throw new ApiValidationError(`${path}.durationSec`, "expected value in range 1..600");
  }

  return {
    prompt: expectString(obj.prompt, `${path}.prompt`),
    platform: expectOneOf(obj.platform, ["tiktok", "reels", "shorts"], `${path}.platform`),
    durationSec,
    brandPresetId: expectString(obj.brandPresetId, `${path}.brandPresetId`),
    audience: expectString(obj.audience, `${path}.audience`),
    tone: expectOneOf(obj.tone, ["educational", "promo", "storytime", "ugc"], `${path}.tone`),
    assets,
  };
};

export const parseGenerateVideoRequest = (value: unknown): GenerateVideoRequestPayload => {
  const obj = asRecord(value, "GenerateVideoRequest");
  const payload: GenerateVideoRequestPayload = {
    request: parseVideoRequest(obj.request, "GenerateVideoRequest.request"),
  };

  if (obj.jobId !== undefined) {
    payload.jobId = expectString(obj.jobId, "GenerateVideoRequest.jobId");
  }
  if (obj.idempotencyKey !== undefined) {
    payload.idempotencyKey = expectString(obj.idempotencyKey, "GenerateVideoRequest.idempotencyKey");
  }
  if (obj.voiceId !== undefined) {
    payload.voiceId = expectString(obj.voiceId, "GenerateVideoRequest.voiceId");
  }
  return payload;
};

const parseHashtags = (value: unknown, path: string): string[] => {
  if (!Array.isArray(value)) {
    throw new ApiValidationError(path, "expected an array");
  }
  return value.map((item, index) => expectString(item, `${path}[${index}]`));
};

export const parseUpdateVideoRequest = (value: unknown): UpdateVideoRequestPayload => {
  const obj = asRecord(value, "UpdateVideoRequest");
  const payload: UpdateVideoRequestPayload = {};

  if (obj.scriptText !== undefined) {
    payload.scriptText = expectString(obj.scriptText, "UpdateVideoRequest.scriptText");
  }
  if (obj.title !== undefined) {
    payload.title = expectString(obj.title, "UpdateVideoRequest.title");
  }
  if (obj.postCaption !== undefined) {
    payload.postCaption = expectString(obj.postCaption, "UpdateVideoRequest.postCaption");
  }
  if (obj.hashtags !== undefined) {
    payload.hashtags = parseHashtags(obj.hashtags, "UpdateVideoRequest.hashtags");
  }
  if (obj.captionText !== undefined) {
    payload.captionText = expectString(obj.captionText, "UpdateVideoRequest.captionText");
  }

  if (Object.keys(payload).length === 0) {
    throw new ApiValidationError("UpdateVideoRequest", "at least one editable field is required");
  }

  return payload;
};

export const parseListVideoFilters = (query: URLSearchParams): ListVideosFilters => {
  const filters: ListVideosFilters = {};
  const platform = query.get("platform");
  const status = query.get("status");
  const search = query.get("q");

  if (platform !== null) {
    filters.platform = expectOneOf(platform, ["tiktok", "reels", "shorts"] as const, "query.platform");
  }
  if (status !== null) {
    filters.status = expectOneOf(status, ["completed", "failed"] as const, "query.status");
  }
  if (search !== null) {
    const normalized = search.trim();
    if (normalized.length === 0) {
      throw new ApiValidationError("query.q", "expected a non-empty string");
    }
    filters.search = normalized.toLowerCase();
  }

  return filters;
};

const asOptionalRecord = (value: unknown, path: string): Record<string, unknown> | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiValidationError(path, "expected an object");
  }
  return value as Record<string, unknown>;
};

export const parsePublishVideoRequest = (value: unknown): PublishVideoRequestPayload => {
  const obj = asRecord(value, "PublishVideoRequest");
  const payload: PublishVideoRequestPayload = {
    platform: expectOneOf(obj.platform, ["tiktok", "youtube", "instagram"], "PublishVideoRequest.platform"),
  };

  if (obj.caption !== undefined) {
    payload.caption = expectString(obj.caption, "PublishVideoRequest.caption");
  }
  if (obj.title !== undefined) {
    payload.title = expectString(obj.title, "PublishVideoRequest.title");
  }
  if (obj.hashtags !== undefined) {
    payload.hashtags = parseHashtags(obj.hashtags, "PublishVideoRequest.hashtags");
  }
  if (obj.scheduledAt !== undefined) {
    payload.scheduledAt = expectString(obj.scheduledAt, "PublishVideoRequest.scheduledAt");
  }

  payload.metadata = asOptionalRecord(obj.metadata, "PublishVideoRequest.metadata");
  return payload;
};

export const toVideoRequest = (value: VideoRequestPayload): VideoRequest => value;

export const isPlatformMatch = (value: Platform, expected?: Platform): boolean =>
  expected === undefined || value === expected;

export const isStatusMatch = (value: VideoStatus, expected?: VideoStatus): boolean =>
  expected === undefined || value === expected;
