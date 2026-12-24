import "server-only";
import { audit, type AuditAction, type OrgSession } from "@smartboss/auth";
import { assistantAccess, type AssistantAccess } from "./assistant-access";
import { DRAFT_INSTRUCTIONS, DRAFT_TOOLS } from "./assistant-draft-tools";
import { DRAFT_KINDS } from "./draft-kinds";
import { addDraft, claimDraft, finishDraft, viewOfDraft, type AiDraft, type DraftView } from "./draft-store";

const MAX_PER_QUESTION = 3;

function record(action: AuditAction, d: Pick<AiDraft, "id" | "orgId" | "userId" | "kind" | "lines">, extra?: Record<string, unknown>) {
  return audit({ userId: d.userId, action, targetId: d.id, detail: { orgId: d.orgId, kind: d.kind, lines: d.lines, ...extra } });
}

/**
 * ชุดเครื่องมือร่างสำหรับคำถามหนึ่ง — null = บริษัทไม่ได้เปิด หรือคนนี้ไม่มีสิทธิ์ทำอะไรเลย
 * created = id ของร่างที่สร้างในคำถามนี้ (ไม่ส่ง id กลับให้ AI)
 */
export function draftTooling(a: AssistantAccess) {
  if (!a.drafts) return null;
  const kinds = DRAFT_KINDS.filter((k) => k.allowed(a));
  if (kinds.length === 0) return null;
  const created: string[] = [];
  return {
    list: DRAFT_TOOLS.filter((t) => kinds.some((k) => k.tool === t.name)),
    instructions: DRAFT_INSTRUCTIONS,
    created,
    async run(name: string, args: Record<string, unknown>): Promise<string> {
      const kind = kinds.find((k) => k.tool === name);
      if (!kind) return JSON.stringify({ error: `ไม่รู้จักเครื่องมือ ${name}` });
      if (created.length >= MAX_PER_QUESTION) return JSON.stringify({ error: "ร่างได้ครั้งละไม่เกิน 3 รายการ" });
      const prepared = await kind.prepare(a, args);
      if ("error" in prepared) return JSON.stringify(prepared);
      const draft = await addDraft(a.session.orgId, a.session.userId, { kind: kind.kind, ...prepared });
      created.push(draft.id);
      await record("AI_DRAFT_CREATED", draft);
      return JSON.stringify({ drafted: true, note: "ร่างแล้ว ยังไม่ได้ทำ ให้ผู้ใช้ตรวจการ์ดใต้คำตอบแล้วกดยืนยันเอง" });
    },
  };
}

export type DraftDecision = { ok: true; draft: DraftView } | { ok: false; error: string; draft?: DraftView };

/**
 * คนกดปุ่มบนการ์ด — ทางเดียวที่ร่างกลายเป็นของจริง (เรียกจากเบราว์เซอร์ ผู้ช่วย AI เรียกไม่ได้)
 * ตรวจใหม่ทั้งหมดตอนกด: ล็อกอิน บริษัท เจ้าของร่าง สวิตช์ สิทธิ์ อายุ และใช้ครั้งเดียว
 */
export async function decideDraft(session: OrgSession, id: string, confirm: boolean): Promise<DraftDecision> {
  const { orgId, userId } = session;
  const claimed = await claimDraft(orgId, userId, id, confirm ? "running" : "rejected");
  if (!claimed.ok) {
    if (claimed.draft) await record("AI_DRAFT_REFUSED", claimed.draft, { reason: claimed.error });
    return { ok: false, error: claimed.error, ...(claimed.draft ? { draft: viewOfDraft(claimed.draft) } : {}) };
  }
  const draft = claimed.draft;
  if (!confirm) {
    await record("AI_DRAFT_REFUSED", draft, { reason: "ผู้ใช้กดไม่เอา" });
    return { ok: true, draft: viewOfDraft(draft) };
  }

  const fail = async (action: "AI_DRAFT_REFUSED" | "AI_DRAFT_FAILED", error: string): Promise<DraftDecision> => {
    const done = await finishDraft(orgId, userId, id, "failed", error);
    await record(action, draft, { reason: error });
    return { ok: false, error, ...(done ? { draft: viewOfDraft(done) } : {}) };
  };

  const a = await assistantAccess(session);
  const kind = DRAFT_KINDS.find((k) => k.kind === draft.kind);
  if (!a || !a.drafts || !kind || !kind.allowed(a)) return fail("AI_DRAFT_REFUSED", "ตอนนี้คุณไม่มีสิทธิ์ทำรายการนี้");

  let result;
  try {
    result = await kind.execute(a, draft);
  } catch (e) {
    console.error("[ai-draft] execute", draft.kind, orgId, e instanceof Error ? e.message : e);
    return fail("AI_DRAFT_FAILED", "ทำรายการไม่สำเร็จ ตรวจที่หน้าระบบก่อนลองใหม่");
  }
  if (!result.ok) return fail("AI_DRAFT_FAILED", result.error);
  const done = await finishDraft(orgId, userId, id, "done", result.message, result.link);
  await record("AI_DRAFT_CONFIRMED", draft, { result: result.message });
  return { ok: true, draft: viewOfDraft(done ?? draft) };
}
