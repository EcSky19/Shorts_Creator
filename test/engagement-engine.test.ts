import { describe, expect, it } from "vitest";
import {
  EngagementRequest,
  optimizeEngagement,
  selectBestVariant,
  generateHookTitleVariants,
  generatePlatformPostContent,
  scoreVariant,
} from "../src/engagement";

describe("engagement engine", () => {
  const baseRequest: EngagementRequest = {
    topic: "creator retention",
    platform: "tiktok",
    audience: "new creators",
    tone: "educational",
    keywords: ["watch time", "editing workflow"],
  };

  it("generates exactly 3 variants and selects the highest scored entry", () => {
    const result = optimizeEngagement(baseRequest);
    expect(result.variants).toHaveLength(3);

    const highest = [...result.variants].sort((a, b) => b.score.scores.total - a.score.scores.total)[0];
    expect(result.selectedVariant.id).toBe(highest.id);
  });

  it("applies deterministic tie-break logic after equal totals", () => {
    const selected = selectBestVariant([
      {
        id: "variant-b",
        hook: "hook",
        title: "title",
        caption: "caption",
        hashtags: ["#tiktok"],
        score: {
          scores: { total: 80, hookStrength: 70, clarity: 70, platformFit: 70, ctaStrength: 70 },
          reasons: [],
        },
      },
      {
        id: "variant-a",
        hook: "hook",
        title: "title",
        caption: "caption",
        hashtags: ["#tiktok"],
        score: {
          scores: { total: 80, hookStrength: 70, clarity: 70, platformFit: 70, ctaStrength: 70 },
          reasons: [],
        },
      },
      {
        id: "variant-c",
        hook: "hook",
        title: "title",
        caption: "caption",
        hashtags: ["#tiktok"],
        score: {
          scores: { total: 80, hookStrength: 71, clarity: 60, platformFit: 60, ctaStrength: 60 },
          reasons: [],
        },
      },
    ]);

    expect(selected.id).toBe("variant-c");
  });

  it("falls back empty topics and remains deterministic across calls", () => {
    const request: EngagementRequest = {
      topic: "   ",
      platform: "reels",
      tone: "ugc",
    };
    const runA = optimizeEngagement(request);
    const runB = optimizeEngagement(request);

    expect(runA.request.topic).toBe("this idea");
    expect(runA).toEqual(runB);
  });

  it("produces platform-aware hashtag sets and transparent scoring factors", () => {
    const request: EngagementRequest = {
      topic: "youtube growth",
      platform: "shorts",
      cta: "Subscribe and comment your niche",
      keywords: ["thumbnail strategy"],
    };
    const variant = generateHookTitleVariants(request)[1];
    const post = generatePlatformPostContent(request, variant);
    const score = scoreVariant(request, variant, post);

    expect(post.hashtags).toContain("#shorts");
    expect(post.hashtags.length).toBeLessThanOrEqual(5);
    expect(score.scores.total).toBeGreaterThanOrEqual(0);
    expect(score.scores.total).toBeLessThanOrEqual(100);
    expect(score.reasons.length).toBeGreaterThanOrEqual(4);
  });

  it("throws when selecting from an empty variant list", () => {
    expect(() => selectBestVariant([])).toThrow("Cannot select from an empty variant list.");
  });
});
