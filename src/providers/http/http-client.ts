export interface HttpJsonClientSettings {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  retryCount: number;
}

export interface HttpJsonClientDeps {
  fetchImpl?: typeof fetch;
  sleep?: (durationMs: number) => Promise<void>;
}

export interface HttpRequestFailure {
  code: string;
  message: string;
  retriable: boolean;
  details?: Record<string, unknown>;
}

export type HttpRequestResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: HttpRequestFailure };

export interface JsonPostRequest<T> {
  settings: HttpJsonClientSettings;
  path: string;
  body: unknown;
  validate: (value: unknown) => T;
  deps?: HttpJsonClientDeps;
}

const defaultSleep = async (durationMs: number): Promise<void> => {
  if (durationMs <= 0) {
    return;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });
};

const isAbortError = (error: unknown): boolean => error instanceof Error && error.name === "AbortError";

const toRetryDelay = (attempt: number): number => Math.min(250, Math.max(0, 25 * attempt));

const mapHttpFailure = (status: number, body: string): HttpRequestFailure => {
  const bodySnippet = body.trim().slice(0, 250);

  if (status === 401 || status === 403) {
    return {
      code: "AUTHENTICATION_FAILED",
      message: `Provider rejected credentials with HTTP ${status}.`,
      retriable: false,
      details: { status, body: bodySnippet },
    };
  }

  if (status === 429) {
    return {
      code: "RATE_LIMITED",
      message: "Provider rate-limited the request.",
      retriable: true,
      details: { status, body: bodySnippet },
    };
  }

  if (status >= 500) {
    return {
      code: "UPSTREAM_ERROR",
      message: `Provider returned HTTP ${status}.`,
      retriable: true,
      details: { status, body: bodySnippet },
    };
  }

  return {
    code: "REQUEST_REJECTED",
    message: `Provider returned HTTP ${status}.`,
    retriable: false,
    details: { status, body: bodySnippet },
  };
};

const mergeUrl = (baseUrl: string, requestPath: string): string => {
  const normalizedPath = requestPath.startsWith("/") ? requestPath : `/${requestPath}`;
  return new URL(normalizedPath, `${baseUrl}/`).toString();
};

export const postJsonWithRetry = async <T>(params: JsonPostRequest<T>): Promise<HttpRequestResult<T>> => {
  const fetchImpl = params.deps?.fetchImpl ?? globalThis.fetch;
  const sleep = params.deps?.sleep ?? defaultSleep;
  const endpoint = mergeUrl(params.settings.baseUrl, params.path);
  const body = JSON.stringify(params.body);

  let failure: HttpRequestFailure | undefined;
  const maxAttempts = params.settings.retryCount + 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    failure = undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), params.settings.timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${params.settings.apiKey}`,
        },
        body,
        signal: controller.signal,
      });
      const responseBody = await response.text();
      if (!response.ok) {
        failure = mapHttpFailure(response.status, responseBody);
      } else {
        let parsed: unknown;
        try {
          parsed = responseBody.length > 0 ? JSON.parse(responseBody) : {};
        } catch {
          failure = {
            code: "INVALID_JSON",
            message: "Provider response was not valid JSON.",
            retriable: false,
            details: { status: response.status, body: responseBody.slice(0, 250) },
          };
        }

        if (failure?.code !== "INVALID_JSON") {
          try {
            return { ok: true, value: params.validate(parsed) };
          } catch (error) {
            failure = {
              code: "INVALID_RESPONSE",
              message: error instanceof Error ? error.message : "Provider response failed validation.",
              retriable: false,
              details: { status: response.status },
            };
          }
        }
      }
    } catch (error) {
      failure = isAbortError(error)
        ? {
            code: "TIMEOUT",
            message: `Provider request timed out after ${params.settings.timeoutMs}ms.`,
            retriable: true,
            details: { timeoutMs: params.settings.timeoutMs },
          }
        : {
            code: "NETWORK_ERROR",
            message: error instanceof Error ? error.message : "Provider network request failed.",
            retriable: true,
          };
    } finally {
      clearTimeout(timeout);
    }

    if (!failure?.retriable || attempt === maxAttempts) {
      break;
    }
    await sleep(toRetryDelay(attempt));
  }

  return {
    ok: false,
    error: failure ?? {
      code: "UNKNOWN_PROVIDER_ERROR",
      message: "Provider request failed with an unknown error.",
      retriable: true,
    },
  };
};
