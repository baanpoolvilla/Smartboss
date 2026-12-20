/**
 * ส่ง error 500 ของ API ระบบบุคคลเข้า Sentry — TOR แถว 145 · ปิดจนกว่าจะตั้ง SENTRY_DSN
 * ส่งเฉพาะชนิด ข้อความ (ตัดอีเมลและเลขยาว) และ stack — ไม่ส่งคำขอหรือผู้ใช้ · ตัวเดียวกับ apps/web/lib/sentry-lite.ts
 */
const scrub = (text: string) => text.replace(/[^\s@"']+@[^\s@"']+\.\w+/g, '[email]').replace(/\d{9,}/g, '[number]').slice(0, 1000);
let windowStart = 0;
let sent = 0;

export function reportError(error: unknown, env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): void {
  if (!env.SENTRY_DSN) return;
  try {
    const dsn = new URL(env.SENTRY_DSN);
    const project = dsn.pathname.replace(/^\/+/, '');
    if (!dsn.username || !/^\d+$/.test(project)) return;
    const now = Date.now();
    if (now - windowStart > 60_000) {
      windowStart = now;
      sent = 0;
    }
    if (++sent > 30) return;
    const e = error instanceof Error ? error : new Error(String(error));
    void fetcher(`${dsn.protocol}//${dsn.host}/api/${project}/store/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.username}` },
      body: JSON.stringify({
        platform: 'node',
        level: 'error',
        environment: env.NODE_ENV,
        server_name: 'workforce-api',
        exception: { values: [{ type: e.name, value: scrub(e.message) }] },
        extra: { stack: scrub(e.stack?.split('\n').slice(1, 12).join('\n') ?? '') },
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  } catch {
    // การแจ้งเตือนพลาดต้องไม่กระทบคำตอบของคำขอ
  }
}
