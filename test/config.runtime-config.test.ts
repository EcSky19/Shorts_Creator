import { describe, expect, it } from "vitest";
import { loadRuntimeConfig, validateRuntimeConfig } from "../src/config";

describe("runtime config", () => {
  it("loads a valid mock configuration", () => {
    const config = loadRuntimeConfig({
      APP_MODE: "mock",
      DATA_DIR: "./data",
    });

    expect(config.appMode).toBe("mock");
    expect(config.dataDirectory.length).toBeGreaterThan(0);
    expect(() => validateRuntimeConfig(config)).not.toThrow();
  });

  it("throws for invalid APP_MODE", () => {
    expect(() =>
      loadRuntimeConfig({
        APP_MODE: "invalid",
        DATA_DIR: "./data",
      }),
    ).toThrow(/APP_MODE/i);
  });

  it("requires provider and publish settings in production mode", () => {
    expect(() =>
      loadRuntimeConfig({
        APP_MODE: "production",
        DATA_DIR: "./data",
        PROVIDER_API_BASE_URL: "https://provider.example",
      }),
    ).toThrow(/PROVIDER_API_KEY|PUBLISH_/i);
  });

  it("accepts full production settings", () => {
    const config = loadRuntimeConfig({
      APP_MODE: "production",
      DATA_DIR: "./data",
      PROVIDER_API_BASE_URL: "https://provider.example",
      PROVIDER_API_KEY: "provider-key",
      PUBLISH_API_BASE_URL: "https://publisher.example",
      PUBLISH_API_KEY: "publish-key",
      PUBLISH_CHANNEL_ID: "channel-1",
    });

    expect(config.appMode).toBe("production");
    expect(() => validateRuntimeConfig(config)).not.toThrow();
  });
});
