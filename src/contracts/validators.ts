import {
  type RenderManifest,
  type SceneDefinition,
  type ScenePlan,
  type VideoAsset,
  type VideoPackage,
  type VideoRequest,
  RENDER_MANIFEST_SCHEMA_VERSION,
  SCENE_PLAN_SCHEMA_VERSION,
  VIDEO_PACKAGE_SCHEMA_VERSION,
  VIDEO_REQUEST_SCHEMA_VERSION,
} from "./types";
import {
  ContractValidationError,
  asRecord,
  expectArray,
  expectLiteral,
  expectNumber,
  expectOneOf,
  expectOptionalString,
  expectString,
} from "./validation";

export const parseVideoRequest = (value: unknown): VideoRequest => {
  const obj = asRecord(value, "VideoRequest");
  return {
    schemaVersion: expectLiteral(
      obj.schemaVersion,
      VIDEO_REQUEST_SCHEMA_VERSION,
      "VideoRequest.schemaVersion",
    ),
    prompt: expectString(obj.prompt, "VideoRequest.prompt", { nonEmpty: true }),
    platform: expectOneOf(obj.platform, ["tiktok", "reels", "shorts"], "VideoRequest.platform"),
    durationSec: expectNumber(obj.durationSec, "VideoRequest.durationSec", {
      integer: true,
      min: 1,
      max: 600,
    }),
    brandPresetId: expectString(obj.brandPresetId, "VideoRequest.brandPresetId", {
      nonEmpty: true,
    }),
    audience: expectString(obj.audience, "VideoRequest.audience", { nonEmpty: true }),
    tone: expectOneOf(obj.tone, ["educational", "promo", "storytime", "ugc"], "VideoRequest.tone"),
    assets: expectArray(obj.assets, "VideoRequest.assets", parseVideoAsset),
  };
};

const parseVideoAsset = (value: unknown, index: number): VideoAsset => {
  const path = `VideoRequest.assets[${index}]`;
  const obj = asRecord(value, path);
  return {
    type: expectOneOf(obj.type, ["image", "video"], `${path}.type`),
    uri: expectString(obj.uri, `${path}.uri`, { nonEmpty: true }),
  };
};

export const parseVideoPackage = (value: unknown): VideoPackage => {
  const obj = asRecord(value, "VideoPackage");
  return {
    schemaVersion: expectLiteral(
      obj.schemaVersion,
      VIDEO_PACKAGE_SCHEMA_VERSION,
      "VideoPackage.schemaVersion",
    ),
    videoUri: expectString(obj.videoUri, "VideoPackage.videoUri", { nonEmpty: true }),
    captionsUri: expectString(obj.captionsUri, "VideoPackage.captionsUri", { nonEmpty: true }),
    title: expectString(obj.title, "VideoPackage.title", { nonEmpty: true }),
    postCaption: expectString(obj.postCaption, "VideoPackage.postCaption", { nonEmpty: true }),
    hashtags: expectArray(obj.hashtags, "VideoPackage.hashtags", (item, index) =>
      expectString(item, `VideoPackage.hashtags[${index}]`, { nonEmpty: true }),
    ),
    qualityScore: expectNumber(obj.qualityScore, "VideoPackage.qualityScore", { min: 0, max: 1 }),
    policyStatus: expectOneOf(obj.policyStatus, ["pass", "fail"], "VideoPackage.policyStatus"),
    variantId: expectString(obj.variantId, "VideoPackage.variantId", { nonEmpty: true }),
  };
};

export const parseScenePlan = (value: unknown): ScenePlan => {
  const obj = asRecord(value, "ScenePlan");
  const scenes = expectArray(obj.scenes, "ScenePlan.scenes", parseSceneDefinition);
  const totalDurationSec = expectNumber(obj.totalDurationSec, "ScenePlan.totalDurationSec", {
    min: 0.1,
    max: 3600,
  });

  let previousEnd = 0;
  scenes.forEach((scene, index) => {
    if (scene.startSec < previousEnd) {
      throw new ContractValidationError(
        `ScenePlan.scenes[${index}].startSec`,
        "must be >= previous scene endSec",
      );
    }
    previousEnd = scene.endSec;
  });

  if (scenes.length > 0 && scenes[scenes.length - 1].endSec > totalDurationSec) {
    throw new ContractValidationError(
      "ScenePlan.totalDurationSec",
      "must be >= last scene endSec",
    );
  }

  return {
    schemaVersion: expectLiteral(
      obj.schemaVersion,
      SCENE_PLAN_SCHEMA_VERSION,
      "ScenePlan.schemaVersion",
    ),
    requestId: expectString(obj.requestId, "ScenePlan.requestId", { nonEmpty: true }),
    totalDurationSec,
    scenes,
  };
};

const parseSceneDefinition = (value: unknown, index: number): SceneDefinition => {
  const path = `ScenePlan.scenes[${index}]`;
  const obj = asRecord(value, path);
  const startSec = expectNumber(obj.startSec, `${path}.startSec`, { min: 0 });
  const endSec = expectNumber(obj.endSec, `${path}.endSec`, { min: 0 });
  if (endSec <= startSec) {
    throw new ContractValidationError(`${path}.endSec`, "must be greater than startSec");
  }
  return {
    sceneId: expectString(obj.sceneId, `${path}.sceneId`, { nonEmpty: true }),
    startSec,
    endSec,
    visualPrompt: expectString(obj.visualPrompt, `${path}.visualPrompt`, { nonEmpty: true }),
    narrationText: expectString(obj.narrationText, `${path}.narrationText`, { nonEmpty: true }),
    captionText: expectOptionalString(obj.captionText, `${path}.captionText`),
    assetUri: expectOptionalString(obj.assetUri, `${path}.assetUri`),
    transition: expectOptionalString(obj.transition, `${path}.transition`),
  };
};

export const parseRenderManifest = (value: unknown): RenderManifest => {
  const obj = asRecord(value, "RenderManifest");
  const renderProfile = asRecord(obj.renderProfile, "RenderManifest.renderProfile");
  const output = asRecord(obj.output, "RenderManifest.output");

  return {
    schemaVersion: expectLiteral(
      obj.schemaVersion,
      RENDER_MANIFEST_SCHEMA_VERSION,
      "RenderManifest.schemaVersion",
    ),
    requestId: expectString(obj.requestId, "RenderManifest.requestId", { nonEmpty: true }),
    scenePlanVersion: expectString(obj.scenePlanVersion, "RenderManifest.scenePlanVersion", {
      nonEmpty: true,
    }),
    sourceAssetUris: expectArray(obj.sourceAssetUris, "RenderManifest.sourceAssetUris", (item, index) =>
      expectString(item, `RenderManifest.sourceAssetUris[${index}]`, { nonEmpty: true }),
    ),
    renderProfile: {
      width: expectNumber(renderProfile.width, "RenderManifest.renderProfile.width", {
        integer: true,
        min: 1,
      }),
      height: expectNumber(renderProfile.height, "RenderManifest.renderProfile.height", {
        integer: true,
        min: 1,
      }),
      fps: expectNumber(renderProfile.fps, "RenderManifest.renderProfile.fps", {
        min: 1,
        max: 240,
      }),
      videoBitrateKbps: expectNumber(
        renderProfile.videoBitrateKbps,
        "RenderManifest.renderProfile.videoBitrateKbps",
        { integer: true, min: 1 },
      ),
      audioBitrateKbps: expectNumber(
        renderProfile.audioBitrateKbps,
        "RenderManifest.renderProfile.audioBitrateKbps",
        { integer: true, min: 1 },
      ),
    },
    output: {
      format: expectLiteral(output.format, "mp4", "RenderManifest.output.format"),
      uri: expectString(output.uri, "RenderManifest.output.uri", { nonEmpty: true }),
      durationSec: expectNumber(output.durationSec, "RenderManifest.output.durationSec", {
        min: 0.1,
        max: 3600,
      }),
    },
  };
};

