import {
  PlatformCredentialConfig,
  PublishError,
  PublishOperation,
  PublishPlatform,
  PublishRequest,
  PublishResult,
} from "./contracts";
import { PlatformPublisher, createDefaultPublishers, normalizePublisherRuntimeError } from "./publishers";

export interface PublishInput {
  request: PublishRequest;
  credentials: PlatformCredentialConfig;
}

interface PublishServiceOptions {
  publishers?: PlatformPublisher[];
  now?: () => string;
}

type PublishFailure = Extract<PublishResult, { ok: false }>;

const isPublishFailure = (result: PublishResult): result is PublishFailure => result.ok === false;

const normalizeError = (platform: PublishPlatform, error: PublishError): PublishError => ({
  platform,
  code: error.code.trim() || "PUBLISH_FAILED",
  message: error.message.trim() || "Publish failed.",
  retriable: error.retriable,
  statusCode: error.statusCode,
  details: error.details,
});

const normalizeSuccess = (platform: PublishPlatform, value: PublishOperation, now: () => string): PublishOperation => {
  const currentTime = now();
  return {
    ...value,
    platform,
    requestedAt: value.requestedAt ?? currentTime,
    updatedAt: value.updatedAt ?? currentTime,
  };
};

export class PublishService {
  private readonly publishersByPlatform: Map<PublishPlatform, PlatformPublisher>;
  private readonly now: () => string;

  constructor(options: PublishServiceOptions = {}) {
    const publishers = options.publishers ?? createDefaultPublishers();
    this.publishersByPlatform = new Map(publishers.map((publisher) => [publisher.platform, publisher]));
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    if (input.request.platform !== input.credentials.platform) {
      return {
        ok: false,
        error: {
          platform: input.request.platform,
          code: "CREDENTIAL_PLATFORM_MISMATCH",
          message: "Request platform does not match credential platform.",
          retriable: false,
          details: {
            requestPlatform: input.request.platform,
            credentialPlatform: input.credentials.platform,
          },
        },
      };
    }

    const publisher = this.publishersByPlatform.get(input.request.platform);
    if (!publisher) {
      return {
        ok: false,
        error: {
          platform: input.request.platform,
          code: "UNSUPPORTED_PLATFORM",
          message: `No publisher configured for platform "${input.request.platform}".`,
          retriable: false,
        },
      };
    }

    try {
      const result = await publisher.publish(input.request as never, input.credentials as never);
      if (isPublishFailure(result)) {
        return {
          ok: false,
          error: normalizeError(input.request.platform, result.error),
        };
      }
      return {
        ok: true,
        value: normalizeSuccess(input.request.platform, result.value, this.now),
      };
    } catch (error) {
      return {
        ok: false,
        error: normalizePublisherRuntimeError(input.request.platform, error),
      };
    }
  }
}
