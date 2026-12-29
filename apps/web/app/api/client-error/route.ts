import { getSession } from "@smartboss/auth";
import { deviceName, recordError } from "@/lib/error-log";

export const dynamic = "force-dynamic";

/** คนเดียวส่งได้ไม่เกิน 20 ครั้งต่อนาที — กันหน้าเว็บวนพังแล้วยิงรัว */
const hits = new Map<string, { at: number; n: number }>();

/** รับ error จากเบราว์เซอร์ (instrumentation-client.ts) — บริษัทและคนเอาจาก session เท่านั้น */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return new Response(null, { status: 401 });
  const now = Date.now();
  const hit = hits.get(session.userId);
  if (!hit || now - hit.at > 60_000) {
    if (hits.size > 5000) hits.clear();
    hits.set(session.userId, { at: now, n: 1 });
  } else if (++hit.n > 20) return new Response(null, { status: 429 });

  const raw = await request.text();
  if (raw.length > 8000) return new Response(null, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return new Response(null, { status: 400 });
  }
  const str = (key: string) => (typeof body?.[key] === "string" ? (body[key] as string) : "");
  if (!str("message")) return new Response(null, { status: 400 });

  await recordError({
    source: "browser",
    orgId: session.orgId,
    userId: session.userId,
    page: str("page"),
    name: str("name"),
    message: str("message"),
    stack: str("stack"),
    ref: str("digest") || null,
    device: deviceName(request.headers.get("user-agent") ?? ""),
  });
  return new Response(null, { status: 204 });
}
