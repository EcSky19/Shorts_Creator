import path from "node:path";

export type ProviderMode = "mock" | "production" | "local-ffmpeg" | "creator-stack";
type LocalNarrationEngine = "piper" | "flite";

export interface ProviderHttpSettings {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  retryCount: number;
}

export interface GeminiScriptProviderSettings {
  apiKey: string;
  model: string;
  modelCandidates?: string[];
  baseUrl: string;
  timeoutMs: number;
  retryCount: number;
}

export interface ProviderRuntimeConfig {
  mode: ProviderMode;
  allowMockFallback: boolean;
  script: ProviderHttpSettings;
  voice: ProviderHttpSettings;
  render: ProviderHttpSettings;
  geminiScript: GeminiScriptProviderSettings;
  localFfmpeg: {
    ffmpegPath: string;
    outputDirectory: string;
    narrationEngine: LocalNarrationEngine;
    piperPath: string;
    piperModelPath: string;
  };
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_RETRY_COUNT = 1;
const DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest";
const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";

const parseMode = (value: string | undefined): ProviderMode => {
  if (!value) {
    return "mock";
  }
  if (value === "mock" || value === "production" || value === "local-ffmpeg" || value === "creator-stack") {
    return value;
  }
  throw new Error(
    `Invalid PROVIDER_MODE "${value}". Expected "mock", "production", "local-ffmpeg", or "creator-stack".`,
  );
};

const parseBoolean = (raw: string | undefined, key: string, fallback: boolean): boolean => {
  if (raw === undefined) {
    return fallback;
  }
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  throw new Error(`Invalid ${key} "${raw}". Expected "true" or "false".`);
};

const parseInteger = (
  raw: string | undefined,
  key: string,
  fallback: number,
  min: number,
): number => {
  if (raw === undefined) {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min) {
    throw new Error(`Invalid ${key} "${raw}". Expected an integer >= ${min}.`);
  }
  return value;
};

const parseRequiredString = (raw: string | undefined, key: string, mode: ProviderMode): string => {
  if (!raw || raw.trim().length === 0) {
    throw new Error(`${key} is required when PROVIDER_MODE=${mode}.`);
  }
  return raw.trim();
};

const parseBaseUrl = (raw: string | undefined, key: string, required: boolean): string => {
  if (!required && (!raw || raw.trim().length === 0)) {
    return "http://localhost";
  }
  const candidate = required ? parseRequiredString(raw, key, "production") : raw!.trim();
  try {
    const url = new URL(candidate);
    return url.href.replace(/\/$/, "");
  } catch {
    throw new Error(`Invalid ${key} "${candidate}". Expected an absolute URL.`);
  }
};

const parseApiKey = (raw: string | undefined, key: string, required: boolean): string => {
  if (!required && (!raw || raw.trim().length === 0)) {
    return "mock-api-key";
  }
  return required ? parseRequiredString(raw, key, "production") : raw!.trim();
};

const parseOptionalString = (raw: string | undefined, fallback: string): string => {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }
  return raw.trim();
};

const parseOptionalStringList = (raw: string | undefined, key: string): string[] | undefined => {
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }
  const values = raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (values.length === 0) {
    throw new Error(`Invalid ${key} "${raw}". Expected a comma-separated list with at least one model.`);
  }
  return Array.from(new Set(values));
};

const parseOutputDirectory = (raw: string | undefined): string => {
  const candidate = parseOptionalString(raw, path.resolve(process.cwd(), "renders"));
  return path.resolve(candidate);
};

const parsePiperModelPath = (raw: string | undefined): string => {
  const candidate = parseOptionalString(
    raw,
    path.resolve(process.cwd(), "models", "piper", "en_US-lessac-medium.onnx"),
  );
  return path.resolve(candidate);
};

const parseNarrationEngine = (raw: string | undefined): LocalNarrationEngine => {
  if (!raw || raw.trim().length === 0) {
    return "piper";
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "piper" || normalized === "flite") {
    return normalized;
  }
  throw new Error(`Invalid RENDER_NARRATION_ENGINE "${raw}". Expected "piper" or "flite".`);
};

const parseAbsoluteUrl = (raw: string | undefined, key: string, fallback: string): string => {
  const candidate = parseOptionalString(raw, fallback);
  try {
    const url = new URL(candidate);
    return url.href.replace(/\/$/, "");
  } catch {
    throw new Error(`Invalid ${key} "${candidate}". Expected an absolute URL.`);
  }
};

const parseProviderHttpSettings = (
  env: NodeJS.ProcessEnv,
  prefix: "SCRIPT_PROVIDER" | "VOICE_PROVIDER" | "RENDER_PROVIDER",
  required: boolean,
): ProviderHttpSettings => ({
  baseUrl: parseBaseUrl(env[`${prefix}_BASE_URL`], `${prefix}_BASE_URL`, required),
  apiKey: parseApiKey(env[`${prefix}_API_KEY`], `${prefix}_API_KEY`, required),
  timeoutMs: parseInteger(env[`${prefix}_TIMEOUT_MS`], `${prefix}_TIMEOUT_MS`, DEFAULT_TIMEOUT_MS, 1),
  retryCount: parseInteger(env[`${prefix}_RETRY_COUNT`], `${prefix}_RETRY_COUNT`, DEFAULT_RETRY_COUNT, 0),
});

const parseGeminiScriptSettings = (
  env: NodeJS.ProcessEnv,
  mode: ProviderMode,
): GeminiScriptProviderSettings => {
  const required = mode === "creator-stack";
  return {
    apiKey: required
      ? parseRequiredString(env.GEMINI_SCRIPT_PROVIDER_API_KEY, "GEMINI_SCRIPT_PROVIDER_API_KEY", mode)
      : parseApiKey(env.GEMINI_SCRIPT_PROVIDER_API_KEY, "GEMINI_SCRIPT_PROVIDER_API_KEY", false),
    model: required
      ? parseRequiredString(env.GEMINI_SCRIPT_PROVIDER_MODEL, "GEMINI_SCRIPT_PROVIDER_MODEL", mode)
      : parseOptionalString(env.GEMINI_SCRIPT_PROVIDER_MODEL, DEFAULT_GEMINI_MODEL),
    modelCandidates: parseOptionalStringList(
      env.GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES,
      "GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES",
    ),
    baseUrl: parseAbsoluteUrl(
      env.GEMINI_SCRIPT_PROVIDER_BASE_URL,
      "GEMINI_SCRIPT_PROVIDER_BASE_URL",
      DEFAULT_GEMINI_BASE_URL,
    ),
    timeoutMs: parseInteger(
      env.GEMINI_SCRIPT_PROVIDER_TIMEOUT_MS,
      "GEMINI_SCRIPT_PROVIDER_TIMEOUT_MS",
      DEFAULT_TIMEOUT_MS,
      1,
    ),
    retryCount: parseInteger(
      env.GEMINI_SCRIPT_PROVIDER_RETRY_COUNT,
      "GEMINI_SCRIPT_PROVIDER_RETRY_COUNT",
      DEFAULT_RETRY_COUNT,
      0,
    ),
  };
};

export const loadProviderRuntimeConfig = (env: NodeJS.ProcessEnv = process.env): ProviderRuntimeConfig => {
  const mode = parseMode(env.PROVIDER_MODE);
  const requiresHttpSettings = mode === "production";

  return {
    mode,
    allowMockFallback: parseBoolean(env.PROVIDER_ALLOW_MOCK_FALLBACK, "PROVIDER_ALLOW_MOCK_FALLBACK", false),
    script: parseProviderHttpSettings(env, "SCRIPT_PROVIDER", requiresHttpSettings),
    voice: parseProviderHttpSettings(env, "VOICE_PROVIDER", requiresHttpSettings),
    render: parseProviderHttpSettings(env, "RENDER_PROVIDER", requiresHttpSettings),
    geminiScript: parseGeminiScriptSettings(env, mode),
    localFfmpeg: {
      ffmpegPath: parseOptionalString(env.RENDER_FFMPEG_PATH, "ffmpeg"),
      outputDirectory: parseOutputDirectory(env.RENDER_OUTPUT_DIR),
      narrationEngine: parseNarrationEngine(env.RENDER_NARRATION_ENGINE),
      piperPath: parseOptionalString(env.RENDER_PIPER_PATH, "piper"),
      piperModelPath: parsePiperModelPath(env.RENDER_PIPER_MODEL_PATH),
    },
  };
};
