import { describe, expect, it } from "vitest";
import {
  PlatformPublisher,
  PublishOperation,
  PublishResult,
  PublishService,
} from "../src/publish";

const makeOperation = (platform: PublishOperation["platform"]): PublishOperation => ({
  platform,
  externalPublishId: `${platform}-123`,
  status: "processing",
});

describe("PublishService", () => {
  it("dispatches to the publisher matching request platform", async () => {
    let called = 0;
    const tiktokPublisher: PlatformPublisher<"tiktok"> = {
      platform: "tiktok",
      publish: async () => {
        called += 1;
        return {
          ok: true,
          value: makeOperation("tiktok"),
        };
      },
    };

    const service = new PublishService({
      publishers: [tiktokPublisher],
      now: () => "2026-01-01T00:00:00.000Z",
    });

    const result = await service.publish({
      request: {
        platform: "tiktok",
        videoUri: "https://cdn.test/video.mp4",
        caption: "A caption",
      },
      credentials: {
        platform: "tiktok",
        accessToken: "token",
        creatorId: "creator-1",
      },
    });

    expect(called).toBe(1);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.platform).toBe("tiktok");
      expect(result.value.requestedAt).toBe("2026-01-01T00:00:00.000Z");
      expect(result.value.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    }
  });

  it("returns unsupported platform when no publisher is registered", async () => {
    const service = new PublishService({
      publishers: [],
    });

    const result = await service.publish({
      request: {
        platform: "youtube",
        videoUri: "https://cdn.test/video.mp4",
        caption: "A caption",
      },
      credentials: {
        platform: "youtube",
        accessToken: "token",
        channelId: "channel-1",
      },
    });

    expect(result).toEqual({
      ok: false,
      error: {
        platform: "youtube",
        code: "UNSUPPORTED_PLATFORM",
        message: 'No publisher configured for platform "youtube".',
        retriable: false,
      },
    });
  });

  it("normalizes publisher errors and runtime exceptions", async () => {
    const throwingPublisher: PlatformPublisher<"instagram"> = {
      platform: "instagram",
      publish: async () => {
        throw new Error("provider crashed");
      },
    };

    const service = new PublishService({
      publishers: [throwingPublisher],
    });

    const result = await service.publish({
      request: {
        platform: "instagram",
        videoUri: "https://cdn.test/video.mp4",
        caption: "A caption",
      },
      credentials: {
        platform: "instagram",
        accessToken: "token",
        igUserId: "ig-user-1",
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PUBLISHER_RUNTIME_ERROR");
      expect(result.error.platform).toBe("instagram");
      expect(result.error.retriable).toBe(true);
    }
  });

  it("returns credential mismatch when request and credential platforms differ", async () => {
    const result = await new PublishService({ publishers: [] }).publish({
      request: {
        platform: "tiktok",
        videoUri: "https://cdn.test/video.mp4",
        caption: "A caption",
      },
      credentials: {
        platform: "youtube",
        accessToken: "token",
        channelId: "channel-1",
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CREDENTIAL_PLATFORM_MISMATCH");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("normalizes malformed publisher failure payloads", async () => {
    const malformedFailurePublisher: PlatformPublisher<"youtube"> = {
      platform: "youtube",
      publish: async () =>
        ({
          ok: false,
          error: {
            platform: "youtube",
            code: "   ",
            message: "",
            retriable: false,
          },
        }) as PublishResult,
    };

    const service = new PublishService({
      publishers: [malformedFailurePublisher],
    });

    const result = await service.publish({
      request: {
        platform: "youtube",
        videoUri: "https://cdn.test/video.mp4",
        caption: "A caption",
      },
      credentials: {
        platform: "youtube",
        accessToken: "token",
        channelId: "channel-1",
      },
    });

    expect(result).toEqual({
      ok: false,
      error: {
        platform: "youtube",
        code: "PUBLISH_FAILED",
        message: "Publish failed.",
        retriable: false,
        statusCode: undefined,
        details: undefined,
      },
    });
  });
});
