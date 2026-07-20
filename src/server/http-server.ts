import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { ApiError } from "./errors";
import { VideoLibraryService } from "./video-library-service";
import {
  parseGenerateVideoRequest,
  parseListVideoFilters,
  parsePublishVideoRequest,
  parseUpdateVideoRequest,
} from "./validation";

const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const UI_ROOT = path.resolve(process.cwd(), "ui");
const UI_FILES = new Map<string, string>([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/app.js", "app.js"],
  ["/styles.css", "styles.css"],
]);
const UI_CONTENT_TYPES = new Map<string, string>([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
]);

const sendJson = (res: ServerResponse, statusCode: number, payload: unknown): void => {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader("content-type", JSON_CONTENT_TYPE);
  res.setHeader("content-length", Buffer.byteLength(body));
  res.end(body);
};

const parseRequestBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) {
    throw new ApiError(400, "EMPTY_BODY", "Request body is required.");
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
};

const normalizePath = (value: string): string[] => value.split("/").filter((segment) => segment.length > 0);
const trimApiPrefix = (segments: string[]): string[] =>
  segments.length > 0 && segments[0] === "api" ? segments.slice(1) : segments;

const isVideosCollectionRoute = (segments: string[]): boolean => segments.length === 1 && segments[0] === "videos";
const isGenerateRoute = (segments: string[]): boolean =>
  segments.length === 2 && segments[0] === "videos" && segments[1] === "generate";
const isVideoItemRoute = (segments: string[]): boolean => segments.length === 2 && segments[0] === "videos";
const isVideoPublishCollectionRoute = (segments: string[]): boolean =>
  segments.length === 3 && segments[0] === "videos" && segments[2] === "publish";
const isVideoPublishItemRoute = (segments: string[]): boolean =>
  segments.length === 4 && segments[0] === "videos" && segments[2] === "publish";

const writeResponse = (
  res: ServerResponse,
  statusCode: number,
  contentType: string,
  payload: string | Buffer,
): void => {
  res.statusCode = statusCode;
  res.setHeader("content-type", contentType);
  res.setHeader("content-length", Buffer.byteLength(payload));
  res.end(payload);
};

const tryWriteStaticUiAsset = async (urlPath: string, res: ServerResponse): Promise<boolean> => {
  const fileName = UI_FILES.get(urlPath);
  if (!fileName) {
    return false;
  }

  const filePath = path.resolve(UI_ROOT, fileName);
  const extension = path.extname(filePath);
  const contentType = UI_CONTENT_TYPES.get(extension);
  if (!contentType) {
    throw new ApiError(500, "UNSUPPORTED_CONTENT_TYPE", `Cannot serve file type "${extension}".`);
  }

  try {
    const content = await fs.readFile(filePath);
    writeResponse(res, 200, contentType, content);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new ApiError(500, "UI_ASSET_MISSING", `UI asset "${fileName}" was not found in "${UI_ROOT}".`);
    }
    throw error;
  }
};

const writeError = (res: ServerResponse, error: unknown): void => {
  if (error instanceof ApiError) {
    sendJson(res, error.statusCode, {
      error: {
        code: error.code,
        message: error.message,
        path: error.path,
        details: error.details,
      },
    });
    return;
  }

  sendJson(res, 500, {
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: error instanceof Error ? error.message : "Unexpected server error.",
    },
  });
};

export interface CreateVideoLibraryApiServerOptions {
  service?: VideoLibraryService;
}

export const createVideoLibraryApiServer = (
  options: CreateVideoLibraryApiServerOptions = {},
): Server => {
  const service = options.service ?? new VideoLibraryService();

  return createServer(async (req, res) => {
    try {
      if (!req.url || !req.method) {
        throw new ApiError(400, "INVALID_REQUEST", "Request URL and method are required.");
      }

      const url = new URL(req.url, "http://localhost");
      const segments = normalizePath(url.pathname);
      const apiSegments = trimApiPrefix(segments);

      if (req.method === "GET" && (await tryWriteStaticUiAsset(url.pathname, res))) {
        return;
      }

      if (req.method === "GET" && isVideosCollectionRoute(apiSegments)) {
        const filters = parseListVideoFilters(url.searchParams);
        sendJson(res, 200, service.list(filters));
        return;
      }

      if (req.method === "GET" && isVideoItemRoute(apiSegments)) {
        const video = service.getById(apiSegments[1]);
        sendJson(res, 200, { video });
        return;
      }

      if (req.method === "POST" && isGenerateRoute(apiSegments)) {
        const payload = parseGenerateVideoRequest(await parseRequestBody(req));
        const video = await service.generate(payload);
        sendJson(res, 201, { video });
        return;
      }

      if (req.method === "PATCH" && isVideoItemRoute(apiSegments)) {
        const payload = parseUpdateVideoRequest(await parseRequestBody(req));
        const video = await service.update(apiSegments[1], payload);
        sendJson(res, 200, { video });
        return;
      }

      if (req.method === "POST" && isVideoPublishCollectionRoute(apiSegments)) {
        const payload = parsePublishVideoRequest(await parseRequestBody(req));
        const publish = await service.publish(apiSegments[1], payload);
        sendJson(res, 202, { publish });
        return;
      }

      if (req.method === "GET" && isVideoPublishCollectionRoute(apiSegments)) {
        sendJson(res, 200, service.listPublishHistory(apiSegments[1]));
        return;
      }

      if (req.method === "GET" && isVideoPublishItemRoute(apiSegments)) {
        const publish = service.getPublishRecord(apiSegments[1], apiSegments[3]);
        sendJson(res, 200, { publish });
        return;
      }

      throw new ApiError(404, "ROUTE_NOT_FOUND", `Route "${req.method} ${url.pathname}" was not found.`);
    } catch (error) {
      writeError(res, error);
    }
  });
};
