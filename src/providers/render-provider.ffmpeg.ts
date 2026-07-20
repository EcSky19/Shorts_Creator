import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { RenderManifest, RenderedVideo, ServiceResult } from "../services";
import { RenderingAdapter } from "../services/rendering.adapter";
import { deterministicId } from "../services/utils";

const STAGE = "rendering";
const PROVIDER_NAME = "ffmpeg-render-provider";
const DEFAULT_FPS = 30;
const DEFAULT_AUDIO_SAMPLE_RATE = 48_000;
const SCENE_CUE_COLORS = ["#2ac3ff", "#ff5cab", "#7cf25a", "#ffc542", "#8b7dff", "#ff7b4d"] as const;
const MIN_CAPTION_DURATION_SEC = 0.08;

const PLATFORM_DIMENSIONS: Record<RenderManifest["request"]["platform"], [number, number]> = {
  tiktok: [1080, 1920],
  reels: [1080, 1920],
  shorts: [1080, 1920],
};

interface FfmpegRendererSettings {
  ffmpegPath: string;
  outputDirectory: string;
  narrationEngine?: "piper" | "flite";
  piperPath?: string;
  piperModelPath?: string;
}

interface FfmpegRendererDeps {
  spawnImpl?: typeof spawn;
}

const validateRenderManifest = (manifest: RenderManifest): void => {
  if (!manifest.script.fullText.trim()) {
    throw new Error("RenderManifest.script.fullText must be non-empty.");
  }
  if (manifest.scenePlan.scenes.length === 0) {
    throw new Error("RenderManifest.scenePlan.scenes must contain at least one scene.");
  }
  if (manifest.captions.cues.length === 0) {
    throw new Error("RenderManifest.captions.cues must contain at least one caption cue.");
  }
};

const buildRenderId = (manifest: RenderManifest): string =>
  deterministicId(
    "render",
    `${manifest.request.brandPresetId}:${manifest.request.prompt}:${manifest.voice.voiceTrackId}:ffmpeg`,
  );

const sanitizeNarrationText = (scriptText: string): string =>
  scriptText
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const sanitizeCaptionText = (captionText: string): string =>
  captionText
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();

const escapeLavfiText = (text: string): string =>
  text
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/:/g, "\\:")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");

const escapeAssText = (text: string): string =>
  text
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\n/g, "\\N");

const escapeFilterPath = (value: string): string =>
  value
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/,/g, "\\,")
    .replace(/'/g, "\\'");

const formatSeconds = (value: number): string => Number(value.toFixed(2)).toString();

const formatAssTimestamp = (value: number): string => {
  const clamped = Math.max(0, value);
  const totalCentiseconds = Math.round(clamped * 100);
  const hours = Math.floor(totalCentiseconds / 360000);
  const minutes = Math.floor((totalCentiseconds % 360000) / 6000);
  const seconds = Math.floor((totalCentiseconds % 6000) / 100);
  const centiseconds = totalCentiseconds % 100;
  return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}.${centiseconds
    .toString()
    .padStart(2, "0")}`;
};

const buildBaseVideoSource = (width: number, height: number, durationSec: number): string =>
  `color=c=#0d1326:s=${width}x${height}:r=${DEFAULT_FPS}:d=${durationSec.toString()}`;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const buildCaptionAss = (manifest: RenderManifest, durationSec: number): string => {
  const cues = manifest.captions.cues
    .map((cue) => {
      const text = sanitizeCaptionText(cue.text);
      if (!text) {
        return undefined;
      }
      const start = Math.max(0, Math.min(cue.startSec, durationSec));
      if (start >= durationSec) {
        return undefined;
      }
      const maxEnd = Math.min(cue.endSec, durationSec);
      let end = Math.max(start, maxEnd);
      if (end - start < MIN_CAPTION_DURATION_SEC) {
        end = Math.min(durationSec, start + MIN_CAPTION_DURATION_SEC);
      }
      if (end <= start) {
        return undefined;
      }
      return { start, end, text };
    })
    .filter((cue): cue is { start: number; end: number; text: string } => cue !== undefined);

  const events = cues
    .map(
      (cue) =>
        `Dialogue: 0,${formatAssTimestamp(cue.start)},${formatAssTimestamp(cue.end)},Caption,,0,0,0,,${escapeAssText(
          cue.text,
        )}`,
    )
    .join("\n");

  return `[Script Info]
ScriptType: v4.00+
WrapStyle: 2
PlayResX: 1080
PlayResY: 1920
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Arial,76,&H00FFFFFF,&H00FFFFFF,&H00302018,&H96000000,-1,0,0,0,100,100,0,0,1,4.2,1,2,74,74,210,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}`;
};

const buildSceneCueFilter = (manifest: RenderManifest, durationSec: number, captionAssPath: string): string => {
  const beatCadenceSec = clamp(durationSec / 24, 1.1, 1.8);
  const sweepCadenceSec = clamp(beatCadenceSec * 1.35, 1.45, 2.1);
  const beatFlashWindowSec = Number((beatCadenceSec * 0.22).toFixed(2));
  const sweepWindowSec = Number((sweepCadenceSec * 0.34).toFixed(2));
  const sceneFilters = manifest.scenePlan.scenes.flatMap((scene, index) => {
    const start = Math.max(0, Math.min(scene.startSec, durationSec));
    const end = Math.max(start + 0.01, Math.min(scene.endSec, durationSec));
    const sceneDuration = Math.max(0.1, end - start);
    const color = SCENE_CUE_COLORS[index % SCENE_CUE_COLORS.length];
    const enableExpr = `between(t\\,${formatSeconds(start)}\\,${formatSeconds(end)})`;
    const accentWindow = formatSeconds(Math.min(0.95, sceneDuration * 0.32));
    const accentExpr = `between(t\\,${formatSeconds(start)}\\,${formatSeconds(start + Number(accentWindow))})`;
    return [
      `drawbox=x=0:y=ih*0.66:w=iw:h=ih*0.34:color=${color}@0.12:t=fill:enable='${enableExpr}'`,
      `drawbox=x=48:y=ih-172:w=iw-96:h=6:color=${color}@0.75:t=fill:enable='${enableExpr}'`,
      `drawbox=x='48+((iw-180)*abs(sin((t-${formatSeconds(start)})*${formatSeconds(1.4 / sceneDuration)})))':y=ih-186:w=28:h=28:color=${color}@0.6:t=fill:enable='${enableExpr}'`,
      `drawbox=x=0:y=0:w=iw:h=14:color=${color}@0.32:t=fill:enable='${accentExpr}'`,
      `drawbox=x='(iw*0.36)+(iw*0.12*sin((t-${formatSeconds(start)})*6.8))':y=ih*0.59:w=iw*0.28:h=ih*0.015:color=${color}@0.24:t=fill:enable='${accentExpr}'`,
    ];
  });

  return [
    "scale=iw*1.03:ih*1.03",
    "crop=w=iw/1.03:h=ih/1.03:x='(iw-iw/1.03)*(0.5+0.5*sin(t*0.37))':y='(ih-ih/1.03)*(0.5+0.5*cos(t*0.31))'",
    "drawbox=x=0:y=0:w=iw:h=ih*0.44:color=#162a57@0.98:t=fill",
    "drawbox=x=0:y=ih*0.44:w=iw:h=ih*0.32:color=#1f3f71@0.94:t=fill",
    "drawbox=x=0:y=ih*0.76:w=iw:h=ih*0.24:color=#3d2454@0.92:t=fill",
    "drawbox=x='mod(t*130\\,iw+220)-220':y=0:w=220:h=ih:color=white@0.04:t=fill",
    "drawbox=x='iw-mod(t*88\\,iw+180)':y=0:w=180:h=ih:color=#9ed3ff@0.03:t=fill",
    `drawbox=x=0:y=0:w=iw:h=ih*0.68:color=white@0.045:t=fill:enable='lt(mod(t\\,${formatSeconds(beatCadenceSec)})\\,${formatSeconds(beatFlashWindowSec)})'`,
    `drawbox=x='mod(t*115\\,iw+340)-340':y=0:w=340:h=ih:color=white@0.06:t=fill:enable='lt(mod(t\\,${formatSeconds(sweepCadenceSec)})\\,${formatSeconds(sweepWindowSec)})'`,
    `drawbox=x=0:y=ih*0.7:w=iw:h=ih*0.3:color=#8fc2ff@0.03:t=fill:enable='lt(mod(t+${formatSeconds(beatCadenceSec / 2)}\\,${formatSeconds(beatCadenceSec)})\\,${formatSeconds(beatFlashWindowSec)})'`,
    ...sceneFilters,
    "vignette=PI/5:eval=frame",
    "noise=alls=6:allf=t",
    `subtitles='${escapeFilterPath(captionAssPath)}'`,
    "eq=contrast=1.05:brightness=0.01:saturation=1.12",
    "format=yuv420p",
  ].join(",");
};

const toServiceError = (
  code: string,
  message: string,
  retriable: boolean,
  details?: Record<string, unknown>,
): ServiceResult<RenderedVideo> => ({
  ok: false,
  error: {
    stage: STAGE,
    code,
    message,
    retriable,
    details,
  },
});

export class FfmpegRenderingAdapter implements RenderingAdapter {
  private readonly spawnImpl: typeof spawn;
  private readonly resolvedSettings: Required<FfmpegRendererSettings>;

  constructor(
    private readonly settings: FfmpegRendererSettings,
    deps?: FfmpegRendererDeps,
  ) {
    this.spawnImpl = deps?.spawnImpl ?? spawn;
    this.resolvedSettings = {
      ffmpegPath: settings.ffmpegPath,
      outputDirectory: settings.outputDirectory,
      narrationEngine: settings.narrationEngine ?? "piper",
      piperPath: settings.piperPath ?? "piper",
      piperModelPath:
        settings.piperModelPath ?? path.resolve(process.cwd(), "models", "piper", "en_US-lessac-medium.onnx"),
    };
  }

  async render(manifest: RenderManifest): Promise<ServiceResult<RenderedVideo>> {
    try {
      validateRenderManifest(manifest);
    } catch (error) {
      return toServiceError(
        "INVALID_RENDER_REQUEST",
        error instanceof Error ? error.message : "Invalid render manifest.",
        false,
      );
    }

    const [width, height] = PLATFORM_DIMENSIONS[manifest.request.platform];
    const durationSec = Number(Math.max(0.1, manifest.voice.durationSec).toFixed(2));
    const renderId = buildRenderId(manifest);
    const outputDirectory = path.resolve(this.resolvedSettings.outputDirectory);
    const outputPath = path.join(outputDirectory, `${renderId}.mp4`);
    const narrationPath = path.join(outputDirectory, `${renderId}.narration.txt`);
    const narrationWavPath = path.join(outputDirectory, `${renderId}.narration.wav`);
    const captionAssPath = path.join(outputDirectory, `${renderId}.captions.ass`);
    const narrationText = sanitizeNarrationText(manifest.script.fullText);

    if (!narrationText) {
      return toServiceError(
        "EMPTY_NARRATION_TEXT",
        "Narration text is empty after sanitization.",
        false,
        { scriptId: manifest.script.scriptId },
      );
    }

    try {
      await fs.mkdir(outputDirectory, { recursive: true });
    } catch (error) {
      return toServiceError(
        "RENDER_OUTPUT_DIRECTORY_ERROR",
        `Failed to prepare render output directory "${outputDirectory}".`,
        false,
        { error: error instanceof Error ? error.message : String(error) },
      );
    }

    try {
      await fs.writeFile(narrationPath, `${narrationText}\n`, "utf8");
    } catch (error) {
      return toServiceError(
        "NARRATION_ARTIFACT_WRITE_ERROR",
        `Failed to write narration artifact at "${narrationPath}".`,
        false,
        { error: error instanceof Error ? error.message : String(error), narrationPath },
      );
    }

    const captionAss = buildCaptionAss(manifest, durationSec);
    try {
      await fs.writeFile(captionAssPath, captionAss, "utf8");
    } catch (error) {
      return toServiceError(
        "CAPTION_ARTIFACT_WRITE_ERROR",
        `Failed to write caption artifact at "${captionAssPath}".`,
        false,
        { error: error instanceof Error ? error.message : String(error), captionAssPath },
      );
    }

    if (this.resolvedSettings.narrationEngine === "piper") {
      let modelStats;
      try {
        modelStats = await fs.stat(path.resolve(this.resolvedSettings.piperModelPath));
      } catch (error) {
        return toServiceError(
          "PIPER_MODEL_NOT_FOUND",
          `Piper model file was not found at "${this.resolvedSettings.piperModelPath}".`,
          false,
          {
            piperModelPath: this.resolvedSettings.piperModelPath,
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
      if (!modelStats.isFile()) {
        return toServiceError(
          "PIPER_MODEL_NOT_FOUND",
          `Piper model path "${this.resolvedSettings.piperModelPath}" is not a file.`,
          false,
          { piperModelPath: this.resolvedSettings.piperModelPath },
        );
      }

      const piperResult = await this.runPiper(narrationText, narrationWavPath);
      if (!piperResult.ok) {
        return piperResult;
      }
    }

    const ffmpegResult =
      this.resolvedSettings.narrationEngine === "piper"
        ? await this.runFfmpegWithNarrationWav(
            outputPath,
            narrationWavPath,
            width,
            height,
            durationSec,
            buildSceneCueFilter(manifest, durationSec, captionAssPath),
          )
        : await this.runFfmpegWithFlite(
            outputPath,
            width,
            height,
            durationSec,
            narrationText,
            buildSceneCueFilter(manifest, durationSec, captionAssPath),
          );
    if (!ffmpegResult.ok) {
      return ffmpegResult;
    }

    let stats;
    try {
      stats = await fs.stat(outputPath);
    } catch (error) {
      return toServiceError(
        "INVALID_RENDER_OUTPUT",
        `FFmpeg finished but output file was not created at "${outputPath}".`,
        false,
        { error: error instanceof Error ? error.message : String(error) },
      );
    }

    if (!stats.isFile() || stats.size <= 0) {
      return toServiceError(
        "INVALID_RENDER_OUTPUT",
        `FFmpeg output at "${outputPath}" is invalid.`,
        false,
        { sizeBytes: stats.size },
      );
    }

    return {
      ok: true,
      value: {
        renderId,
        provider: PROVIDER_NAME,
        videoUri: pathToFileURL(outputPath).toString(),
        width,
        height,
        durationSec,
        fps: DEFAULT_FPS,
      },
    };
  }

  private async runPiper(
    narrationText: string,
    narrationWavPath: string,
  ): Promise<ServiceResult<RenderedVideo> | { ok: true }> {
    const args = ["--model", this.resolvedSettings.piperModelPath, "--output_file", narrationWavPath];
    const piperPath = this.resolvedSettings.piperPath;
    const useShell = /\.(cmd|bat)$/i.test(piperPath);
    return new Promise((resolve) => {
      const child = this.spawnImpl(piperPath, args, { stdio: ["pipe", "ignore", "pipe"], shell: useShell });
      let stderr = "";

      child.stderr?.on("data", (chunk: Buffer | string) => {
        stderr += chunk.toString();
      });

      child.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
          resolve(
            toServiceError(
              "PIPER_NOT_FOUND",
              `Piper executable "${this.resolvedSettings.piperPath}" was not found.`,
              false,
              { piperPath: this.resolvedSettings.piperPath },
            ),
          );
          return;
        }
        resolve(
          toServiceError(
            "PIPER_PROCESS_ERROR",
            `Failed to start Piper process with "${this.resolvedSettings.piperPath}".`,
            true,
            { error: error.message },
          ),
        );
      });

      child.on("close", async (code) => {
        if (code !== 0) {
          resolve(
            toServiceError("PIPER_SYNTHESIS_FAILED", `Piper exited with code ${code}.`, false, {
              exitCode: code,
              stderr: stderr.trim() || undefined,
            }),
          );
          return;
        }
        try {
          const stats = await fs.stat(narrationWavPath);
          if (!stats.isFile() || stats.size <= 0) {
            resolve(
              toServiceError(
                "PIPER_OUTPUT_MISSING",
                `Piper synthesis completed but narration WAV is invalid at "${narrationWavPath}".`,
                false,
                { narrationWavPath, sizeBytes: stats.size },
              ),
            );
            return;
          }
        } catch (error) {
          resolve(
            toServiceError(
              "PIPER_OUTPUT_MISSING",
              `Piper synthesis completed but narration WAV was not created at "${narrationWavPath}".`,
              false,
              { narrationWavPath, error: error instanceof Error ? error.message : String(error) },
            ),
          );
          return;
        }
        resolve({ ok: true });
      });

      child.stdin?.write(`${narrationText}\n`);
      child.stdin?.end();
    });
  }

  private async runFfmpegWithFlite(
    outputPath: string,
    width: number,
    height: number,
    durationSec: number,
    narrationText: string,
    videoFilter: string,
  ): Promise<ServiceResult<RenderedVideo> | { ok: true }> {
    const narrationFilterText = escapeLavfiText(narrationText);
    const args = [
      "-y",
      "-f",
      "lavfi",
      "-i",
      buildBaseVideoSource(width, height, durationSec),
      "-f",
      "lavfi",
      "-i",
      `flite=text='${narrationFilterText}':voice=slt`,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-t",
      durationSec.toString(),
      "-shortest",
      "-vf",
      videoFilter,
      "-c:v",
      "libx264",
      "-crf",
      "20",
      "-preset",
      "medium",
      "-maxrate",
      "6M",
      "-bufsize",
      "12M",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-ar",
      DEFAULT_AUDIO_SAMPLE_RATE.toString(),
      "-ac",
      "1",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    return this.runFfmpeg(args);
  }

  private async runFfmpegWithNarrationWav(
    outputPath: string,
    narrationWavPath: string,
    width: number,
    height: number,
    durationSec: number,
    videoFilter: string,
  ): Promise<ServiceResult<RenderedVideo> | { ok: true }> {
    const args = [
      "-y",
      "-f",
      "lavfi",
      "-i",
      buildBaseVideoSource(width, height, durationSec),
      "-i",
      narrationWavPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-t",
      durationSec.toString(),
      "-vf",
      videoFilter,
      "-c:v",
      "libx264",
      "-crf",
      "20",
      "-preset",
      "medium",
      "-maxrate",
      "6M",
      "-bufsize",
      "12M",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-af",
      "aresample=async=1:first_pts=0",
      "-ar",
      DEFAULT_AUDIO_SAMPLE_RATE.toString(),
      "-ac",
      "1",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    return this.runFfmpeg(args);
  }

  private async runFfmpeg(args: string[]): Promise<ServiceResult<RenderedVideo> | { ok: true }> {
    return new Promise((resolve) => {
      const child = this.spawnImpl(this.resolvedSettings.ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
      let stderr = "";

      child.stderr?.on("data", (chunk: Buffer | string) => {
        stderr += chunk.toString();
      });

      child.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
          resolve(
            toServiceError(
              "FFMPEG_NOT_FOUND",
              `FFmpeg executable "${this.resolvedSettings.ffmpegPath}" was not found.`,
              false,
              { ffmpegPath: this.resolvedSettings.ffmpegPath },
            ),
          );
          return;
        }
        resolve(
          toServiceError(
            "FFMPEG_PROCESS_ERROR",
            `Failed to start FFmpeg process with "${this.resolvedSettings.ffmpegPath}".`,
            true,
            { error: error.message },
          ),
        );
      });

      child.on("close", (code) => {
        if (code === 0) {
          resolve({ ok: true });
          return;
        }
        const sanitizedStderr = stderr.trim();
        if (/No such filter:\s*'flite'/i.test(sanitizedStderr)) {
          resolve(
            toServiceError(
              "FFMPEG_FLITE_UNAVAILABLE",
              "FFmpeg is missing the flite filter required for narration synthesis.",
              false,
              { exitCode: code, stderr: sanitizedStderr || undefined },
            ),
          );
          return;
        }
        resolve(
          toServiceError(
            "FFMPEG_PROCESS_FAILED",
            `FFmpeg exited with code ${code}.`,
            true,
            { exitCode: code, stderr: sanitizedStderr || undefined },
          ),
        );
      });
    });
  }
}
