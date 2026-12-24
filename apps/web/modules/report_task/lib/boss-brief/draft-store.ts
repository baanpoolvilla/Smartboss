import "server-only";
import { randomUUID } from "node:crypto";
import { createStoreIfAbsent, readStore, writeStore } from "@/modules/report_task/lib/db/org-store";

/**
 * ร่างที่รอคนกดยืนยัน — stores key `ai-drafts:<userId>` ต่อบริษัท (ไม่อยู่ใน store-registry ⇒ เบราว์เซอร์อ่าน/เขียนตรงไม่ได้)
 * ใช้ได้ครั้งเดียว: เปลี่ยน pending → running ด้วยเลขรุ่นก่อนลงมือทำ กดซ้ำจึงได้รายการเดียว
 */
export const DRAFT_TTL_MS = 10 * 60_000;
const KEEP = 30;

export type DraftKindName = "task" | "leave" | "wo_due";
export type DraftStatus = "pending" | "running" | "done" | "rejected" | "failed" | "expired";
export interface DraftLine {
  label: string;
  value: string;
}
export interface AiDraft {
  id: string;
  orgId: string;
  userId: string;
  kind: DraftKindName;
  title: string;
  lines: DraftLine[];
  note?: string;
  payload: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
  status: DraftStatus;
  result?: string;
  link?: string;
}
/** ที่ส่งให้หน้าจอ — ไม่มี payload/เจ้าของ */
export type DraftView = Pick<AiDraft, "id" | "title" | "lines" | "note" | "status" | "result" | "link" | "expiresAt">;

const keyOf = (userId: string) => `ai-drafts:${userId}`;
type Box = { drafts: AiDraft[] };

async function mutate<T>(orgId: string, userId: string, fn: (drafts: AiDraft[]) => { drafts?: AiDraft[]; out: T }): Promise<T> {
  for (let i = 0; i < 6; i++) {
    const cur = await readStore<Box>(orgId, keyOf(userId));
    const r = fn(cur.data?.drafts ?? []);
    if (!r.drafts) return r.out;
    const next = { drafts: r.drafts.slice(-KEEP) };
    const w = cur.version === 0 ? await createStoreIfAbsent(orgId, keyOf(userId), next) : await writeStore(orgId, keyOf(userId), next, cur.version);
    if (w.ok) return r.out;
  }
  throw new Error("บันทึกร่างไม่สำเร็จ ลองใหม่อีกครั้ง");
}

export function addDraft(
  orgId: string,
  userId: string,
  input: Pick<AiDraft, "kind" | "title" | "lines" | "note" | "payload">
): Promise<AiDraft> {
  const now = Date.now();
  const draft: AiDraft = {
    ...input,
    id: randomUUID(),
    orgId,
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + DRAFT_TTL_MS).toISOString(),
    status: "pending",
  };
  return mutate(orgId, userId, (drafts) => ({ drafts: [...drafts, draft], out: draft }));
}

const mine = (d: AiDraft, orgId: string, userId: string, id: string) => d.id === id && d.orgId === orgId && d.userId === userId;

/** จองร่างไว้ทำ (หรือปฏิเสธ) — สำเร็จได้ครั้งเดียว */
export function claimDraft(
  orgId: string,
  userId: string,
  id: string,
  to: "running" | "rejected"
): Promise<{ ok: true; draft: AiDraft } | { ok: false; error: string; draft?: AiDraft }> {
  return mutate<{ ok: true; draft: AiDraft } | { ok: false; error: string; draft?: AiDraft }>(orgId, userId, (drafts) => {
    const d = drafts.find((x) => mine(x, orgId, userId, id));
    if (!d) return { out: { ok: false, error: "ไม่พบร่างนี้" } };
    if (d.status !== "pending") return { out: { ok: false, error: "ร่างนี้ถูกใช้ไปแล้ว", draft: d } };
    const expired = Date.now() > Date.parse(d.expiresAt);
    const next: AiDraft = { ...d, status: expired ? "expired" : to };
    return {
      drafts: drafts.map((x) => (x === d ? next : x)),
      out: expired ? { ok: false, error: "ร่างหมดอายุแล้ว ให้ AI ร่างใหม่", draft: next } : { ok: true, draft: next },
    };
  });
}

export function finishDraft(orgId: string, userId: string, id: string, status: "done" | "failed", result: string, link?: string): Promise<AiDraft | null> {
  return mutate<AiDraft | null>(orgId, userId, (drafts) => {
    const d = drafts.find((x) => mine(x, orgId, userId, id));
    if (!d) return { out: null };
    const next: AiDraft = { ...d, status, result, ...(link ? { link } : {}) };
    return { drafts: drafts.map((x) => (x === d ? next : x)), out: next };
  });
}

export const viewOfDraft = (d: AiDraft): DraftView => ({
  id: d.id,
  title: d.title,
  lines: d.lines,
  note: d.note,
  status: d.status === "pending" && Date.now() > Date.parse(d.expiresAt) ? "expired" : d.status,
  result: d.result,
  link: d.link,
  expiresAt: d.expiresAt,
});

export async function listDrafts(orgId: string, userId: string): Promise<DraftView[]> {
  const { data } = await readStore<Box>(orgId, keyOf(userId));
  return (data?.drafts ?? []).filter((d) => d.orgId === orgId && d.userId === userId).map(viewOfDraft);
}

export async function clearDrafts(orgId: string, userId: string): Promise<void> {
  await mutate(orgId, userId, (drafts) => ({ ...(drafts.length ? { drafts: [] } : {}), out: null }));
}
