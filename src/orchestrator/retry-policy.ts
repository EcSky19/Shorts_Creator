import { RetryPolicy } from "./types";

export interface RetryExecutorOptions<T> {
  policy: RetryPolicy;
  operation: (attempt: number) => T | Promise<T>;
  shouldRetry: (error: unknown) => boolean;
  sleep?: (durationMs: number) => Promise<void>;
}

const defaultSleep = async (durationMs: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });

const calculateBackoffDelay = (attempt: number, policy: RetryPolicy): number => {
  const multiplier = Math.pow(policy.backoffMultiplier, Math.max(0, attempt - 1));
  return Math.min(policy.maxDelayMs, Math.round(policy.baseDelayMs * multiplier));
};

export const executeWithRetry = async <T>({
  policy,
  operation,
  shouldRetry,
  sleep = defaultSleep,
}: RetryExecutorOptions<T>): Promise<{ value: T; attempts: number }> => {
  let lastError: unknown;

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
    try {
      return { value: await operation(attempt), attempts: attempt };
    } catch (error) {
      lastError = error;
      if (attempt === policy.maxAttempts || !shouldRetry(error)) {
        throw error;
      }
      await sleep(calculateBackoffDelay(attempt, policy));
    }
  }

  throw lastError ?? new Error("Retry executor failed without an error.");
};
