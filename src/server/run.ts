import { createVideoLibraryApiServer } from "./http-server";
import { VideoLibraryService } from "./video-library-service";
import { loadRuntimeConfig } from "../config";
import { createDurableStorage } from "../storage";
import { runStartupHealthChecks } from "../health";
import { PlatformCredentialConfig, PublishPlatform } from "../publish";

const parsePort = (value: string | undefined): number => {
  if (!value) {
    return 4000;
  }
  const port = Number.parseInt(value, 10);
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value "${value}".`);
  }
  return port;
};

export const startVideoLibraryServer = async (): Promise<void> => {
  const config = loadRuntimeConfig(process.env);
  const storage = createDurableStorage(config);
  await storage.loadAll();
  await runStartupHealthChecks(config, storage);
  const resolvePublishCredentials = (platform: PublishPlatform): PlatformCredentialConfig => {
    switch (platform) {
      case "tiktok":
        return {
          platform: "tiktok",
          accessToken: config.publish.apiKey ?? "mock-token",
          apiBaseUrl: config.publish.apiBaseUrl,
          creatorId: config.publish.channelId ?? "mock-creator-id",
        };
      case "youtube":
        return {
          platform: "youtube",
          accessToken: config.publish.apiKey ?? "mock-token",
          apiBaseUrl: config.publish.apiBaseUrl,
          channelId: config.publish.channelId ?? "mock-channel-id",
        };
      case "instagram":
        return {
          platform: "instagram",
          accessToken: config.publish.apiKey ?? "mock-token",
          apiBaseUrl: config.publish.apiBaseUrl,
          igUserId: config.publish.channelId ?? "mock-ig-user-id",
        };
    }
  };
  const service = new VideoLibraryService({
    storage,
    resolvePublishCredentials,
  });

  const port = parsePort(process.env.PORT);
  const server = createVideoLibraryApiServer({ service });
  server.listen(port, () => {
    console.log(`Video library API listening on http://localhost:${port}`);
    console.log(`Runtime mode: ${config.appMode}; durable storage: ${storage.getDataDirectory()}`);
  });
};

if (require.main === module) {
  startVideoLibraryServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown startup error.";
    console.error(`Failed to start server: ${message}`);
    process.exitCode = 1;
  });
}
