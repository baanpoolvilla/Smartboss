import "server-only";
import { createStoreIfAbsent, readStore, writeStore } from "@/modules/report_task/lib/db/org-store";
import { localDateStr } from "@/modules/report_task/lib/now";
import { askCompany } from "./company-ai";
import { withAiLock } from "./ai-budget";
import { DEFAULT_STAFF_DAILY, type AssistantAccess } from "./assistant-access";
import { draftTooling } from "./drafts";
import { clearDrafts, listDrafts, type DraftView } from "./draft-store";
import { staffRulesOn, staffToolset } from "./staff-tools";
import { addUsage, costThb, effectiveCap, readBriefSettings, readUsage } from "./server";
import { estimateThb, type BriefQa } from "./types";

/**
 * ผู้ช่วย AI ลอยมุมซ้ายล่างทุกหน้า (น้อง SmartBoss) — Boss (13/11/2569) · พนักงานเมื่อบริษัทเปิดสวิตช์ (TOR แถว 123)
 * ผู้ใช้: "เอาไว้มุมซ้ายทุกหน้า กดไปก็คุยแชทกับ AI แต่เป็นข้อมูลแต่ละบริษัทเอง คำนวณได้ หาได้ พาไปได้ คิดแผนได้"
 * Boss ใช้เครื่องมือค้นข้อมูลชุดเดียวกับปุ่มในสรุปรายงาน (company-ai.ts) · พนักงานใช้ชุดแยกที่กรองตามสิทธิ์ (staff-tools.ts)
 * เพดานเงินเดียวกับสรุป (boss-brief-usage) · แชทเก็บแยกต่อคน ต่อบริษัท: stores key `ai-assistant:<userId>`
 * (ไม่อยู่ใน store-registry ⇒ อ่านได้ผ่าน API นี้เท่านั้น) · 40 ข้อความล่าสุด
 */

const KEEP = 40;
const keyOf = (userId: string) => `ai-assistant:${userId}`;
const quotaKeyOf = (userId: string) => `ai-quota:${userId}`;
const FEEDBACK_KEY = "ai-assistant-feedback";
type Chat = { messages: BriefQa[] };
type Quota = { day: string; used: number };

export interface AssistantView {
  allowed: boolean;
  messages: BriefQa[];
  usage: { thb: number; capThb: number };
  /** พนักงาน (ไม่ใช่ Boss) — หน้าจอไม่โชว์ค่าใช้จ่ายและปุ่มตั้งค่า */
  staff?: boolean;
  quota?: { used: number; max: number };
  drafts?: DraftView[];
  /** บริษัทเปิดสวิตช์ใดสวิตช์หนึ่ง = ตอบทีละส่วนและมีปุ่มถูกใจ · ปิดทั้งคู่ = หน้าจอทำงานแบบเดิม */
  extras?: boolean;
  /** ถามกฎบริษัทได้ (มีหัวข้อ "กฎบริษัท" ให้เลือก) */
  rules?: boolean;
}

/** พนักงานเห็นเฉพาะข้อความที่ถามในฐานะพนักงาน (คนที่เคยเป็น Boss ไม่พาคำตอบเก่าทั้งบริษัทมาด้วย) */
const visible = (a: AssistantAccess, messages: BriefQa[]) => (a.boss ? messages : messages.filter((m) => m.staff));
const dailyMax = (a: AssistantAccess) => a.settings.staffDailyQuestions ?? DEFAULT_STAFF_DAILY;

async function usedToday(orgId: string, userId: string): Promise<number> {
  const { data } = await readStore<Quota>(orgId, quotaKeyOf(userId));
  return data?.day === localDateStr(new Date()) ? data.used : 0;
}

/** จองโควตา 1 คำถาม — false = ครบแล้ว · เก็บแยกจากแชท กดล้างแชทไม่ได้โควตาคืน */
async function takeQuota(orgId: string, userId: string, max: number): Promise<boolean> {
  const day = localDateStr(new Date());
  for (let i = 0; i < 5; i++) {
    const { data, version } = await readStore<Quota>(orgId, quotaKeyOf(userId));
    const used = data?.day === day ? data.used : 0;
    if (used >= max) return false;
    const next = { day, used: used + 1 };
    const w = version === 0 ? await createStoreIfAbsent(orgId, quotaKeyOf(userId), next) : await writeStore(orgId, quotaKeyOf(userId), next, version);
    if (w.ok) return true;
  }
  return false;
}

export async function assistantView(a: AssistantAccess | null): Promise<AssistantView> {
  if (!a) return { allowed: false, messages: [], usage: { thb: 0, capThb: 0 } };
  const { orgId, userId } = a.session;
  const [{ data }, drafts] = await Promise.all([readStore<Chat>(orgId, keyOf(userId)), a.drafts ? listDrafts(orgId, userId) : Promise.resolve([])]);
  const messages = visible(a, data?.messages ?? []);
  const extras = a.drafts || a.settings.staffAssistant === true;
  const rules = staffRulesOn(a);
  if (!a.boss) return { allowed: true, rules, extras, messages, drafts, staff: true, usage: { thb: 0, capThb: 0 }, quota: { used: await usedToday(orgId, userId), max: dailyMax(a) } };
  const [usage, { cap }] = await Promise.all([readUsage(orgId, localDateStr(new Date()).slice(0, 7)), effectiveCap(orgId, a.settings)]);
  return { allowed: true, rules, extras, messages, drafts, usage: { thb: usage.thb, capThb: cap } };
}

export async function askAssistant(
  a: AssistantAccess,
  question: string,
  currentPath: string,
  pages: { label: string; path: string }[],
  stream?: { onDelta: (text: string) => void; onReset: () => void }
): Promise<{ ok: true; messages: BriefQa[]; drafts: DraftView[] } | { ok: false; error: string }> {
  const { orgId, userId } = a.session;
  const q = question.trim().slice(0, 800);
  if (!q) return { ok: false, error: "พิมพ์คำถามก่อน" };
  const settings = await readBriefSettings(orgId);
  if (settings.assistantEnabled === false) return { ok: false, error: "ปิดผู้ช่วย AI ไว้ (เปิดได้ที่หน้าตั้งค่า AI)" };
  const month = localDateStr(new Date()).slice(0, 7);
  const usage = await readUsage(orgId, month);
  const { cap } = await effectiveCap(orgId, settings);
  const capError = a.boss ? `ใกล้ครบเพดาน ฿${cap} ของเดือนนี้แล้ว (ตั้งเพิ่มได้ที่หน้าตั้งค่า AI)` : "ค่า AI ของบริษัทใกล้ครบเพดานของเดือนนี้แล้ว แจ้งผู้ดูแลได้";
  if (usage.thb + estimateThb(settings.askModel, "ask") > cap) return { ok: false, error: capError };
  const { data } = await readStore<Chat>(orgId, keyOf(userId));
  const history = visible(a, data?.messages ?? []);
  return withAiLock(orgId, async () => {
  const leftNow = cap - (await readUsage(orgId, month)).thb;
  if (leftNow < estimateThb(settings.askModel, "ask")) return { ok: false as const, error: capError };
  if (!a.boss && !(await takeQuota(orgId, userId, dailyMax(a)))) return { ok: false as const, error: `วันนี้ถามครบ ${dailyMax(a)} คำถามแล้ว พรุ่งนี้ถามใหม่ได้` };
  try {
    const drafting = draftTooling(a);
    const r = await askCompany({
      orgId, question: q, model: settings.askModel, brief: null, history, pages, currentPath: currentPath.slice(0, 200), costOf: costThb, budgetThb: leftNow,
      ...(a.boss ? {} : { toolset: staffToolset(a, pages, currentPath) }),
      ...(drafting ? { extra: drafting } : {}),
      ...(stream ?? {}),
    });
    await addUsage(orgId, month, r.costThb, "ask", settings.askModel);
    const msg: BriefQa = {
      at: new Date().toISOString(), q, a: r.answer, costThb: r.costThb,
      sources: [...new Set(r.tools)].filter((t) => !t.startsWith("draft_")),
      ...(a.boss ? {} : { staff: true }),
      ...(drafting?.created.length ? { draftIds: drafting.created } : {}),
    };
    for (let i = 0; i < 5; i++) {
      const cur = await readStore<Chat>(orgId, keyOf(userId));
      const messages = [...(cur.data?.messages ?? []), msg].slice(-KEEP);
      const w = cur.version === 0 ? await createStoreIfAbsent(orgId, keyOf(userId), { messages }) : await writeStore(orgId, keyOf(userId), { messages }, cur.version);
      if (w.ok) return { ok: true as const, messages: visible(a, messages), drafts: a.drafts ? await listDrafts(orgId, userId) : [] };
    }
    return { ok: false as const, error: "บันทึกแชทไม่สำเร็จ ลองใหม่" };
  } catch (e) {
    console.error("[ai-assistant] ask", orgId, e instanceof Error ? e.message : e);
    return { ok: false as const, error: "AI ตอบไม่สำเร็จ ลองใหม่อีกครั้ง" };
  }
  });
}

/** กดถูกใจ/ไม่ถูกใจคำตอบ (value 0 = เอาออก) — เก็บกับข้อความ และเก็บรวมของบริษัทไว้ดูย้อนหลังแม้ล้างแชท */
export async function rateAnswer(a: AssistantAccess, at: string, value: number): Promise<boolean> {
  const { orgId, userId } = a.session;
  const rating = value === 1 || value === -1 ? value : undefined;
  let found: BriefQa | undefined;
  for (let i = 0; i < 5; i++) {
    const cur = await readStore<Chat>(orgId, keyOf(userId));
    found = visible(a, cur.data?.messages ?? []).find((m) => m.at === at);
    if (!found) return false;
    const messages = cur.data!.messages.map((m) => (m.at === at ? { ...m, rating } : m));
    if ((await writeStore(orgId, keyOf(userId), { messages }, cur.version)).ok) break;
    if (i === 4) return false;
  }
  for (let i = 0; i < 3; i++) {
    const cur = await readStore<{ userId: string; at: string; value: number; q: string }[]>(orgId, FEEDBACK_KEY);
    const rest = (cur.data ?? []).filter((x) => !(x.userId === userId && x.at === at));
    const next = (rating ? [{ userId, at, value: rating, q: found!.q.slice(0, 200) }, ...rest] : rest).slice(0, 500);
    const w = cur.version === 0 ? await createStoreIfAbsent(orgId, FEEDBACK_KEY, next) : await writeStore(orgId, FEEDBACK_KEY, next, cur.version);
    if (w.ok) break;
  }
  return true;
}

export async function clearAssistant(orgId: string, userId: string): Promise<void> {
  await clearDrafts(orgId, userId);
  for (let i = 0; i < 5; i++) {
    const cur = await readStore<Chat>(orgId, keyOf(userId));
    if (cur.version === 0) return;
    const w = await writeStore(orgId, keyOf(userId), { messages: [] }, cur.version);
    if (w.ok) return;
  }
}
