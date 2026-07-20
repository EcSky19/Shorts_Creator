export interface DurableRecord {
  id: string;
  [key: string]: unknown;
}

export type DurableCollectionName = "videos" | "jobs" | "events" | "publish-records";

export interface JournalEntry<TRecord extends DurableRecord> {
  op: "upsert" | "delete";
  id: string;
  value?: TRecord;
  ts: string;
}
