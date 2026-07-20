import { describe, expect, it } from "vitest";
import { loadProviderRuntimeConfig } from "../src/providers/config";
import { createProviderStageServices } from "../src/providers/factory";
import { FfmpegRenderingAdapter } from "../src/providers/render-provider.ffmpeg";
import { GeminiStorytellerScriptGenerationService } from "../src/providers/script-provider.gemini";
import { MockVoiceSynthesisService } from "../src/services/voice-synthesis.service";

describe("creator-stack provider mode", () => {
  it("loads creator-stack config including Gemini settings", () => {
    const config = loadProviderRuntimeConfig({
      PROVIDER_MODE: "creator-stack",
      GEMINI_SCRIPT_PROVIDER_API_KEY: "gemini-key",
      GEMINI_SCRIPT_PROVIDER_MODEL: "gemini-2.5-pro",
      GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES: "gemini-2.5-flash-lite, gemini-2.5-flash, gemini-2.5-flash-lite",
      GEMINI_SCRIPT_PROVIDER_BASE_URL: "https://generativelanguage.googleapis.com",
      RENDER_NARRATION_ENGINE: "piper",
      RENDER_PIPER_PATH: "C:\\piper\\piper.exe",
      RENDER_PIPER_MODEL_PATH: ".\\models\\stack-voice.onnx",
    });

    expect(config.mode).toBe("creator-stack");
    expect(config.geminiScript.apiKey).toBe("gemini-key");
    expect(config.geminiScript.model).toBe("gemini-2.5-pro");
    expect(config.geminiScript.modelCandidates).toEqual(["gemini-2.5-flash-lite", "gemini-2.5-flash"]);
    expect(config.geminiScript.baseUrl).toBe("https://generativelanguage.googleapis.com");
    expect(config.localFfmpeg.narrationEngine).toBe("piper");
    expect(config.localFfmpeg.piperPath).toBe("C:\\piper\\piper.exe");
  });

  it("wires Gemini script generation with local voice/render stack", () => {
    const services = createProviderStageServices(
      loadProviderRuntimeConfig({
        PROVIDER_MODE: "creator-stack",
        GEMINI_SCRIPT_PROVIDER_API_KEY: "gemini-key",
        GEMINI_SCRIPT_PROVIDER_MODEL: "gemini-2.5-flash",
      }),
    );

    expect(services.scriptGenerationService).toBeInstanceOf(GeminiStorytellerScriptGenerationService);
    expect(services.voiceSynthesisService).toBeInstanceOf(MockVoiceSynthesisService);
    expect(services.renderingAdapter).toBeInstanceOf(FfmpegRenderingAdapter);
  });

  it("requires Gemini API key and model in creator-stack mode", () => {
    expect(() =>
      loadProviderRuntimeConfig({
        PROVIDER_MODE: "creator-stack",
      }),
    ).toThrow(/GEMINI_SCRIPT_PROVIDER_API_KEY is required/);
    expect(() =>
      loadProviderRuntimeConfig({
        PROVIDER_MODE: "creator-stack",
        GEMINI_SCRIPT_PROVIDER_API_KEY: "gemini-key",
      }),
    ).toThrow(/GEMINI_SCRIPT_PROVIDER_MODEL is required/);
  });

  it("rejects empty Gemini model candidate list values", () => {
    expect(() =>
      loadProviderRuntimeConfig({
        PROVIDER_MODE: "creator-stack",
        GEMINI_SCRIPT_PROVIDER_API_KEY: "gemini-key",
        GEMINI_SCRIPT_PROVIDER_MODEL: "gemini-2.5-flash",
        GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES: " , , ",
      }),
    ).toThrow(/GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES/i);
  });
});
