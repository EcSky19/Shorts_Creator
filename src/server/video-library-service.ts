import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createDefaultPipelineOrchestrator, PipelineOrchestrator } from "../orchestrator";
import { optimizeEngagement } from "../engagement";
import { PlatformCredentialConfig, PublishPlatform, PublishService } from "../publish";
import { DurableRecord, DurableStorage } from "../storage";
import { ApiError } from "./errors";
import {
  EditableVideoFields,
  GenerateVideoRequestPayload,
  ListVideosFilters,
  ListVideosResponse,
  PublishHistoryResponse,
  PublishRecord,
  PublishVideoRequestPayload,
  UpdateVideoRequestPayload,
  VideoListItem,
  VideoRecord,
} from "./types";
import { isPlatformMatch, isStatusMatch, toVideoRequest } from "./validation";

const createDefaultEditableFields = (payload: GenerateVideoRequestPayload): EditableVideoFields => {
  const prompt = payload.request.prompt;
  const titleBase = prompt.length > 60 ? `${prompt.slice(0, 57)}...` : prompt;
  const hashtags = payload.request.prompt
    .split(/\s+/)
    .map((word) => word.replace(/[^\w]/g, "").toLowerCase())
    .filter((word) => word.length >= 4)
    .slice(0, 4)
    .map((word) => `#${word}`);

  return {
    scriptText: prompt,
    title: titleBase,
    postCaption: prompt,
    hashtags: hashtags.length > 0 ? hashtags : ["#shortvideo"],
    captionText: prompt,
  };
};

const createTextSearchBlob = (video: VideoRecord): string => {
  const fields = [
    video.request.prompt,
    video.title,
    video.postCaption,
    video.captionText,
    video.scriptText,
    ...video.hashtags,
  ];
  return fields.join(" ").toLowerCase();
};

const isFiniteHttpStatus = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 400 && value <= 599;

const getRenderedVideoUri = (video: Pick<VideoRecord, "pipeline">): string | null =>
  video.pipeline.ok ? video.pipeline.result.renderedVideo.videoUri : null;

type NarrationArtifactLocation = { narrationScriptUri: string | null; narrationScriptPath: string | null };
type LocalNarrationArtifactLocation = { narrationScriptUri: string; narrationScriptPath: string };

const deriveNarrationArtifactLocation = (
  renderedVideoUri: string | null,
): NarrationArtifactLocation => {
  if (!renderedVideoUri) {
    return { narrationScriptUri: null, narrationScriptPath: null };
  }

  try {
    const uri = new URL(renderedVideoUri);
    const normalizedPath = uri.pathname.endsWith(".mp4")
      ? `${uri.pathname.slice(0, -".mp4".length)}.narration.txt`
      : `${uri.pathname}.narration.txt`;
    uri.pathname = normalizedPath;
    return { narrationScriptUri: uri.toString(), narrationScriptPath: null };
  } catch {
    return { narrationScriptUri: null, narrationScriptPath: null };
  }
};

const deriveLocalNarrationArtifactLocation = (
  renderedVideoUri: string | null,
): LocalNarrationArtifactLocation | null => {
  if (!renderedVideoUri) {
    return null;
  }

  try {
    const uri = new URL(renderedVideoUri);
    if (uri.protocol !== "file:") {
      return null;
    }
    const renderedVideoPath = fileURLToPath(uri);
    const parsed = path.parse(renderedVideoPath);
    const narrationScriptPath = path.join(parsed.dir, `${parsed.name}.narration.txt`);
    const narrationScriptUri = pathToFileURL(narrationScriptPath).toString();
    return { narrationScriptUri, narrationScriptPath };
  } catch {
    return null;
  }
};

const withOutputArtifacts = (video: VideoRecord): VideoRecord => {
  const renderedVideoUri = video.renderedVideoUri ?? getRenderedVideoUri(video);
  const narrationFromRender =
    deriveLocalNarrationArtifactLocation(renderedVideoUri) ?? deriveNarrationArtifactLocation(renderedVideoUri);
  return {
    ...video,
    renderedVideoUri,
    narrationScriptUri: video.narrationScriptUri ?? narrationFromRender.narrationScriptUri,
    narrationScriptPath: video.narrationScriptPath ?? narrationFromRender.narrationScriptPath,
  };
};

const createNarrationScriptArtifact = async (
  renderedVideoUri: string | null,
  scriptText: string,
): Promise<NarrationArtifactLocation> => {
  const localArtifact = deriveLocalNarrationArtifactLocation(renderedVideoUri);
  if (!localArtifact) {
    return deriveNarrationArtifactLocation(renderedVideoUri);
  }

  try {
    await fs.mkdir(path.dirname(localArtifact.narrationScriptPath), { recursive: true });
    await fs.writeFile(localArtifact.narrationScriptPath, scriptText, "utf8");
    return localArtifact;
  } catch {
    return deriveNarrationArtifactLocation(renderedVideoUri);
  }
};

export interface VideoLibraryServiceOptions {
  orchestrator?: PipelineOrchestrator;
  storage?: DurableStorage;
  publishService?: PublishService;
  resolvePublishCredentials?: (platform: PublishPlatform) => PlatformCredentialConfig;
  now?: () => string;
}

export class VideoLibraryService {
  private readonly videosById = new Map<string, VideoRecord>();
  private readonly orderedIds: string[] = [];
  private readonly publishRecordsById = new Map<string, PublishRecord>();
  private readonly publishRecordIdsByVideoId = new Map<string, string[]>();
  private sequence = 0;
  private publishSequence = 0;
  private eventSequence = 0;
  private readonly orchestrator: PipelineOrchestrator;
  private readonly storage?: DurableStorage;
  private readonly publishService: PublishService;
  private readonly now: () => string;
  private readonly resolvePublishCredentials: (platform: PublishPlatform) => PlatformCredentialConfig;

  constructor(options: VideoLibraryServiceOptions = {}) {
    this.orchestrator = options.orchestrator ?? createDefaultPipelineOrchestrator();
    this.storage = options.storage;
    this.publishService = options.publishService ?? new PublishService();
    this.now = options.now ?? (() => new Date().toISOString());
    this.resolvePublishCredentials =
      options.resolvePublishCredentials ??
      ((platform) => {
        switch (platform) {
          case "tiktok":
            return {
              platform: "tiktok",
              accessToken: "mock-token",
              creatorId: "mock-creator-id",
            };
          case "youtube":
            return {
              platform: "youtube",
              accessToken: "mock-token",
              channelId: "mock-channel-id",
            };
          case "instagram":
            return {
              platform: "instagram",
              accessToken: "mock-token",
              igUserId: "mock-ig-user-id",
            };
        }
      });
    this.hydrateFromStorage();
  }

  private hydrateFromStorage(): void {
    if (!this.storage) {
      return;
    }

    const videos = this.storage.collections.videos.list() as unknown as VideoRecord[];
    for (const video of videos) {
      this.videosById.set(video.id, withOutputArtifacts(video));
    }

    this.orderedIds.push(
      ...videos
        .slice()
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map((video) => video.id),
    );

    const publishRecords = this.storage.collections.publishRecords.list() as unknown as PublishRecord[];
    for (const publishRecord of publishRecords) {
      this.publishRecordsById.set(publishRecord.id, publishRecord);
      const existing = this.publishRecordIdsByVideoId.get(publishRecord.videoId) ?? [];
      existing.push(publishRecord.id);
      this.publishRecordIdsByVideoId.set(publishRecord.videoId, existing);
    }

    this.sequence = this.computeMaxSequence(videos.map((video) => video.id), "video-");
    this.publishSequence = this.computeMaxSequence(publishRecords.map((publishRecord) => publishRecord.id), "publish-");
  }

  private computeMaxSequence(ids: string[], prefix: string): number {
    return ids.reduce((maxValue, id) => {
      if (!id.startsWith(prefix)) {
        return maxValue;
      }
      const parsed = Number.parseInt(id.slice(prefix.length), 10);
      return Number.isFinite(parsed) ? Math.max(maxValue, parsed) : maxValue;
    }, 0);
  }

  private async persistVideoRecord(video: VideoRecord): Promise<void> {
    if (!this.storage) {
      return;
    }
    await this.storage.collections.videos.upsert(video as unknown as DurableRecord);
  }

  private async persistJobRecord(jobRecord: DurableRecord): Promise<void> {
    if (!this.storage) {
      return;
    }
    await this.storage.collections.jobs.upsert(jobRecord);
  }

  private async persistPublishRecord(publishRecord: PublishRecord): Promise<void> {
    if (!this.storage) {
      return;
    }
    await this.storage.collections.publishRecords.upsert(publishRecord as unknown as DurableRecord);
  }

  private async persistEvent(type: string, payload: Record<string, unknown>): Promise<void> {
    if (!this.storage) {
      return;
    }
    this.eventSequence += 1;
    await this.storage.collections.events.upsert({
      id: `event-${this.eventSequence}-${Date.now()}`,
      type,
      ts: this.now(),
      payload,
    });
  }

  async generate(payload: GenerateVideoRequestPayload): Promise<VideoRecord> {
    this.sequence += 1;
    const id = `video-${this.sequence}`;
    const jobId = payload.jobId ?? `job-${this.sequence}`;
    const idempotencyKey = payload.idempotencyKey ?? `idem-${this.sequence}`;
    const request = toVideoRequest(payload.request);
    const startedAt = this.now();

    await this.persistJobRecord({
      id: jobId,
      videoId: id,
      idempotencyKey,
      status: "running",
      request,
      createdAt: startedAt,
      updatedAt: startedAt,
    });
    await this.persistEvent("generation.started", { videoId: id, jobId, idempotencyKey });

    const pipeline = await this.orchestrator.runJob({
      jobId,
      idempotencyKey,
      request,
      voiceId: payload.voiceId,
    });

    const defaults = createDefaultEditableFields(payload);
    const engagement = optimizeEngagement({
      topic: payload.request.prompt,
      platform: payload.request.platform,
      audience: payload.request.audience,
      tone: payload.request.tone,
    });
    const selectedVariant = engagement.selectedVariant;
    const now = this.now();

    const narrationScriptArtifact = pipeline.ok
      ? await createNarrationScriptArtifact(pipeline.renderedVideo.videoUri, pipeline.manifest.script.fullText)
      : { narrationScriptUri: null, narrationScriptPath: null };

    const record: VideoRecord = pipeline.ok
      ? {
          id,
          jobId,
          idempotencyKey,
          status: "completed",
          renderedVideoUri: pipeline.renderedVideo.videoUri,
          narrationScriptUri: narrationScriptArtifact.narrationScriptUri,
          narrationScriptPath: narrationScriptArtifact.narrationScriptPath,
          createdAt: startedAt,
          updatedAt: now,
          request,
          scriptText: pipeline.manifest.script.fullText,
          title: selectedVariant.title,
          postCaption: selectedVariant.caption,
          hashtags: selectedVariant.hashtags,
          captionText: pipeline.manifest.captions.cues.map((cue) => cue.text).join(" "),
          pipeline: { ok: true, result: pipeline },
          engagement,
          selectedEngagementVariant: selectedVariant,
        }
      : {
            id,
            jobId,
            idempotencyKey,
            status: "failed",
            renderedVideoUri: null,
            narrationScriptUri: null,
            narrationScriptPath: null,
            createdAt: startedAt,
            updatedAt: now,
            request,
            ...defaults,
            pipeline: { ok: false, result: pipeline },
            engagement,
            selectedEngagementVariant: selectedVariant,
          };

    this.videosById.set(id, record);
    this.orderedIds.unshift(id);

    await this.persistVideoRecord(record);
    await this.persistJobRecord({
      id: jobId,
      videoId: id,
      idempotencyKey,
      status: pipeline.ok ? "completed" : "failed",
      request,
      createdAt: startedAt,
      updatedAt: now,
      result: pipeline,
    });
    await this.persistEvent(pipeline.ok ? "generation.completed" : "generation.failed", {
      videoId: id,
      jobId,
      idempotencyKey,
      stage: pipeline.ok ? "completed" : pipeline.stage,
      errorCode: pipeline.ok ? undefined : pipeline.errorCode,
    });

    return record;
  }

  getById(id: string): VideoRecord {
    const video = this.videosById.get(id);
    if (!video) {
      throw new ApiError(404, "VIDEO_NOT_FOUND", `Video "${id}" was not found.`, "path.id");
    }
    return withOutputArtifacts(video);
  }

  list(filters: ListVideosFilters): ListVideosResponse {
    const items = this.orderedIds
      .map((id) => this.videosById.get(id))
      .filter((item): item is VideoRecord => item !== undefined)
      .filter((video) => isPlatformMatch(video.request.platform, filters.platform))
      .filter((video) => isStatusMatch(video.status, filters.status))
      .filter((video) => {
        if (!filters.search) {
          return true;
        }
        return createTextSearchBlob(video).includes(filters.search);
      })
      .map<VideoListItem>((video) => {
        const withArtifacts = withOutputArtifacts(video);
        return {
          id: withArtifacts.id,
          status: withArtifacts.status,
          renderedVideoUri: withArtifacts.renderedVideoUri,
          narrationScriptUri: withArtifacts.narrationScriptUri,
          narrationScriptPath: withArtifacts.narrationScriptPath,
          platform: withArtifacts.request.platform,
          title: withArtifacts.title,
          postCaption: withArtifacts.postCaption,
          hashtags: withArtifacts.hashtags,
          createdAt: withArtifacts.createdAt,
          updatedAt: withArtifacts.updatedAt,
        };
      });

    return { items, total: items.length };
  }

  async update(id: string, payload: UpdateVideoRequestPayload): Promise<VideoRecord> {
    const existing = this.getById(id);
    const updated: VideoRecord = {
      ...existing,
      ...payload,
      updatedAt: this.now(),
    };
    this.videosById.set(id, updated);
    await this.persistVideoRecord(updated);
    await this.persistEvent("video.updated", {
      videoId: id,
      fields: Object.keys(payload),
    });
    return updated;
  }

  async publish(videoId: string, payload: PublishVideoRequestPayload): Promise<PublishRecord> {
    const video = this.getById(videoId);
    if (!video.pipeline.ok) {
      throw new ApiError(
        409,
        "VIDEO_NOT_PUBLISHABLE",
        `Video "${videoId}" cannot be published because generation failed.`,
      );
    }

    const request = {
      platform: payload.platform,
      videoUri: video.pipeline.result.renderedVideo.videoUri,
      caption: payload.caption ?? video.postCaption,
      title: payload.title ?? video.title,
      hashtags: payload.hashtags ?? video.hashtags,
      scheduledAt: payload.scheduledAt,
      metadata: payload.metadata,
    };
    const credentials = this.resolvePublishCredentials(payload.platform);
    const now = this.now();
    this.publishSequence += 1;
    const publishId = `publish-${this.publishSequence}`;
    const result = await this.publishService.publish({
      request,
      credentials,
    });

    const publishRecord: PublishRecord = result.ok
      ? {
          id: publishId,
          videoId,
          platform: payload.platform,
          status: result.value.status,
          request,
          credentials: {
            platform: credentials.platform,
            apiBaseUrl: credentials.apiBaseUrl,
          },
          externalPublishId: result.value.externalPublishId,
          publishedUrl: result.value.publishedUrl,
          rawStatus: result.value.rawStatus,
          createdAt: now,
          updatedAt: result.value.updatedAt ?? now,
        }
      : {
          id: publishId,
          videoId,
          platform: payload.platform,
          status: "failed",
          request,
          credentials: {
            platform: credentials.platform,
            apiBaseUrl: credentials.apiBaseUrl,
          },
          error: result.error,
          createdAt: now,
          updatedAt: now,
        };

    this.publishRecordsById.set(publishId, publishRecord);
    const publishRecordIds = this.publishRecordIdsByVideoId.get(videoId) ?? [];
    publishRecordIds.unshift(publishId);
    this.publishRecordIdsByVideoId.set(videoId, publishRecordIds);

    await this.persistPublishRecord(publishRecord);
    await this.persistEvent(result.ok ? "publish.accepted" : "publish.failed", {
      videoId,
      publishId,
      platform: payload.platform,
      status: publishRecord.status,
      code: result.ok ? undefined : result.error.code,
    });

    if (!result.ok) {
      const statusCode = isFiniteHttpStatus(result.error.statusCode)
        ? result.error.statusCode
        : result.error.retriable
          ? 503
          : 400;
      throw new ApiError(statusCode, "PUBLISH_FAILED", result.error.message, undefined, {
        publish: publishRecord,
        publishError: result.error,
      });
    }

    return publishRecord;
  }

  listPublishHistory(videoId: string): PublishHistoryResponse {
    this.getById(videoId);
    const publishRecordIds = this.publishRecordIdsByVideoId.get(videoId) ?? [];
    const items = publishRecordIds
      .map((publishId) => this.publishRecordsById.get(publishId))
      .filter((record): record is PublishRecord => record !== undefined);
    return {
      items,
      total: items.length,
    };
  }

  getPublishRecord(videoId: string, publishId: string): PublishRecord {
    this.getById(videoId);
    const publishRecord = this.publishRecordsById.get(publishId);
    if (!publishRecord || publishRecord.videoId !== videoId) {
      throw new ApiError(
        404,
        "PUBLISH_RECORD_NOT_FOUND",
        `Publish record "${publishId}" was not found for video "${videoId}".`,
      );
    }
    return publishRecord;
  }
}
