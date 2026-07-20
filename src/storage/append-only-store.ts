import { promises as fs } from "node:fs";
import path from "node:path";
import { atomicWriteTextFile, ensureFileExists } from "./file-utils";
import { DurableRecord, JournalEntry } from "./types";

const parseJournalLine = <TRecord extends DurableRecord>(
  raw: string,
  filePath: string,
  lineNumber: number,
): JournalEntry<TRecord> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in "${filePath}" at line ${lineNumber}.`);
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid journal entry in "${filePath}" at line ${lineNumber}.`);
  }
  const entry = parsed as JournalEntry<TRecord>;
  if ((entry.op !== "upsert" && entry.op !== "delete") || typeof entry.id !== "string") {
    throw new Error(`Malformed journal entry in "${filePath}" at line ${lineNumber}.`);
  }
  if (entry.op === "upsert" && (!entry.value || entry.value.id !== entry.id)) {
    throw new Error(`Upsert entry missing value payload in "${filePath}" at line ${lineNumber}.`);
  }
  return entry;
};

export class AppendOnlyEntityStore<TRecord extends DurableRecord> {
  private readonly journalPath: string;
  private readonly snapshotPath: string;
  private readonly records = new Map<string, TRecord>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly dataDirectory: string, private readonly collectionName: string) {
    this.journalPath = path.resolve(this.dataDirectory, `${collectionName}.journal.jsonl`);
    this.snapshotPath = path.resolve(this.dataDirectory, `${collectionName}.snapshot.json`);
  }

  async load(): Promise<void> {
    this.records.clear();
    await this.loadSnapshot();
    await this.loadJournal();
  }

  private async loadSnapshot(): Promise<void> {
    try {
      const rawSnapshot = await fs.readFile(this.snapshotPath, "utf8");
      if (rawSnapshot.trim().length === 0) {
        return;
      }
      const parsed = JSON.parse(rawSnapshot) as unknown;
      if (!Array.isArray(parsed)) {
        throw new Error(`Snapshot "${this.snapshotPath}" must contain an array.`);
      }
      for (const value of parsed) {
        if (!value || typeof value !== "object" || typeof (value as DurableRecord).id !== "string") {
          throw new Error(`Snapshot "${this.snapshotPath}" contains an invalid record.`);
        }
        const record = value as TRecord;
        this.records.set(record.id, record);
      }
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return;
      }
      throw error;
    }
  }

  private async loadJournal(): Promise<void> {
    await ensureFileExists(this.journalPath);
    const content = await fs.readFile(this.journalPath, "utf8");
    if (content.trim().length === 0) {
      return;
    }
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return;
      }
      const entry = parseJournalLine<TRecord>(trimmed, this.journalPath, index + 1);
      this.applyEntry(entry);
    });
  }

  list(): TRecord[] {
    return Array.from(this.records.values());
  }

  getById(id: string): TRecord | undefined {
    return this.records.get(id);
  }

  upsert(record: TRecord): Promise<void> {
    const entry: JournalEntry<TRecord> = {
      op: "upsert",
      id: record.id,
      value: record,
      ts: new Date().toISOString(),
    };
    return this.enqueueWrite(entry);
  }

  delete(id: string): Promise<void> {
    const entry: JournalEntry<TRecord> = {
      op: "delete",
      id,
      ts: new Date().toISOString(),
    };
    return this.enqueueWrite(entry);
  }

  async writeSnapshot(): Promise<void> {
    const data = JSON.stringify(this.list(), null, 2);
    await atomicWriteTextFile(this.snapshotPath, data);
  }

  private enqueueWrite(entry: JournalEntry<TRecord>): Promise<void> {
    this.writeQueue = this.writeQueue.then(async () => {
      await ensureFileExists(this.journalPath);
      await fs.appendFile(this.journalPath, `${JSON.stringify(entry)}\n`, "utf8");
      this.applyEntry(entry);
    });
    return this.writeQueue;
  }

  private applyEntry(entry: JournalEntry<TRecord>): void {
    if (entry.op === "delete") {
      this.records.delete(entry.id);
      return;
    }
    this.records.set(entry.id, entry.value as TRecord);
  }
}
