/**
 * ส่ง error ฝั่งเซิร์ฟเวอร์เข้า Sentry — TOR แถว 145 · ปิดจนกว่าจะตั้ง SENTRY_DSN
 * ส่งเฉพาะชนิด error, ข้อความ (ตัดอีเมลและเลขยาวออก), stack และ path ที่ไม่มี query — ไม่ส่ง cookie, body หรือผู้ใช้
 *
 * แนะนำ: ถ้าต้องการ source map และ error ฝั่งเบราว์เซอร์ด้วย ให้เปลี่ยนมาใช้ @sentry/nextjs
 */
export function parseDsn(dsn: string): { url: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const project = u.pathname.replace(/^\/+/, "");
    return u.username && /^\d+$/.test(project) ? { url: `${u.protocol}//${u.host}/api/${project}/store/`, key: u.username } : null;
  } catch {
    return null;
  }
}

export const scrub = (text: string) => text.replace(/[^\s@"']+@[^\s@"']+\.\w+/g, "[email]").replace(/\d{9,}/g, "[number]").slice(0, 1000);

let windowStart = 0;
let sent = 0;

export async function reportError(error: unknown, path: string, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch): Promise<void> {
  const target = env.SENTRY_DSN ? parseDsn(env.SENTRY_DSN) : null;
  if (!target) return;
  // error ซ้ำรัว ๆ ไม่ควรกินโควตา — ไม่เกิน 30 ครั้งต่อนาที
  const now = Date.now();
  if (now - windowStart > 60_000) (windowStart = now), (sent = 0);
  if (++sent > 30) return;
  const e = error instanceof Error ? error : new Error(String(error));
  try {
    await fetcher(target.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${target.key}` },
      body: JSON.stringify({
        platform: "node",
        level: "error",
        environment: env.NODE_ENV,
        transaction: path.split("?")[0],
        exception: { values: [{ type: e.name, value: scrub(e.message) }] },
        extra: { stack: scrub(e.stack?.split("\n").slice(1, 12).join("\n") ?? "") },
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // การแจ้งเตือนพลาดต้องไม่กระทบคำขอเดิม
  }
}
