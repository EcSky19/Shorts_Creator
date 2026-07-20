import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { ChildProcessWithoutNullStreams } from "node:child_process";
import { describe, expect, it } from "vitest";
import { loadProviderRuntimeConfig } from "../src/providers/config";
import { createProviderStageServices } from "../src/providers/factory";
import { FfmpegRenderingAdapter } from "../src/providers/render-provider.ffmpeg";
import { RenderManifest } from "../src/services";
import { MockScriptGenerationService } from "../src/services/script-generation.service";
import { MockVoiceSynthesisService } from "../src/services/voice-synthesis.service";

const TEST_OUTPUT_DIR = path.resolve(process.cwd(), "test-artifacts", "providers-local-ffmpeg");

const createRenderManifest = (): RenderManifest => ({
  request: {
    prompt: "tips for stronger hooks",
    platform: "shorts",
    durationSec: 30,
    brandPresetId: "brand-a",
    audience: "creators",
    tone: "educational",
    assets: [],
  },
  script: {
    scriptId: "script-1",
    provider: "mock-local",
    targetDurationSec: 30,
    fullText: "Hook. Body. CTA.",
    sections: [
      { label: "hook", text: "Hook." },
      { label: "body", text: "Body." },
      { label: "cta", text: "CTA." },
    ],
    wordCount: 3,
  },
  voice: {
    voiceTrackId: "voice-1",
    provider: "mock-local",
    audioUri: "mock://audio/voice-1.wav",
    durationSec: 30,
    sampleRate: 48_000,
    segments: [{ text: "Hook", startSec: 0, endSec: 5 }],
  },
  scenePlan: {
    scenePlanId: "scene-1",
    provider: "mock-local",
    scenes: [{ sceneId: "a", startSec: 0, endSec: 5, visualPrompt: "camera pan", voiceText: "Hook" }],
    durationSec: 30,
  },
  captions: {
    captionTrackId: "caption-1",
    provider: "mock-local",
    cues: [{ cueId: "cue-1", startSec: 0, endSec: 5, text: "Hook" }],
  },
  music: {
    musicTrackId: "music-1",
    provider: "mock-local",
    sourceUri: "mock://music/source.wav",
    normalizedUri: "mock://music/normalized.wav",
    targetLufs: -14,
    durationSec: 30,
  },
});

const createFakeChild = (): ChildProcessWithoutNullStreams => {
  const child = new EventEmitter() as ChildProcessWithoutNullStreams;
  Object.assign(child, {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
  return child;
};

describe("local ffmpeg provider mode", () => {
  it("loads local-ffmpeg provider config", () => {
    const config = loadProviderRuntimeConfig({
      PROVIDER_MODE: "local-ffmpeg",
      RENDER_FFMPEG_PATH: "C:\\ffmpeg\\bin\\ffmpeg.exe",
      RENDER_OUTPUT_DIR: ".\\renders-local",
      RENDER_NARRATION_ENGINE: "flite",
      RENDER_PIPER_PATH: "C:\\piper\\piper.exe",
      RENDER_PIPER_MODEL_PATH: ".\\models\\voice.onnx",
    });

    expect(config.mode).toBe("local-ffmpeg");
    expect(config.localFfmpeg.ffmpegPath).toBe("C:\\ffmpeg\\bin\\ffmpeg.exe");
    expect(config.localFfmpeg.outputDirectory).toBe(path.resolve(".\\renders-local"));
    expect(config.localFfmpeg.narrationEngine).toBe("flite");
    expect(config.localFfmpeg.piperPath).toBe("C:\\piper\\piper.exe");
    expect(config.localFfmpeg.piperModelPath).toBe(path.resolve(".\\models\\voice.onnx"));
  });

  it("wires mock script/voice and ffmpeg renderer in local-ffmpeg mode", () => {
    const services = createProviderStageServices(
      loadProviderRuntimeConfig({
        PROVIDER_MODE: "local-ffmpeg",
        RENDER_OUTPUT_DIR: TEST_OUTPUT_DIR,
      }),
    );

    expect(services.scriptGenerationService).toBeInstanceOf(MockScriptGenerationService);
    expect(services.voiceSynthesisService).toBeInstanceOf(MockVoiceSynthesisService);
    expect(services.renderingAdapter).toBeInstanceOf(FfmpegRenderingAdapter);
  });

  it("returns explicit missing ffmpeg error when executable is unavailable", async () => {
    const adapter = new FfmpegRenderingAdapter(
      { ffmpegPath: "missing-ffmpeg", outputDirectory: TEST_OUTPUT_DIR, narrationEngine: "flite" },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => {
            const err = new Error("missing") as NodeJS.ErrnoException;
            err.code = "ENOENT";
            child.emit("error", err);
          });
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("FFMPEG_NOT_FOUND");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("returns explicit process failure when ffmpeg exits non-zero", async () => {
    const adapter = new FfmpegRenderingAdapter(
      { ffmpegPath: "ffmpeg", outputDirectory: TEST_OUTPUT_DIR, narrationEngine: "flite" },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => {
            child.stderr.write("ffmpeg failed");
            child.emit("close", 1);
          });
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("FFMPEG_PROCESS_FAILED");
      expect(result.error.retriable).toBe(true);
    }
  });

  it("returns explicit error when ffmpeg lacks flite narration filter", async () => {
    const adapter = new FfmpegRenderingAdapter(
      { ffmpegPath: "ffmpeg", outputDirectory: TEST_OUTPUT_DIR, narrationEngine: "flite" },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => {
            child.stderr.write("No such filter: 'flite'");
            child.emit("close", 1);
          });
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("FFMPEG_FLITE_UNAVAILABLE");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("returns explicit invalid output error when ffmpeg exits 0 without output file", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "no-output");
    const adapter = new FfmpegRenderingAdapter(
      { ffmpegPath: "ffmpeg", outputDirectory, narrationEngine: "flite" },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => child.emit("close", 0));
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_RENDER_OUTPUT");
    }
  });

  it("returns file URI for created MP4 output in piper narration mode", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "success");
    const modelPath = path.join(outputDirectory, "models", "voice.onnx");
    const spawnCalls: { command: string; args: string[] }[] = [];
    const adapter = new FfmpegRenderingAdapter(
      {
        ffmpegPath: "ffmpeg",
        outputDirectory,
        narrationEngine: "piper",
        piperPath: "piper",
        piperModelPath: modelPath,
      },
      {
        spawnImpl: (command, args) => {
          spawnCalls.push({ command, args: [...args] });
          const child = createFakeChild();
          setImmediate(async () => {
            if (command === "piper") {
              const outputFileIndex = args.indexOf("--output_file");
              const wavPath = args[outputFileIndex + 1] as string;
              await fs.mkdir(path.dirname(wavPath), { recursive: true });
              await fs.writeFile(wavPath, "fake-wav-bytes");
              child.emit("close", 0);
              return;
            }

            const outputPath = args[args.length - 1] as string;
            await fs.mkdir(path.dirname(outputPath), { recursive: true });
            await fs.writeFile(outputPath, "fake-mp4-bytes");
            child.emit("close", 0);
          });
          return child;
        },
      },
    );

    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, "fake-model");

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.provider).toBe("ffmpeg-render-provider");
      expect(result.value.videoUri.startsWith("file:///")).toBe(true);
      const renderedPath = fileURLToPath(result.value.videoUri);
      expect(renderedPath.toLowerCase().endsWith(".mp4")).toBe(true);
      const narrationArtifactPath = renderedPath.replace(/\.mp4$/i, ".narration.txt");
      await expect(fs.readFile(narrationArtifactPath, "utf8")).resolves.toBe("Hook. Body. CTA.\n");
      const captionArtifactPath = renderedPath.replace(/\.mp4$/i, ".captions.ass");
      const captionArtifact = await fs.readFile(captionArtifactPath, "utf8");
      expect(captionArtifact).toContain("Style: Caption,Arial,76");
      expect(captionArtifact).toContain("Dialogue: 0,0:00:00.00,0:00:05.00,Caption");
    }

    expect(spawnCalls).toHaveLength(2);
    expect(spawnCalls[0]?.command).toBe("piper");
    expect(spawnCalls[0]?.args).toEqual(["--model", modelPath, "--output_file", expect.any(String)]);

    expect(spawnCalls[1]?.command).toBe("ffmpeg");
    const ffmpegArgs = spawnCalls[1]?.args ?? [];
    expect(ffmpegArgs).toContain("color=c=#0d1326:s=1080x1920:r=30:d=30");
    expect(ffmpegArgs).toContain("libx264");
    expect(ffmpegArgs).toContain("20");
    expect(ffmpegArgs).toContain("medium");
    expect(ffmpegArgs).toContain("6M");
    expect(ffmpegArgs).toContain("12M");
    expect(ffmpegArgs).toContain("aac");
    expect(ffmpegArgs).toContain("yuv420p");
    expect(ffmpegArgs).toContain("0:v:0");
    expect(ffmpegArgs).toContain("1:a:0");
    expect(ffmpegArgs).toContain("+faststart");
    expect(ffmpegArgs).toContain("-af");
    expect(ffmpegArgs).toContain("aresample=async=1:first_pts=0");
    expect(ffmpegArgs).toContain("-vf");
    const vfIndex = ffmpegArgs.indexOf("-vf");
    expect(vfIndex).toBeGreaterThan(-1);
    const vfFilter = ffmpegArgs[vfIndex + 1] ?? "";
    expect(vfFilter).toContain("scale=iw*1.03:ih*1.03");
    expect(vfFilter).toContain("crop=w=iw/1.03:h=ih/1.03");
    expect(vfFilter).toContain("format=yuv420p");
    expect(vfFilter).toContain("eq=contrast=1.05:brightness=0.01:saturation=1.12");
    expect(vfFilter).toContain("drawbox=");
    expect(vfFilter).toContain("vignette=PI/5:eval=frame");
    expect(vfFilter).toContain("noise=alls=6:allf=t");
    expect(vfFilter).toContain("subtitles='");
    expect(vfFilter).toContain(".captions.ass'");
    expect(vfFilter).toContain("lt(mod(t\\,");
    expect(vfFilter).toContain("between(t\\,0\\,5)");
  });

  it("writes clipped caption cues and burns them in for flite narration mode", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "flite-captions");
    const spawnCalls: { command: string; args: string[] }[] = [];
    const adapter = new FfmpegRenderingAdapter(
      { ffmpegPath: "ffmpeg", outputDirectory, narrationEngine: "flite" },
      {
        spawnImpl: (command, args) => {
          spawnCalls.push({ command, args: [...args] });
          const child = createFakeChild();
          setImmediate(async () => {
            const outputPath = args[args.length - 1] as string;
            await fs.mkdir(path.dirname(outputPath), { recursive: true });
            await fs.writeFile(outputPath, "fake-mp4-bytes");
            child.emit("close", 0);
          });
          return child;
        },
      },
    );

    const manifest = createRenderManifest();
    manifest.voice.durationSec = 5;
    manifest.captions.cues = [
      { cueId: "early", startSec: -2, endSec: 1.1, text: "  Hook now  " },
      { cueId: "late", startSec: 4.75, endSec: 12, text: "CTA\nnow" },
      { cueId: "skip", startSec: 5.5, endSec: 7, text: "skip me" },
    ];

    const result = await adapter.render(manifest);

    expect(result.ok).toBe(true);
    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0]?.command).toBe("ffmpeg");
    const ffmpegArgs = spawnCalls[0]?.args ?? [];
    const vfIndex = ffmpegArgs.indexOf("-vf");
    expect(vfIndex).toBeGreaterThan(-1);
    const vfFilter = ffmpegArgs[vfIndex + 1] ?? "";
    expect(vfFilter).toContain("subtitles='");

    if (result.ok) {
      const renderedPath = fileURLToPath(result.value.videoUri);
      const captionArtifactPath = renderedPath.replace(/\.mp4$/i, ".captions.ass");
      const captionArtifact = await fs.readFile(captionArtifactPath, "utf8");
      expect(captionArtifact).toContain("Dialogue: 0,0:00:00.00,0:00:01.10,Caption");
      expect(captionArtifact).toContain("Dialogue: 0,0:00:04.75,0:00:05.00,Caption");
      expect(captionArtifact).toContain("CTA\\Nnow");
      expect(captionArtifact).not.toContain("skip me");
    }
  });

  it("returns explicit narration error when sanitized narration text is empty", async () => {
    const manifest = createRenderManifest();
    manifest.script.fullText = "\u0007\u0008";
    const adapter = new FfmpegRenderingAdapter(
      { ffmpegPath: "ffmpeg", outputDirectory: TEST_OUTPUT_DIR, narrationEngine: "flite" },
      {
        spawnImpl: () => {
          throw new Error("spawn should not be called for empty narration");
        },
      },
    );

    const result = await adapter.render(manifest);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("EMPTY_NARRATION_TEXT");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("spawns piper via shell for cmd wrappers on Windows", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "piper-cmd-shell");
    const modelPath = path.join(outputDirectory, "models", "voice.onnx");
    const spawnCalls: Array<{ command: string; args: string[]; shell: boolean | undefined }> = [];
    const adapter = new FfmpegRenderingAdapter(
      {
        ffmpegPath: "ffmpeg",
        outputDirectory,
        narrationEngine: "piper",
        piperPath: "C:\\tools\\piper.cmd",
        piperModelPath: modelPath,
      },
      {
        spawnImpl: (command, args, options) => {
          spawnCalls.push({ command, args: [...args], shell: options?.shell as boolean | undefined });
          const child = createFakeChild();
          setImmediate(async () => {
            if (command === "C:\\tools\\piper.cmd") {
              const outputFileIndex = args.indexOf("--output_file");
              const wavPath = args[outputFileIndex + 1] as string;
              await fs.mkdir(path.dirname(wavPath), { recursive: true });
              await fs.writeFile(wavPath, "fake-wav-bytes");
              child.emit("close", 0);
              return;
            }

            const outputPath = args[args.length - 1] as string;
            await fs.mkdir(path.dirname(outputPath), { recursive: true });
            await fs.writeFile(outputPath, "fake-mp4-bytes");
            child.emit("close", 0);
          });
          return child;
        },
      },
    );

    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, "fake-model");

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(true);
    expect(spawnCalls).toHaveLength(2);
    expect(spawnCalls[0]?.command).toBe("C:\\tools\\piper.cmd");
    expect(spawnCalls[0]?.shell).toBe(true);
    expect(spawnCalls[1]?.command).toBe("ffmpeg");
  });

  it("accepts new mode value in provider config parser", () => {
    const config = loadProviderRuntimeConfig({ PROVIDER_MODE: "local-ffmpeg" });
    expect(config.mode).toBe("local-ffmpeg");
    expect(config.localFfmpeg.narrationEngine).toBe("piper");
  });

  it("returns explicit error when piper model is missing", async () => {
    const adapter = new FfmpegRenderingAdapter({
      ffmpegPath: "ffmpeg",
      outputDirectory: TEST_OUTPUT_DIR,
      narrationEngine: "piper",
      piperPath: "piper",
      piperModelPath: path.join(TEST_OUTPUT_DIR, "missing", "voice.onnx"),
    });

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PIPER_MODEL_NOT_FOUND");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("returns explicit missing piper error when executable is unavailable", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "piper-missing");
    const modelPath = path.join(outputDirectory, "voice.onnx");
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, "fake-model");

    const adapter = new FfmpegRenderingAdapter(
      {
        ffmpegPath: "ffmpeg",
        outputDirectory,
        narrationEngine: "piper",
        piperPath: "missing-piper",
        piperModelPath: modelPath,
      },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => {
            const err = new Error("missing") as NodeJS.ErrnoException;
            err.code = "ENOENT";
            child.emit("error", err);
          });
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PIPER_NOT_FOUND");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("returns explicit synthesis failure when piper exits non-zero", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "piper-failed");
    const modelPath = path.join(outputDirectory, "voice.onnx");
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, "fake-model");

    const adapter = new FfmpegRenderingAdapter(
      {
        ffmpegPath: "ffmpeg",
        outputDirectory,
        narrationEngine: "piper",
        piperPath: "piper",
        piperModelPath: modelPath,
      },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => {
            child.stderr.write("synthesis failure");
            child.emit("close", 2);
          });
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PIPER_SYNTHESIS_FAILED");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("returns explicit output-missing error when piper exits 0 without wav", async () => {
    const outputDirectory = path.join(TEST_OUTPUT_DIR, "piper-no-output");
    const modelPath = path.join(outputDirectory, "voice.onnx");
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, "fake-model");

    const adapter = new FfmpegRenderingAdapter(
      {
        ffmpegPath: "ffmpeg",
        outputDirectory,
        narrationEngine: "piper",
        piperPath: "piper",
        piperModelPath: modelPath,
      },
      {
        spawnImpl: () => {
          const child = createFakeChild();
          setImmediate(() => child.emit("close", 0));
          return child;
        },
      },
    );

    const result = await adapter.render(createRenderManifest());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PIPER_OUTPUT_MISSING");
      expect(result.error.retriable).toBe(false);
    }
  });

  it("cleans up test artifacts", async () => {
    await fs.rm(TEST_OUTPUT_DIR, { recursive: true, force: true });
  });
});
