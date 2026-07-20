export class ContractValidationError extends Error {
  constructor(
    public readonly path: string,
    public readonly reason: string,
  ) {
    super(`Invalid contract at "${path}": ${reason}`);
    this.name = "ContractValidationError";
  }
}

export type JsonRecord = Record<string, unknown>;

export const asRecord = (value: unknown, path: string): JsonRecord => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ContractValidationError(path, "expected an object");
  }
  return value as JsonRecord;
};

export const expectString = (
  value: unknown,
  path: string,
  opts?: { nonEmpty?: boolean },
): string => {
  if (typeof value !== "string") {
    throw new ContractValidationError(path, "expected a string");
  }
  if (opts?.nonEmpty && value.trim().length === 0) {
    throw new ContractValidationError(path, "expected a non-empty string");
  }
  return value;
};

export const expectNumber = (
  value: unknown,
  path: string,
  opts?: { min?: number; max?: number; integer?: boolean },
): number => {
  if (typeof value !== "number" || Number.isNaN(value) || !Number.isFinite(value)) {
    throw new ContractValidationError(path, "expected a finite number");
  }
  if (opts?.integer && !Number.isInteger(value)) {
    throw new ContractValidationError(path, "expected an integer");
  }
  if (opts?.min !== undefined && value < opts.min) {
    throw new ContractValidationError(path, `expected value >= ${opts.min}`);
  }
  if (opts?.max !== undefined && value > opts.max) {
    throw new ContractValidationError(path, `expected value <= ${opts.max}`);
  }
  return value;
};

export const expectLiteral = <T extends string>(
  value: unknown,
  literal: T,
  path: string,
): T => {
  if (value !== literal) {
    throw new ContractValidationError(path, `expected literal "${literal}"`);
  }
  return literal;
};

export const expectOneOf = <T extends string>(
  value: unknown,
  values: readonly T[],
  path: string,
): T => {
  if (typeof value !== "string" || !values.includes(value as T)) {
    throw new ContractValidationError(path, `expected one of: ${values.join(", ")}`);
  }
  return value as T;
};

export const expectArray = <T>(
  value: unknown,
  path: string,
  parseItem: (item: unknown, index: number) => T,
): T[] => {
  if (!Array.isArray(value)) {
    throw new ContractValidationError(path, "expected an array");
  }
  return value.map((item, index) => parseItem(item, index));
};

export const expectOptionalString = (
  value: unknown,
  path: string,
): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  return expectString(value, path, { nonEmpty: true });
};

