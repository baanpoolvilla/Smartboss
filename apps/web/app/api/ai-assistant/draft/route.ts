import { requireOrg } from "@smartboss/auth";
import { decideDraft } from "@/modules/report_task/lib/boss-brief/drafts";

export const dynamic = "force-dynamic";

/**
 * ปุ่มบนการ์ดร่างของผู้ช่วย AI — POST {id, action:"confirm"|"reject"}
 * เบราว์เซอร์เรียกเมื่อคนกดเท่านั้น ไม่มีเครื่องมือ AI ตัวไหนมาถึงตรงนี้
 */
export async function POST(req: Request) {
  const session = await requireOrg();
  // รับเฉพาะ JSON — ฟอร์มจากเว็บอื่นส่งชนิดนี้ไม่ได้
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "รูปแบบไม่ถูกต้อง" }, { status: 415 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.id !== "string" || (body.action !== "confirm" && body.action !== "reject")) {
    return Response.json({ error: "ไม่รู้จักคำสั่ง" }, { status: 400 });
  }
  const r = await decideDraft(session, body.id, body.action === "confirm");
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
