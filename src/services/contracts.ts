export type ProviderName =
  | "mock-local"
  | "http-script-provider"
  | "gemini-storyteller-provider"
  | "http-voice-provider"
  | "http-render-provider"
  | "ffmpeg-render-provider";
export type Platform = "tiktok" | "reels" | "shorts";
export type Tone = "educational" | "promo" | "storytime" | "ugc";

export interface ServiceError {
  stage:
    | "script-generation"
    | "voice-synthesis"
    | "scene-planning"
    | "caption-generation"
    | "music-selection"
    | "rendering";
  code: string;
  message: string;
  retriable: boolean;
  details?: Record<string, unknown>;
}

export type ServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ServiceError };

export type ServiceExecutionResult<T> = ServiceResult<T> | Promise<ServiceResult<T>>;

export interface VideoAsset {
  type: "image" | "video";
  uri: string;
}

export interface VideoRequest {
  prompt: string;
  platform: Platform;
  durationSec: number;
  brandPresetId: string;
  audience: string;
  tone: Tone;
  assets?: VideoAsset[];
}

export interface ScriptSection {
  label: "hook" | "body" | "cta";
  text: string;
}

export interface GeneratedScript {
  scriptId: string;
  provider: ProviderName;
  targetDurationSec: number;
  fullText: string;
  sections: ScriptSection[];
  wordCount: number;
}

export interface VoiceSynthesisRequest {
  scriptId: string;
  text: string;
  voiceId: string;
  targetDurationSec: number;
}

export interface SpeechSegment {
  text: string;
  startSec: number;
  endSec: number;
}

export interface VoiceTrack {
  voiceTrackId: string;
  provider: ProviderName;
  audioUri: string;
  durationSec: number;
  sampleRate: number;
  segments: SpeechSegment[];
}

export interface ScenePlanItem {
  sceneId: string;
  startSec: number;
  endSec: number;
  visualPrompt: string;
  sourceAssetUri?: string;
  voiceText: string;
}

export interface ScenePlan {
  scenePlanId: string;
  provider: ProviderName;
  scenes: ScenePlanItem[];
  durationSec: number;
}

export interface CaptionCue {
  cueId: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface CaptionTrack {
  captionTrackId: string;
  provider: ProviderName;
  cues: CaptionCue[];
}

export interface MusicTrack {
  musicTrackId: string;
  provider: ProviderName;
  sourceUri: string;
  normalizedUri: string;
  targetLufs: number;
  durationSec: number;
}

export interface RenderManifest {
  request: VideoRequest;
  script: GeneratedScript;
  voice: VoiceTrack;
  scenePlan: ScenePlan;
  captions: CaptionTrack;
  music: MusicTrack;
}

export interface RenderedVideo {
  renderId: string;
  provider: ProviderName;
  videoUri: string;
  width: number;
  height: number;
  durationSec: number;
  fps: number;
}
