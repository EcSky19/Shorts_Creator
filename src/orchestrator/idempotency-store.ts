import { OrchestratorResult } from "./types";

export interface IdempotencyStore {
  getCompleted(idempotencyKey: string): OrchestratorResult | undefined;
  saveCompleted(idempotencyKey: string, result: OrchestratorResult): void;
  tryStart(idempotencyKey: string, jobId: string): boolean;
  getInProgressJobId(idempotencyKey: string): string | undefined;
  finish(idempotencyKey: string): void;
}

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly completed = new Map<string, OrchestratorResult>();
  private readonly inProgressByKey = new Map<string, string>();

  getCompleted(idempotencyKey: string): OrchestratorResult | undefined {
    return this.completed.get(idempotencyKey);
  }

  saveCompleted(idempotencyKey: string, result: OrchestratorResult): void {
    this.completed.set(idempotencyKey, result);
  }

  tryStart(idempotencyKey: string, jobId: string): boolean {
    const inProgressJobId = this.inProgressByKey.get(idempotencyKey);
    if (!inProgressJobId) {
      this.inProgressByKey.set(idempotencyKey, jobId);
      return true;
    }
    return inProgressJobId === jobId;
  }

  getInProgressJobId(idempotencyKey: string): string | undefined {
    return this.inProgressByKey.get(idempotencyKey);
  }

  finish(idempotencyKey: string): void {
    this.inProgressByKey.delete(idempotencyKey);
  }
}
