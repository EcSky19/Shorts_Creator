import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PlatformPublisher, PublishService, RuntimeConfig, createDurableStorage } from "../src";
import { createVideoLibraryApiServer, VideoLibraryService } from "../src/server";

const buildGeneratePayload = (overrides?: Partial<{ platform: "tiktok" | "reels" | "shorts"; durationSec: number; prompt: string }>) => ({
  request: {
    prompt: overrides?.prompt ?? "Share 3 onboarding habits that help engineers ship faster",
    platform: overrides?.platform ?? "shorts",
    durationSec: overrides?.durationSec ?? 40,
    brandPresetId: "brand-default",
    audience: "new engineers",
    tone: "educational" as const,
    assets: [],
  },
});

describe("Video library API", () => {
  const servers: Array<ReturnType<typeof createVideoLibraryApiServer>> = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          }),
      ),
    );
    servers.length = 0;
    await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    tempDirs.length = 0;
  });

  const startServer = async (service?: VideoLibraryService): Promise<string> => {
    const server = createVideoLibraryApiServer(service ? { service } : undefined);
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  };

  it("creates a generated video and returns it by id", async () => {
    const baseUrl = await startServer();
    const createResponse = await fetch(`${baseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGeneratePayload()),
    });

    expect(createResponse.status).toBe(201);
    const createdBody = await createResponse.json();
    expect(createdBody.video.status).toBe("completed");
    expect(createdBody.video.renderedVideoUri).toBe(createdBody.video.pipeline.result.renderedVideo.videoUri);
    expect(typeof createdBody.video.narrationScriptUri).toBe("string");
    expect(createdBody.video.narrationScriptUri).toContain(".narration.txt");
    if (typeof createdBody.video.narrationScriptPath === "string") {
      const narrationScriptContents = await fs.readFile(createdBody.video.narrationScriptPath, "utf8");
      expect(narrationScriptContents).toBe(createdBody.video.scriptText);
    } else {
      expect(createdBody.video.narrationScriptPath).toBeNull();
    }
    expect(createdBody.video.scriptText.length).toBeGreaterThan(0);
    expect(createdBody.video.title.length).toBeGreaterThan(0);
    expect(createdBody.video.postCaption.length).toBeGreaterThan(0);
    expect(createdBody.video.hashtags.length).toBeGreaterThan(0);
    expect(createdBody.video.engagement.variants).toHaveLength(3);
    expect(createdBody.video.selectedEngagementVariant.score.scores.total).toBeGreaterThanOrEqual(0);
    expect(createdBody.video.selectedEngagementVariant.score.scores.total).toBeLessThanOrEqual(100);

    const fetchResponse = await fetch(`${baseUrl}/api/videos/${createdBody.video.id}`);
    expect(fetchResponse.status).toBe(200);
    const fetchedBody = await fetchResponse.json();
    expect(fetchedBody.video.id).toBe(createdBody.video.id);
    expect(fetchedBody.video.pipeline.ok).toBe(true);
    expect(fetchedBody.video.renderedVideoUri).toBe(createdBody.video.renderedVideoUri);
    expect(fetchedBody.video.narrationScriptUri).toBe(createdBody.video.narrationScriptUri);
    expect(fetchedBody.video.narrationScriptPath).toBe(createdBody.video.narrationScriptPath);
  });

  it("lists videos with status, platform, and text filters", async () => {
    const baseUrl = await startServer();
    await fetch(`${baseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGeneratePayload({ platform: "shorts", durationSec: 40, prompt: "Onboarding process tips" })),
    });
    await fetch(`${baseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGeneratePayload({ platform: "reels", durationSec: 20, prompt: "Weekly product highlights" })),
    });

    const failedResponse = await fetch(`${baseUrl}/api/videos?status=failed`);
    const failedBody = await failedResponse.json();
    expect(failedResponse.status).toBe(200);
    expect(failedBody.total).toBe(1);
    expect(failedBody.items[0].status).toBe("failed");
    expect(failedBody.items[0].renderedVideoUri).toBeNull();
    expect(failedBody.items[0].narrationScriptUri).toBeNull();
    expect(failedBody.items[0].narrationScriptPath).toBeNull();

    const platformResponse = await fetch(`${baseUrl}/api/videos?platform=shorts`);
    const platformBody = await platformResponse.json();
    expect(platformBody.total).toBe(1);
    expect(platformBody.items[0].platform).toBe("shorts");
    expect(typeof platformBody.items[0].renderedVideoUri).toBe("string");
    expect(typeof platformBody.items[0].narrationScriptUri).toBe("string");
    expect(
      platformBody.items[0].narrationScriptPath === null || typeof platformBody.items[0].narrationScriptPath === "string",
    ).toBe(true);

    const searchResponse = await fetch(`${baseUrl}/api/videos?q=onboarding`);
    const searchBody = await searchResponse.json();
    expect(searchBody.total).toBe(1);
    expect(searchBody.items[0].title.toLowerCase()).toContain("onboarding");
  });

  it("updates editable metadata fields", async () => {
    const baseUrl = await startServer();
    const createResponse = await fetch(`${baseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGeneratePayload()),
    });
    const createdBody = await createResponse.json();

    const patchResponse = await fetch(`${baseUrl}/api/videos/${createdBody.video.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Top onboarding systems for engineering teams",
        postCaption: "Use these systems to reduce onboarding time.",
        hashtags: ["#onboarding", "#engineering"],
        captionText: "Updated caption track",
      }),
    });
    expect(patchResponse.status).toBe(200);
    const patchedBody = await patchResponse.json();
    expect(patchedBody.video.title).toBe("Top onboarding systems for engineering teams");
    expect(patchedBody.video.hashtags).toEqual(["#onboarding", "#engineering"]);

    const invalidPatchResponse = await fetch(`${baseUrl}/api/videos/${createdBody.video.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(invalidPatchResponse.status).toBe(400);
  });

  it("returns explicit errors for missing videos and invalid payloads", async () => {
    const baseUrl = await startServer();

    const missingVideoResponse = await fetch(`${baseUrl}/api/videos/video-999`);
    expect(missingVideoResponse.status).toBe(404);
    const missingVideoBody = await missingVideoResponse.json();
    expect(missingVideoBody.error.code).toBe("VIDEO_NOT_FOUND");

    const invalidCreateResponse = await fetch(`${baseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ request: { platform: "invalid" } }),
    });
    expect(invalidCreateResponse.status).toBe(400);
    const invalidCreateBody = await invalidCreateResponse.json();
    expect(invalidCreateBody.error.code).toBe("INVALID_REQUEST");
  });

  it("serves the desktop UI shell from the same server", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain('id="generationForm"');
    expect(html).toContain("Short Videos Studio");
  });

  it("persists generated videos across service reload", async () => {
    const dataDirectory = path.resolve(process.cwd(), "test", ".tmp-storage", `api-${Date.now()}-${randomUUID()}`);
    tempDirs.push(dataDirectory);

    const config: RuntimeConfig = {
      appMode: "mock",
      dataDirectory,
      provider: {},
      publish: {},
    };

    const storage = createDurableStorage(config);
    await storage.loadAll();
    const firstBaseUrl = await startServer(new VideoLibraryService({ storage }));

    const createResponse = await fetch(`${firstBaseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGeneratePayload()),
    });
    const created = await createResponse.json();
    const createdVideoId = created.video.id as string;
    const firstServer = servers.pop();
    if (firstServer) {
      await new Promise<void>((resolve, reject) => {
        firstServer.close((error) => (error ? reject(error) : resolve()));
      });
    }

    const reloadedStorage = createDurableStorage(config);
    await reloadedStorage.loadAll();
    const secondBaseUrl = await startServer(new VideoLibraryService({ storage: reloadedStorage }));

    const listResponse = await fetch(`${secondBaseUrl}/api/videos`);
    expect(listResponse.status).toBe(200);
    const listBody = await listResponse.json();
    expect(listBody.total).toBe(1);
    expect(listBody.items[0].id).toBe(createdVideoId);

    const persistedResponse = await fetch(`${secondBaseUrl}/api/videos/${createdVideoId}`);
    expect(persistedResponse.status).toBe(200);
    const persistedBody = await persistedResponse.json();
    expect(persistedBody.video.id).toBe(createdVideoId);
    expect(persistedBody.video.pipeline.ok).toBe(true);
    expect(typeof persistedBody.video.narrationScriptUri).toBe("string");
    expect(
      persistedBody.video.narrationScriptPath === null || typeof persistedBody.video.narrationScriptPath === "string",
    ).toBe(true);
  });

  it("normalizes publish endpoint success and errors", async () => {
    const publishers: PlatformPublisher[] = [
      {
        platform: "tiktok",
        publish: async () => ({
          ok: true,
          value: {
            platform: "tiktok",
            externalPublishId: "tt-123",
            status: "processing",
            rawStatus: "in_review",
            publishedUrl: "https://tiktok.example/p/tt-123",
          },
        }),
      },
      {
        platform: "youtube",
        publish: async () => ({
          ok: false,
          error: {
            platform: "youtube",
            code: " ",
            message: "",
            retriable: false,
          },
        }),
      },
    ];

    const service = new VideoLibraryService({
      publishService: new PublishService({ publishers }),
      resolvePublishCredentials: (platform) => {
        switch (platform) {
          case "tiktok":
            return { platform: "tiktok", accessToken: "token", creatorId: "creator-1" };
          case "youtube":
            return { platform: "youtube", accessToken: "token", channelId: "channel-1" };
          case "instagram":
            return { platform: "instagram", accessToken: "token", igUserId: "ig-user-1" };
        }
      },
    });

    const baseUrl = await startServer(service);
    const createResponse = await fetch(`${baseUrl}/api/videos/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildGeneratePayload()),
    });
    const created = await createResponse.json();

    const successResponse = await fetch(`${baseUrl}/api/videos/${created.video.id}/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ platform: "tiktok" }),
    });
    expect(successResponse.status).toBe(202);
    const successBody = await successResponse.json();
    expect(successBody.publish.status).toBe("processing");
    expect(successBody.publish.externalPublishId).toBe("tt-123");

    const errorResponse = await fetch(`${baseUrl}/api/videos/${created.video.id}/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ platform: "youtube" }),
    });
    expect(errorResponse.status).toBe(400);
    const errorBody = await errorResponse.json();
    expect(errorBody.error.code).toBe("PUBLISH_FAILED");
    expect(errorBody.error.details.publishError.code).toBe("PUBLISH_FAILED");
    expect(errorBody.error.details.publishError.retriable).toBe(false);

    const historyResponse = await fetch(`${baseUrl}/api/videos/${created.video.id}/publish`);
    expect(historyResponse.status).toBe(200);
    const historyBody = await historyResponse.json();
    expect(historyBody.total).toBe(2);
    expect(historyBody.items[0].status).toBe("failed");
    expect(historyBody.items[1].status).toBe("processing");
  });
});
