import { QualityGateDecision, QualityBlockReason } from "../quality";
import { RenderManifest, RenderedVideo, VideoRequest } from "../services";

export type PipelineStage =
  | "script"
  | "voice"
  | "scenes"
  | "captions"
  | "music"
  | "render"
  | "quality-gate";

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

export interface OrchestratorJobInput {
  jobId: string;
  idempotencyKey: string;
  request: VideoRequest;
  voiceId?: string;
}

export interface OrchestratorSuccess {
  ok: true;
  jobId: string;
  idempotencyKey: string;
  manifest: RenderManifest;
  renderedVideo: RenderedVideo;
  qualityDecision: QualityGateDecision;
  stageAttempts: Record<PipelineStage, number>;
  completedAt: string;
}

export interface OrchestratorFailure {
  ok: false;
  jobId: string;
  idempotencyKey: string;
  stage: PipelineStage;
  errorCode: string;
  message: string;
  retriable: boolean;
  stageAttempts: Record<PipelineStage, number>;
  blockReasons?: QualityBlockReason[];
  details?: Record<string, unknown>;
}

export type OrchestratorResult = OrchestratorSuccess | OrchestratorFailure;

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 100,
  maxDelayMs: 2_000,
  backoffMultiplier: 2,
};
