export type EngagementPlatform = "reels" | "shorts" | "tiktok";
export type EngagementTone = "educational" | "promo" | "storytime" | "ugc";

export interface EngagementRequest {
  topic: string;
  platform: EngagementPlatform;
  audience?: string;
  tone?: EngagementTone;
  cta?: string;
  keywords?: string[];
}

export interface HookTitleVariant {
  id: string;
  hook: string;
  title: string;
}

export interface PlatformPostContent {
  caption: string;
  hashtags: string[];
}

export interface EngagementFactorScores {
  hookStrength: number;
  clarity: number;
  platformFit: number;
  ctaStrength: number;
  total: number;
}

export interface EngagementScoreBreakdown {
  scores: EngagementFactorScores;
  reasons: string[];
}

export interface ScoredEngagementVariant extends HookTitleVariant, PlatformPostContent {
  score: EngagementScoreBreakdown;
}

export interface EngagementOptimizationResult {
  request: EngagementRequest;
  variants: ScoredEngagementVariant[];
  selectedVariant: ScoredEngagementVariant;
}
