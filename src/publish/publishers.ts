import {
  InstagramCredentialConfig,
  PlatformCredentialConfig,
  PublishError,
  PublishPlatform,
  PublishRequest,
  PublishResult,
  PublishStatus,
  TikTokCredentialConfig,
  YouTubeCredentialConfig,
} from "./contracts";
import { HttpTransport, fetchHttpTransport, mapHttpError, mapTransportError } from "./http";

type PlatformCredentialMap = {
  tiktok: TikTokCredentialConfig;
  youtube: YouTubeCredentialConfig;
  instagram: InstagramCredentialConfig;
};

type CredentialForPlatform<T extends PublishPlatform> = PlatformCredentialMap[T];

export interface PlatformPublisher<T extends PublishPlatform = PublishPlatform> {
  readonly platform: T;
  publish(request: PublishRequest & { platform: T }, credentials: CredentialForPlatform<T>): Promise<PublishResult>;
}

interface PublisherClientOptions {
  transport?: HttpTransport;
  now?: () => string;
}

const DEFAULT_BASE_URL: Record<PublishPlatform, string> = {
  tiktok: "https://open.tiktokapis.com",
  youtube: "https://www.googleapis.com/youtube/v3",
  instagram: "https://graph.instagram.com",
};

const mapStatus = (rawStatus: string | undefined): PublishStatus => {
  if (!rawStatus) {
    return "accepted";
  }
  const normalized = rawStatus.trim().toLowerCase();
  if (normalized === "published" || normalized === "success" || normalized === "complete") {
    return "published";
  }
  if (normalized === "failed" || normalized === "error" || normalized === "rejected") {
    return "failed";
  }
  if (normalized === "processing" || normalized === "pending" || normalized === "in_review") {
    return "processing";
  }
  return "accepted";
};

const asObject = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

const readString = (input: Record<string, unknown> | undefined, key: string): string | undefined =>
  input && typeof input[key] === "string" ? (input[key] as string) : undefined;

abstract class BasePublisherClient<T extends PublishPlatform> implements PlatformPublisher<T> {
  abstract readonly platform: T;
  abstract publish(
    request: PublishRequest & { platform: T },
    credentials: CredentialForPlatform<T>,
  ): Promise<PublishResult>;
  protected readonly transport: HttpTransport;
  protected readonly now: () => string;

  constructor(options?: PublisherClientOptions) {
    this.transport = options?.transport ?? fetchHttpTransport;
    this.now = options?.now ?? (() => new Date().toISOString());
  }

  protected async callProvider(
    request: PublishRequest,
    credentials: PlatformCredentialConfig,
    endpoint: string,
    body: Record<string, unknown>,
  ): Promise<PublishResult> {
    const baseUrl = credentials.apiBaseUrl ?? DEFAULT_BASE_URL[this.platform];
    const url = `${baseUrl}${endpoint}`;

    try {
      const response = await this.transport({
        method: "POST",
        url,
        headers: {
          Authorization: `Bearer ${credentials.accessToken}`,
          "Content-Type": "application/json",
        },
        body,
      });

      if (response.status < 200 || response.status >= 300) {
        return {
          ok: false,
          error: mapHttpError(this.platform, response.status, response.body),
        };
      }

      const parsed = asObject(response.body);
      const data = asObject(parsed?.data);
      const externalPublishId =
        readString(data, "id") ??
        readString(data, "publish_id") ??
        readString(parsed, "id") ??
        readString(parsed, "publish_id");

      if (!externalPublishId) {
        return {
          ok: false,
          error: {
            platform: this.platform,
            code: "INVALID_RESPONSE",
            message: "Publish provider response did not include an external publish id.",
            retriable: false,
          },
        };
      }

      const rawStatus = readString(data, "status") ?? readString(parsed, "status");
      const publishedUrl = readString(data, "url") ?? readString(data, "share_url") ?? readString(parsed, "url");
      const now = this.now();

      return {
        ok: true,
        value: {
          platform: request.platform,
          externalPublishId,
          status: mapStatus(rawStatus),
          rawStatus,
          publishedUrl,
          requestedAt: now,
          updatedAt: now,
        },
      };
    } catch (error) {
      return {
        ok: false,
        error: mapTransportError(this.platform, error),
      };
    }
  }
}

const mergeCaption = (caption: string, hashtags?: string[]): string => {
  if (!hashtags || hashtags.length === 0) {
    return caption;
  }
  const tags = hashtags.map((tag) => (tag.startsWith("#") ? tag : `#${tag}`));
  return `${caption} ${tags.join(" ")}`.trim();
};

export class TikTokPublisherClient extends BasePublisherClient<"tiktok"> {
  readonly platform = "tiktok";

  publish(
    request: PublishRequest & { platform: "tiktok" },
    credentials: TikTokCredentialConfig,
  ): Promise<PublishResult> {
    return this.callProvider(request, credentials, "/v1/video/publish", {
      creator_id: credentials.creatorId,
      video_url: request.videoUri,
      caption: mergeCaption(request.caption, request.hashtags),
      schedule_time: request.scheduledAt,
      metadata: request.metadata ?? {},
    });
  }
}

export class YouTubePublisherClient extends BasePublisherClient<"youtube"> {
  readonly platform = "youtube";

  publish(
    request: PublishRequest & { platform: "youtube" },
    credentials: YouTubeCredentialConfig,
  ): Promise<PublishResult> {
    return this.callProvider(request, credentials, "/videos?part=snippet,status", {
      channel_id: credentials.channelId,
      video_url: request.videoUri,
      title: request.title ?? request.caption.slice(0, 100),
      description: mergeCaption(request.caption, request.hashtags),
      publish_at: request.scheduledAt,
      privacy_status: "public",
      metadata: request.metadata ?? {},
    });
  }
}

export class InstagramPublisherClient extends BasePublisherClient<"instagram"> {
  readonly platform = "instagram";

  publish(
    request: PublishRequest & { platform: "instagram" },
    credentials: InstagramCredentialConfig,
  ): Promise<PublishResult> {
    return this.callProvider(request, credentials, "/v18.0/media_publish", {
      ig_user_id: credentials.igUserId,
      video_url: request.videoUri,
      caption: mergeCaption(request.caption, request.hashtags),
      publish_at: request.scheduledAt,
      metadata: request.metadata ?? {},
    });
  }
}

export const createDefaultPublishers = (options?: PublisherClientOptions): PlatformPublisher[] => [
  new TikTokPublisherClient(options),
  new YouTubePublisherClient(options),
  new InstagramPublisherClient(options),
];

export const normalizePublisherRuntimeError = (
  platform: PublishPlatform,
  error: unknown,
): PublishError => ({
  platform,
  code: "PUBLISHER_RUNTIME_ERROR",
  message: error instanceof Error ? error.message : "Publish provider failed with an unexpected runtime error.",
  retriable: true,
  details: {
    cause: error instanceof Error ? error.name : "Unknown",
  },
});
