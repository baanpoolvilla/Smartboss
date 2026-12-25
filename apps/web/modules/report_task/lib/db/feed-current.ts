import "server-only";

import { readStore, readStoreVersion } from "./org-store";
import { rememberSnapshot, snapshotAt } from "./store-delta-log";

/** ฟีดรายงานปัจจุบันของบริษัท — ห้ามแก้ค่าที่ได้ (ใช้ชุดที่จำไว้ร่วมกัน) */
export async function currentReportFeed(orgId: string): Promise<{ data: unknown; version: number }> {
  const version = await readStoreVersion(orgId, "report-feed");
  const held = snapshotAt(orgId, "report-feed", version);
  if (held !== undefined) return { data: held, version };
  const read = await readStore<unknown>(orgId, "report-feed");
  rememberSnapshot(orgId, "report-feed", read.version, read.data);
  return read;
}
