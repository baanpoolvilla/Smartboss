import { requireAuth, requireOrg, type OrgSession } from "@smartboss/auth";

import { encode } from "@/lib/data-api/codec";
import { INTERNAL_HEADER, internalKey } from "@/lib/data-api/internal";
import { loaders } from "@/lib/data-api/registry";
import { requestScope } from "@/lib/request-cache";

export const dynamic = "force-dynamic";

/** GET /api/data/{name} — API กลางที่หน้าเว็บใช้อ่านข้อมูล (เรียกจากเซิร์ฟเวอร์ของเว็บเท่านั้น) */
async function handle(request: Request, { params }: { params: Promise<{ name: string }> }) {
  if (request.headers.get(INTERNAL_HEADER) !== internalKey()) return Response.json({ error: "ไม่ได้รับอนุญาต" }, { status: 403 });
  const { name } = await params;
  if (!Object.hasOwn(loaders, name)) return Response.json({ error: "ไม่พบข้อมูลชุดนี้" }, { status: 404 });
  // account.* = หน้าบัญชีของฉัน ใช้ได้แม้ยังไม่มีบริษัท · ที่เหลือต้องมีบริษัทเสมอ
  const session = name.startsWith("pub.") ? (null as unknown as OrgSession) : name.startsWith("account.") ? ((await requireAuth()) as OrgSession) : await requireOrg();
  try {
    const input = Object.fromEntries(request.method === "POST" ? new URLSearchParams(await request.text()) : new URL(request.url).searchParams);
    // requestScope: ฟังก์ชันที่จำผลต่อคำขอ (lib/request-cache.ts) อ่านฐานข้อมูลครั้งเดียวเหมือนตอนหน้าเว็บเรียกตรง
    const data = await requestScope<unknown>(() => loaders[name as keyof typeof loaders](session, input));
    return new Response(encode(data), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  } catch (error) {
    // ให้ข้อความจริงขึ้น log และกลับไปถึงหน้าเว็บ ไม่ใช่แค่ "500" (redirect/notFound ของ Next ปล่อยผ่านตามเดิม)
    if (error && typeof error === "object" && "digest" in error) throw error;
    console.error(`[data-api] ${name} ล้มเหลว`, error);
    return Response.json({ error: error instanceof Error ? error.message : "ผิดพลาด" }, { status: 500 });
  }
}

export const GET = handle;
/** อาร์กิวเมนต์ยาวเกิน URL ส่งในตัวคำขอ — อ่านข้อมูลอย่างเดียวเหมือน GET */
export const POST = handle;
