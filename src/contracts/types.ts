export const VIDEO_REQUEST_SCHEMA_VERSION = "1.0.0" as const;
export const VIDEO_PACKAGE_SCHEMA_VERSION = "1.0.0" as const;
export const SCENE_PLAN_SCHEMA_VERSION = "1.0.0" as const;
export const RENDER_MANIFEST_SCHEMA_VERSION = "1.0.0" as const;

export type Platform = "tiktok" | "reels" | "shorts";
export type Tone = "educational" | "promo" | "storytime" | "ugc";
export type AssetType = "image" | "video";
export type PolicyStatus = "pass" | "fail";

export interface VideoAsset {
  type: AssetType;
  uri: string;
}

export interface VideoRequest {
  schemaVersion: typeof VIDEO_REQUEST_SCHEMA_VERSION;
  prompt: string;
  platform: Platform;
  durationSec: number;
  brandPresetId: string;
  audience: string;
  tone: Tone;
  assets: VideoAsset[];
}

export interface VideoPackage {
  schemaVersion: typeof VIDEO_PACKAGE_SCHEMA_VERSION;
  videoUri: string;
  captionsUri: string;
  title: string;
  postCaption: string;
  hashtags: string[];
  qualityScore: number;
  policyStatus: PolicyStatus;
  variantId: string;
}

export interface SceneDefinition {
  sceneId: string;
  startSec: number;
  endSec: number;
  visualPrompt: string;
  narrationText: string;
  captionText?: string;
  assetUri?: string;
  transition?: string;
}

export interface ScenePlan {
  schemaVersion: typeof SCENE_PLAN_SCHEMA_VERSION;
  requestId: string;
  totalDurationSec: number;
  scenes: SceneDefinition[];
}

export interface RenderProfile {
  width: number;
  height: number;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
}

export interface RenderOutput {
  format: "mp4";
  uri: string;
  durationSec: number;
}

export interface RenderManifest {
  schemaVersion: typeof RENDER_MANIFEST_SCHEMA_VERSION;
  requestId: string;
  scenePlanVersion: string;
  sourceAssetUris: string[];
  renderProfile: RenderProfile;
  output: RenderOutput;
}
