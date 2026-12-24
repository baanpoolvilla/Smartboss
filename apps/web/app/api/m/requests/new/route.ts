import { NextResponse } from "next/server";
import { getSession, type OrgSession } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";
import { logErrorRef } from "@/lib/error-ref";
import { createRequestAction, previewRequestAction, type CreateInput } from "@/modules/requests/actions";
import { activeOtRates, bangkokToday, type RequestKind } from "@/modules/requests/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ประเภทที่ฟอร์มย่อรองรับ — ช่าง/ร้าน, OT หลายคน, ไม่มีบิล, พิมพ์ชื่อคนนอกระบบ ใช้หน้าเว็บ */
const KINDS_HERE: RequestKind[] = ["expense", "cash_advance", "advance", "ot"];
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** ตัวเลือกของฟอร์ม — ชุดเดียวกับหน้า /requests/new (ประเภทและรายชื่อขึ้นกับสิทธิ์) */
export async function GET() {
  const session = await getSession();
  if (!session?.orgId) return fail("ไม่ได้เข้าสู่ระบบ", 401);
  try {
    const data = await readData("requests.new", {});
    if ("redirect" in data) return fail("บัญชีนี้ยังไม่มีสิทธิ์เบิกจ่าย", 403);
    return NextResponse.json({
      kinds: data.kinds.filter((k) => KINDS_HERE.includes(k)),
      people: data.people.filter((p) => p.userId !== session.userId).map((p) => ({ userId: p.userId, name: p.name })),
      otRates: activeOtRates(data.settings).map((r) => ({ id: r.id, label: r.label })),
      today: data.today,
    });
  } catch (error) {
    return fail(`โหลดฟอร์มไม่สำเร็จ (รหัส ${logErrorRef("m/requests/new GET", error)})`, 500);
  }
}

/**
 * ดูตัวเลขก่อนส่ง (preview: true) หรือยื่นคำขอ — action เดียวกับฟอร์มบนเว็บ
 * สิทธิ์ ยอด เพดาน วงเงิน ใบเสร็จ ผู้อนุมัติ แจ้งเตือน อยู่ใน action ทั้งหมด ที่นี่แค่ส่งค่าต่อ
 */
export async function POST(request: Request) {
  const session = (await getSession()) as OrgSession | null;
  if (!session?.orgId) return fail("ไม่ได้เข้าสู่ระบบ", 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = body?.kind as RequestKind;
  if (!body || !KINDS_HERE.includes(kind)) return fail("ประเภทคำขอไม่ถูกต้อง", 400);
  // เบิกค่าใช้จ่าย/เบิกไปซื้อของจากที่นี่ = ของตัวเองเท่านั้น · OT/เบิกล่วงหน้าเลือกคนได้ (action ตรวจสิทธิ์ลงให้คนอื่นเอง)
  const self = kind === "expense" || kind === "cash_advance";
  const beneficiaryUserId = self ? session.userId : text(body.beneficiaryUserId) || session.userId;
  const workDate = text(body.workDate) || bangkokToday();
  const amount = Number(body.amount) || 0;
  const ot = kind === "ot" ? { otStart: text(body.otStart), otEnd: text(body.otEnd), otRateId: text(body.otRateId) } : {};
  const title = text(body.title).trim();

  if (body.preview === true) {
    const res = await previewRequestAction({ kind, beneficiaryUserId, workDate, amount, ...ot });
    if (!res.ok) return fail(res.error, 422);
    const p = res.preview;
    return NextResponse.json({ amount: kind === "ot" ? p.amount : null, payHidden: p.payHidden, blocks: p.blocks, warns: p.warns, approvers: p.approverNames });
  }

  const input: CreateInput = {
    kind,
    beneficiaryUserId,
    title,
    detail: text(body.detail),
    workDate,
    ...ot,
    amount: kind === "ot" ? undefined : amount,
    lines: kind === "expense" ? [{ item: title, amount }] : undefined,
    attachments: Array.isArray(body.attachments) ? (body.attachments as CreateInput["attachments"]) : [],
  };
  const res = await createRequestAction(input);
  if (!res.ok) return fail(res.error, 422);
  return NextResponse.json({ ok: true, id: res.id, code: res.code });
}
