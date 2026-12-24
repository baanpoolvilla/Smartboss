import "server-only";
import { cookies } from "next/headers";
import { prisma, type Prisma } from "@smartboss/database";
import { verifyAccessToken } from "@smartboss/auth/jwt";

/**
 * บอกฐานข้อมูลว่า "ใครกด" เพื่อลงช่อง actor_id ของ core.data_changes (TOR แถว 144)
 * ตั้งแบบ local ใน transaction เท่านั้น — จบแล้วหายเอง ไม่ติดไปกับคำขออื่นที่ใช้สายเดียวกัน
 */
export async function currentActorId(): Promise<string | null> {
  try {
    const token = (await cookies()).get("sb_access")?.value;
    return token ? ((await verifyAccessToken(token))?.sub ?? null) : null;
  } catch {
    // งานตั้งเวลา/งานหลังส่งหน้า ไม่มีคุกกี้ = ระบบทำเอง
    return null;
  }
}

/** รันคำสั่งเขียนเดี่ยว ๆ พร้อมชื่อคนทำ — ไม่รู้ว่าใคร = รันแบบเดิม */
export async function withActor<T>(write: Prisma.PrismaPromise<T>): Promise<T> {
  const actor = await currentActorId();
  if (!actor) return write;
  const [, result] = await prisma.$transaction([prisma.$executeRaw`SELECT set_config('smartboss.actor', ${actor}, true)`, write]);
  return result;
}
