import { PublishError, PublishPlatform } from "./contracts";

export interface HttpRequest {
  method: "POST";
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export interface HttpResponse {
  status: number;
  body?: unknown;
}

export type HttpTransport = (request: HttpRequest) => Promise<HttpResponse>;

export const fetchHttpTransport: HttpTransport = async (request) => {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: JSON.stringify(request.body),
  });

  const text = await response.text();
  let body: unknown;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  return {
    status: response.status,
    body,
  };
};

const extractMessage = (body: unknown): string | undefined => {
  if (!body || typeof body !== "object") {
    return undefined;
  }
  if ("message" in body && typeof body.message === "string") {
    return body.message;
  }
  if ("error" in body && typeof body.error === "string") {
    return body.error;
  }
  if (
    "error" in body &&
    typeof body.error === "object" &&
    body.error !== null &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return undefined;
};

export const mapHttpError = (
  platform: PublishPlatform,
  status: number,
  body?: unknown,
): PublishError => {
  const upstreamMessage = extractMessage(body);
  if (status === 401 || status === 403) {
    return {
      platform,
      code: "AUTHENTICATION_FAILED",
      message: upstreamMessage ?? "Publish authentication failed.",
      retriable: false,
      statusCode: status,
    };
  }

  if (status === 429) {
    return {
      platform,
      code: "RATE_LIMITED",
      message: upstreamMessage ?? "Publish request was rate limited.",
      retriable: true,
      statusCode: status,
    };
  }

  if (status >= 500) {
    return {
      platform,
      code: "UPSTREAM_UNAVAILABLE",
      message: upstreamMessage ?? "Publish provider is unavailable.",
      retriable: true,
      statusCode: status,
    };
  }

  return {
    platform,
    code: "REQUEST_REJECTED",
    message: upstreamMessage ?? "Publish request was rejected by provider.",
    retriable: false,
    statusCode: status,
  };
};

export const mapTransportError = (platform: PublishPlatform, error: unknown): PublishError => ({
  platform,
  code: "NETWORK_ERROR",
  message: error instanceof Error ? error.message : "Network failure while calling publish provider.",
  retriable: true,
  details: {
    cause: error instanceof Error ? error.name : "Unknown",
  },
});
