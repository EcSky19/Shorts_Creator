export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly path?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class ApiValidationError extends ApiError {
  constructor(path: string, reason: string) {
    super(400, "INVALID_REQUEST", `Invalid request at "${path}": ${reason}`, path);
    this.name = "ApiValidationError";
  }
}
