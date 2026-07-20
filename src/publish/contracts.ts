export type PublishPlatform = "tiktok" | "youtube" | "instagram";

export type PublishStatus = "accepted" | "processing" | "published" | "failed";

export interface PublishRequest {
  platform: PublishPlatform;
  videoUri: string;
  caption: string;
  title?: string;
  hashtags?: string[];
  scheduledAt?: string;
  metadata?: Record<string, unknown>;
}

interface BasePlatformCredentials {
  accessToken: string;
  apiBaseUrl?: string;
}

export interface TikTokCredentialConfig extends BasePlatformCredentials {
  platform: "tiktok";
  creatorId: string;
}

export interface YouTubeCredentialConfig extends BasePlatformCredentials {
  platform: "youtube";
  channelId: string;
}

export interface InstagramCredentialConfig extends BasePlatformCredentials {
  platform: "instagram";
  igUserId: string;
}

export type PlatformCredentialConfig =
  | TikTokCredentialConfig
  | YouTubeCredentialConfig
  | InstagramCredentialConfig;

export interface PublishOperation {
  platform: PublishPlatform;
  externalPublishId: string;
  status: PublishStatus;
  publishedUrl?: string;
  rawStatus?: string;
  requestedAt?: string;
  updatedAt?: string;
  details?: Record<string, unknown>;
}

export interface PublishError {
  platform: PublishPlatform;
  code: string;
  message: string;
  retriable: boolean;
  statusCode?: number;
  details?: Record<string, unknown>;
}

export type PublishResult =
  | { ok: true; value: PublishOperation }
  | { ok: false; error: PublishError };
