import {
  EngagementOptimizationResult,
  EngagementPlatform,
  EngagementRequest,
  EngagementScoreBreakdown,
  HookTitleVariant,
  PlatformPostContent,
  ScoredEngagementVariant,
} from "./types";

const PLATFORM_CTA_DEFAULT: Record<EngagementPlatform, string> = {
  reels: "Save this Reel for later",
  shorts: "Subscribe for more Shorts",
  tiktok: "Follow for part 2",
};

const PLATFORM_BASE_HASHTAGS: Record<EngagementPlatform, string[]> = {
  reels: ["#reels", "#instagramreels", "#reelsvideo", "#contentcreator"],
  shorts: ["#shorts", "#youtubeshorts", "#shortvideo", "#learnontiktok"],
  tiktok: ["#tiktok", "#fyp", "#viralvideo", "#creator"],
};

const PLATFORM_HOOK_OPENERS: Record<EngagementPlatform, [string, string, string]> = {
  reels: ["Stop scrolling:", "Quick win:", "Real talk:"],
  shorts: ["Before you swipe:", "In under 60 seconds:", "Try this now:"],
  tiktok: ["POV:", "You need this:", "Wait for it:"],
};

const HOOK_POWER_TERMS = ["stop", "quick", "now", "today", "secret", "proven", "easy", "pov", "wait"];
const CTA_TERMS = ["follow", "save", "comment", "share", "subscribe", "try", "download", "check"];
const SCORE_WEIGHTS = {
  hookStrength: 0.32,
  clarity: 0.26,
  platformFit: 0.24,
  ctaStrength: 0.18,
} as const;

const clamp = (value: number, min = 0, max = 100): number => Math.min(max, Math.max(min, value));

const normalizeWhitespace = (text: string): string => text.replace(/\s+/g, " ").trim();

const toWords = (text: string): string[] =>
  normalizeWhitespace(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(" ")
    .filter(Boolean);

const toPascalTag = (text: string): string => {
  const words = toWords(text).slice(0, 2);
  if (words.length === 0) {
    return "CreatorTips";
  }
  const built = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return built.length > 24 ? built.slice(0, 24) : built;
};

const normalizeTopic = (topic: string): string => {
  const value = normalizeWhitespace(topic);
  return value.length > 0 ? value : "this idea";
};

const withPeriod = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

export function generateHookTitleVariants(request: EngagementRequest): HookTitleVariant[] {
  const topic = normalizeTopic(request.topic);
  const audience = request.audience ? normalizeWhitespace(request.audience) : "your audience";
  const [openA, openB, openC] = PLATFORM_HOOK_OPENERS[request.platform];

  const variants: HookTitleVariant[] = [
    {
      id: "variant-1",
      hook: `${openA} ${topic}`,
      title: `${topic} for ${audience}`,
    },
    {
      id: "variant-2",
      hook: `${openB} use this ${topic} framework`,
      title: `How to improve ${topic} fast`,
    },
    {
      id: "variant-3",
      hook: `${openC} this changes your ${topic} results`,
      title: `${topic}: practical steps that work`,
    },
  ];

  return variants.map((variant) => ({
    ...variant,
    hook: normalizeWhitespace(variant.hook),
    title: normalizeWhitespace(variant.title),
  }));
}

export function generatePlatformPostContent(
  request: EngagementRequest,
  variant: HookTitleVariant,
): PlatformPostContent {
  const topic = normalizeTopic(request.topic);
  const cta = normalizeWhitespace(request.cta ?? PLATFORM_CTA_DEFAULT[request.platform]);
  const tone = request.tone ? ` Tone: ${request.tone}.` : "";
  const caption = `${withPeriod(variant.hook)} ${withPeriod(`Title idea: ${variant.title}`)} ${withPeriod(
    `Main takeaway: ${topic}`,
  )}${tone} ${withPeriod(cta)}`;

  const keywordTags = (request.keywords ?? [])
    .map((keyword) => normalizeWhitespace(keyword))
    .filter((keyword) => keyword.length > 0)
    .slice(0, 3)
    .map((keyword) => `#${toPascalTag(keyword)}`);
  const topicTag = `#${toPascalTag(topic)}`;

  const hashtags = Array.from(
    new Set([...PLATFORM_BASE_HASHTAGS[request.platform], topicTag, ...keywordTags]),
  ).slice(0, request.platform === "shorts" ? 5 : 6);

  return {
    caption: normalizeWhitespace(caption),
    hashtags,
  };
}

export function scoreVariant(
  request: EngagementRequest,
  variant: HookTitleVariant,
  postContent: PlatformPostContent,
): EngagementScoreBreakdown {
  const reasons: string[] = [];
  const hookWords = toWords(variant.hook);
  const titleWords = toWords(variant.title);
  const captionWords = toWords(postContent.caption);
  const combinedTextWords = [...hookWords, ...titleWords, ...captionWords];

  const powerHits = HOOK_POWER_TERMS.filter((term) => hookWords.includes(term)).length;
  const hookLengthPenalty = Math.abs(hookWords.length - 9) * 4;
  const punctuationBoost = /[!?]/.test(variant.hook) ? 6 : 0;
  const hookStrength = clamp(62 + powerHits * 8 - hookLengthPenalty + punctuationBoost);
  reasons.push(`Hook uses ${powerHits} power terms and ${hookWords.length} words.`);

  const topicWords = toWords(normalizeTopic(request.topic));
  const titleLengthPenalty = Math.abs(titleWords.length - 7) * 5;
  const titleTopicMatches = topicWords.filter((word) => titleWords.includes(word)).length;
  const clarity = clamp(60 + titleTopicMatches * 10 - titleLengthPenalty);
  reasons.push(`Title matches ${titleTopicMatches} topic words.`);

  const platformHashtagFloor = request.platform === "shorts" ? 4 : 5;
  const hasBaseTag = PLATFORM_BASE_HASHTAGS[request.platform].some((tag) =>
    postContent.hashtags.includes(tag),
  );
  const hashtagCountDelta = Math.abs(postContent.hashtags.length - platformHashtagFloor);
  const platformFit = clamp(58 + (hasBaseTag ? 18 : 0) - hashtagCountDelta * 7);
  reasons.push(
    `Platform fit uses ${postContent.hashtags.length} hashtags and base-tag=${hasBaseTag ? "yes" : "no"}.`,
  );

  const ctaHits = CTA_TERMS.filter((term) => combinedTextWords.includes(term)).length;
  const explicitCtaBoost = request.cta ? 10 : 0;
  const ctaStrength = clamp(55 + ctaHits * 12 + explicitCtaBoost);
  reasons.push(`CTA strength found ${ctaHits} action terms.`);

  const total = clamp(
    hookStrength * SCORE_WEIGHTS.hookStrength +
      clarity * SCORE_WEIGHTS.clarity +
      platformFit * SCORE_WEIGHTS.platformFit +
      ctaStrength * SCORE_WEIGHTS.ctaStrength,
  );

  return {
    scores: {
      hookStrength,
      clarity,
      platformFit,
      ctaStrength,
      total,
    },
    reasons,
  };
}

export function selectBestVariant(variants: ScoredEngagementVariant[]): ScoredEngagementVariant {
  if (variants.length === 0) {
    throw new Error("Cannot select from an empty variant list.");
  }

  const sorted = [...variants].sort((a, b) => {
    if (b.score.scores.total !== a.score.scores.total) {
      return b.score.scores.total - a.score.scores.total;
    }
    if (b.score.scores.hookStrength !== a.score.scores.hookStrength) {
      return b.score.scores.hookStrength - a.score.scores.hookStrength;
    }
    if (b.score.scores.platformFit !== a.score.scores.platformFit) {
      return b.score.scores.platformFit - a.score.scores.platformFit;
    }
    if (b.score.scores.clarity !== a.score.scores.clarity) {
      return b.score.scores.clarity - a.score.scores.clarity;
    }
    return a.id.localeCompare(b.id);
  });

  return sorted[0];
}

export function optimizeEngagement(request: EngagementRequest): EngagementOptimizationResult {
  const variants = generateHookTitleVariants(request).map((variant) => {
    const postContent = generatePlatformPostContent(request, variant);
    const score = scoreVariant(request, variant, postContent);
    return {
      ...variant,
      ...postContent,
      score,
    };
  });

  return {
    request: {
      ...request,
      topic: normalizeTopic(request.topic),
    },
    variants,
    selectedVariant: selectBestVariant(variants),
  };
}
