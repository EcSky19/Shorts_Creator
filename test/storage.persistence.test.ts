import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createDurableStorage, RuntimeConfig } from "../src";

const tempDirs: string[] = [];

const createConfig = (): RuntimeConfig => {
  const dataDirectory = path.resolve(
    process.cwd(),
    "test",
    ".tmp-storage",
    `run-${Date.now()}-${randomUUID()}`,
  );
  tempDirs.push(dataDirectory);
  return {
    appMode: "mock",
    dataDirectory,
    provider: {},
    publish: {},
  };
};

describe("durable storage persistence", () => {
  afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    tempDirs.length = 0;
  });

  it("persists records across restarts using journal + snapshot", async () => {
    const config = createConfig();
    const storage = createDurableStorage(config);
    await storage.loadAll();

    await storage.collections.videos.upsert({ id: "video-1", title: "video title" });
    await storage.collections.jobs.upsert({ id: "job-1", status: "queued" });
    await storage.collections.events.upsert({ id: "event-1", type: "video.created" });
    await storage.collections.publishRecords.upsert({ id: "publish-1", platform: "shorts" });
    await storage.flushSnapshots();

    const reloaded = createDurableStorage(config);
    await reloaded.loadAll();

    expect(reloaded.collections.videos.getById("video-1")?.title).toBe("video title");
    expect(reloaded.collections.jobs.getById("job-1")?.status).toBe("queued");
    expect(reloaded.collections.events.getById("event-1")?.type).toBe("video.created");
    expect(reloaded.collections.publishRecords.getById("publish-1")?.platform).toBe("shorts");
  });

  it("supports delete persistence across reload", async () => {
    const config = createConfig();
    const storage = createDurableStorage(config);
    await storage.loadAll();

    await storage.collections.videos.upsert({ id: "video-2", title: "to delete" });
    await storage.collections.videos.delete("video-2");

    const reloaded = createDurableStorage(config);
    await reloaded.loadAll();
    expect(reloaded.collections.videos.getById("video-2")).toBeUndefined();
  });

  it("fails startup load for malformed journal entries", async () => {
    const config = createConfig();
    await fs.mkdir(config.dataDirectory, { recursive: true });
    const journalPath = path.resolve(config.dataDirectory, "videos.journal.jsonl");
    await fs.writeFile(journalPath, `{"op":"upsert","id":"x","value":{"id":"x"}}\nnot-json\n`, "utf8");

    const storage = createDurableStorage(config);
    await expect(storage.collections.videos.load()).rejects.toThrow(/Invalid JSON/i);
  });
});
