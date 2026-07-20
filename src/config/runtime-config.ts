import path from "node:path";

export type AppMode = "mock" | "production";

export interface ProviderSettings {
  apiBaseUrl: string;
  apiKey: string;
}

export interface PublishSettings {
  apiBaseUrl: string;
  apiKey: string;
  channelId: string;
}

export interface RuntimeConfig {
  appMode: AppMode;
  dataDirectory: string;
  provider: Partial<ProviderSettings>;
  publish: Partial<PublishSettings>;
}

const readRequired = (env: NodeJS.ProcessEnv, key: string): string => {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable "${key}".`);
  }
  return value;
};

const readOptional = (env: NodeJS.ProcessEnv, key: string): string | undefined => {
  const value = env[key]?.trim();
  return value && value.length > 0 ? value : undefined;
};

const parseMode = (env: NodeJS.ProcessEnv): AppMode => {
  const raw = readRequired(env, "APP_MODE");
  if (raw !== "mock" && raw !== "production") {
    throw new Error(`Invalid APP_MODE "${raw}". Expected "mock" or "production".`);
  }
  return raw;
};

export const loadRuntimeConfig = (env: NodeJS.ProcessEnv = process.env): RuntimeConfig => {
  const appMode = parseMode(env);
  const dataDirectory = path.resolve(readRequired(env, "DATA_DIR"));

  const provider: Partial<ProviderSettings> = {
    apiBaseUrl: readOptional(env, "PROVIDER_API_BASE_URL"),
    apiKey: readOptional(env, "PROVIDER_API_KEY"),
  };
  const publish: Partial<PublishSettings> = {
    apiBaseUrl: readOptional(env, "PUBLISH_API_BASE_URL"),
    apiKey: readOptional(env, "PUBLISH_API_KEY"),
    channelId: readOptional(env, "PUBLISH_CHANNEL_ID"),
  };

  if (appMode === "production") {
    if (!provider.apiBaseUrl) {
      throw new Error('Missing required environment variable "PROVIDER_API_BASE_URL" in production mode.');
    }
    if (!provider.apiKey) {
      throw new Error('Missing required environment variable "PROVIDER_API_KEY" in production mode.');
    }
    if (!publish.apiBaseUrl) {
      throw new Error('Missing required environment variable "PUBLISH_API_BASE_URL" in production mode.');
    }
    if (!publish.apiKey) {
      throw new Error('Missing required environment variable "PUBLISH_API_KEY" in production mode.');
    }
    if (!publish.channelId) {
      throw new Error('Missing required environment variable "PUBLISH_CHANNEL_ID" in production mode.');
    }
  }

  return {
    appMode,
    dataDirectory,
    provider,
    publish,
  };
};

export const validateRuntimeConfig = (config: RuntimeConfig): void => {
  if (config.appMode !== "mock" && config.appMode !== "production") {
    throw new Error(`Unsupported app mode "${config.appMode}".`);
  }
  if (!config.dataDirectory || config.dataDirectory.trim().length === 0) {
    throw new Error("Runtime config dataDirectory is required.");
  }
  if (config.appMode === "production") {
    if (!config.provider.apiBaseUrl || !config.provider.apiKey) {
      throw new Error("Provider settings are required in production mode.");
    }
    if (!config.publish.apiBaseUrl || !config.publish.apiKey || !config.publish.channelId) {
      throw new Error("Publish settings are required in production mode.");
    }
  }
};
