import { describe, expect, it } from "vitest";
import {
  ContractValidationError,
  parseRenderManifest,
  parseScenePlan,
  parseVideoRequest,
} from "../src/contracts";

describe("contracts validators", () => {
  it("parses a valid VideoRequest payload", () => {
    const parsed = parseVideoRequest({
      schemaVersion: "1.0.0",
      prompt: "Explain OAuth in 30 seconds",
      platform: "shorts",
      durationSec: 30,
      brandPresetId: "brand-default",
      audience: "new developers",
      tone: "educational",
      assets: [{ type: "image", uri: "mock://assets/cover.png" }],
    });

    expect(parsed.platform).toBe("shorts");
    expect(parsed.assets[0].type).toBe("image");
  });

  it("fails when VideoRequest platform is unsupported", () => {
    expect(() =>
      parseVideoRequest({
        schemaVersion: "1.0.0",
        prompt: "Explain OAuth in 30 seconds",
        platform: "youtube",
        durationSec: 30,
        brandPresetId: "brand-default",
        audience: "new developers",
        tone: "educational",
        assets: [],
      }),
    ).toThrowError(ContractValidationError);

    expect(() =>
      parseVideoRequest({
        schemaVersion: "1.0.0",
        prompt: "Explain OAuth in 30 seconds",
        platform: "youtube",
        durationSec: 30,
        brandPresetId: "brand-default",
        audience: "new developers",
        tone: "educational",
        assets: [],
      }),
    ).toThrow('Invalid contract at "VideoRequest.platform"');
  });

  it("fails when ScenePlan scenes are not monotonic", () => {
    expect(() =>
      parseScenePlan({
        schemaVersion: "1.0.0",
        requestId: "req-1",
        totalDurationSec: 25,
        scenes: [
          {
            sceneId: "scene-1",
            startSec: 0,
            endSec: 12,
            visualPrompt: "Intro",
            narrationText: "Intro text",
          },
          {
            sceneId: "scene-2",
            startSec: 10,
            endSec: 20,
            visualPrompt: "Body",
            narrationText: "Body text",
          },
        ],
      }),
    ).toThrow('Invalid contract at "ScenePlan.scenes[1].startSec"');
  });

  it("fails when ScenePlan total duration is shorter than last scene end", () => {
    expect(() =>
      parseScenePlan({
        schemaVersion: "1.0.0",
        requestId: "req-1",
        totalDurationSec: 19,
        scenes: [
          {
            sceneId: "scene-1",
            startSec: 0,
            endSec: 10,
            visualPrompt: "Intro",
            narrationText: "Intro text",
          },
          {
            sceneId: "scene-2",
            startSec: 10,
            endSec: 20,
            visualPrompt: "Body",
            narrationText: "Body text",
          },
        ],
      }),
    ).toThrow('Invalid contract at "ScenePlan.totalDurationSec"');
  });

  it("fails when RenderManifest output format is not mp4", () => {
    expect(() =>
      parseRenderManifest({
        schemaVersion: "1.0.0",
        requestId: "req-1",
        scenePlanVersion: "1.0.0",
        sourceAssetUris: ["mock://assets/1.png"],
        renderProfile: {
          width: 1080,
          height: 1920,
          fps: 30,
          videoBitrateKbps: 4500,
          audioBitrateKbps: 192,
        },
        output: {
          format: "mov",
          uri: "mock://render/req-1.mov",
          durationSec: 30,
        },
      }),
    ).toThrow('Invalid contract at "RenderManifest.output.format"');
  });
});
