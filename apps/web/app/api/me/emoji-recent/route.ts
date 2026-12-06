import { requireAuth } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { cleanEmojiList } from "@/lib/emoji-recent";

export const dynamic = "force-dynamic";

/**
 * อิโมจิ "ใช้ล่าสุด" ของคนที่ล็อกอินอยู่ — ผูก session เท่านั้น ไม่รับ userId จากหน้าเว็บ
 * ตารางยังไม่มี (ลืมรัน migration) = ตอบรายการว่าง/เงียบ ไม่ทำให้ตัวเลือกอิโมจิพัง
 */
export async function GET() {
  const session = await requireAuth().catch(() => null);
  if (!session) return Response.json({ emojis: [] }, { status: 401 });
  try {
    const row = await prisma.userEmojiRecent.findUnique({ where: { userId: session.userId } });
    return Response.json({ emojis: cleanEmojiList(row?.emojis) });
  } catch (err) {
    console.error("[emoji-recent] load failed", err);
    return Response.json({ emojis: [] });
  }
}

export async function PUT(request: Request) {
  const session = await requireAuth().catch(() => null);
  if (!session) return Response.json({ ok: false }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { emojis?: unknown } | null;
  const emojis = cleanEmojiList(body?.emojis);
  try {
    await prisma.userEmojiRecent.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId, emojis },
      update: { emojis },
    });
    return Response.json({ ok: true, emojis });
  } catch (err) {
    console.error("[emoji-recent] save failed", err);
    return Response.json({ ok: false }, { status: 500 });
  }
}
