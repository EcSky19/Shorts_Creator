import path from "node:path";
import { promises as fs } from "node:fs";
import { RuntimeConfig } from "../config";
import { AppendOnlyEntityStore } from "./append-only-store";
import { ensureDirectoryExists } from "./file-utils";
import { DurableCollectionName, DurableRecord } from "./types";

const COLLECTIONS: DurableCollectionName[] = ["videos", "jobs", "events", "publish-records"];

export interface DurableStorageCollections {
  videos: AppendOnlyEntityStore<DurableRecord>;
  jobs: AppendOnlyEntityStore<DurableRecord>;
  events: AppendOnlyEntityStore<DurableRecord>;
  publishRecords: AppendOnlyEntityStore<DurableRecord>;
}

export class DurableStorage {
  readonly collections: DurableStorageCollections;

  constructor(private readonly dataDirectory: string) {
    this.collections = {
      videos: new AppendOnlyEntityStore<DurableRecord>(this.dataDirectory, "videos"),
      jobs: new AppendOnlyEntityStore<DurableRecord>(this.dataDirectory, "jobs"),
      events: new AppendOnlyEntityStore<DurableRecord>(this.dataDirectory, "events"),
      publishRecords: new AppendOnlyEntityStore<DurableRecord>(this.dataDirectory, "publish-records"),
    };
  }

  async loadAll(): Promise<void> {
    await ensureDirectoryExists(this.dataDirectory);
    await Promise.all([
      this.collections.videos.load(),
      this.collections.jobs.load(),
      this.collections.events.load(),
      this.collections.publishRecords.load(),
    ]);
  }

  async flushSnapshots(): Promise<void> {
    await Promise.all([
      this.collections.videos.writeSnapshot(),
      this.collections.jobs.writeSnapshot(),
      this.collections.events.writeSnapshot(),
      this.collections.publishRecords.writeSnapshot(),
    ]);
  }

  async assertWritable(): Promise<void> {
    await ensureDirectoryExists(this.dataDirectory);
    const probePath = path.resolve(this.dataDirectory, `.storage-health-${process.pid}-${Date.now()}.tmp`);
    try {
      await fs.writeFile(probePath, "ok", "utf8");
    } finally {
      await fs.rm(probePath, { force: true });
    }
  }

  getDataDirectory(): string {
    return this.dataDirectory;
  }
}

export const createDurableStorage = (config: RuntimeConfig): DurableStorage => {
  if (!config.dataDirectory) {
    throw new Error("Runtime config dataDirectory is required to initialize durable storage.");
  }
  return new DurableStorage(config.dataDirectory);
};

export const listDurableStorageFiles = (dataDirectory: string): string[] =>
  COLLECTIONS.flatMap((name) => [
    path.resolve(dataDirectory, `${name}.journal.jsonl`),
    path.resolve(dataDirectory, `${name}.snapshot.json`),
  ]);
