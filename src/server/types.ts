import { OrchestratorFailure, OrchestratorSuccess } from "../orchestrator";
import { EngagementOptimizationResult, ScoredEngagementVariant } from "../engagement";
import { Platform, Tone, VideoAsset, VideoRequest } from "../services";
import { PlatformCredentialConfig, PublishError, PublishPlatform, PublishRequest, PublishStatus } from "../publish";

export type VideoStatus = "completed" | "failed";

export interface GenerateVideoRequestPayload {
  jobId?: string;
  idempotencyKey?: string;
  voiceId?: string;
  request: VideoRequestPayload;
}

export interface VideoRequestPayload {
  prompt: string;
  platform: Platform;
  durationSec: number;
  brandPresetId: string;
  audience: string;
  tone: Tone;
  assets?: VideoAsset[];
}

export interface EditableVideoFields {
  scriptText: string;
  title: string;
  postCaption: string;
  hashtags: string[];
  captionText: string;
}

export interface UpdateVideoRequestPayload {
  scriptText?: string;
  title?: string;
  postCaption?: string;
  hashtags?: string[];
  captionText?: string;
}

export interface VideoRecord extends EditableVideoFields {
  id: string;
  jobId: string;
  idempotencyKey: string;
  status: VideoStatus;
  renderedVideoUri: string | null;
  narrationScriptUri: string | null;
  narrationScriptPath: string | null;
  createdAt: string;
  updatedAt: string;
  request: VideoRequest;
  pipeline:
    | { ok: true; result: OrchestratorSuccess }
    | { ok: false; result: OrchestratorFailure };
  engagement: EngagementOptimizationResult;
  selectedEngagementVariant: ScoredEngagementVariant;
}

export interface ListVideosFilters {
  platform?: Platform;
  status?: VideoStatus;
  search?: string;
}

export interface VideoListItem {
  id: string;
  status: VideoStatus;
  renderedVideoUri: string | null;
  narrationScriptUri: string | null;
  narrationScriptPath: string | null;
  platform: Platform;
  title: string;
  postCaption: string;
  hashtags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ListVideosResponse {
  items: VideoListItem[];
  total: number;
}

export interface VideoResponse {
  video: VideoRecord;
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    path?: string;
    details?: Record<string, unknown>;
  };
}

export interface PublishVideoRequestPayload {
  platform: PublishPlatform;
  caption?: string;
  title?: string;
  hashtags?: string[];
  scheduledAt?: string;
  metadata?: Record<string, unknown>;
}

export interface PublishRecord {
  id: string;
  videoId: string;
  platform: PublishPlatform;
  status: PublishStatus;
  request: PublishRequest;
  credentials: Pick<PlatformCredentialConfig, "platform" | "apiBaseUrl">;
  externalPublishId?: string;
  publishedUrl?: string;
  rawStatus?: string;
  error?: PublishError;
  createdAt: string;
  updatedAt: string;
}

export interface PublishHistoryResponse {
  items: PublishRecord[];
  total: number;
}
