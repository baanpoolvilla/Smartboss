/**
 * แจ้งอีเมลเมื่อ "บริษัทใดบริษัทหนึ่ง" ใช้งานไม่ได้ (TOR แถว 145 · ผู้ใช้ 24/12/2569)
 * ส่งถึงเจ้าของบริษัทนั้น และถึงทีม SmartBoss (ALERT_EMAIL_TO) · ไม่ตั้ง ALERT_EMAIL_TO = ปิดทั้งหมด
 * ALERT_OWNER_EMAIL=0 = บอกเฉพาะทีมเรา ไม่ส่งถึงลูกค้า
 *
 * ทั้งเว็บล่มไฟล์นี้ส่งไม่ได้ (เว็บตายไปด้วย) — ใช้ deploy/alert-5xx.sh ที่รันแยกจากเว็บ
 * นับในหน่วยความจำเหมือนตัวอื่นของเว็บตัวเดียว · รีสตาร์ตแล้วเริ่มนับใหม่
 */
const WINDOW_MS = 5 * 60_000;
const QUIET_MS = 60 * 60_000;
const MAX_PER_HOUR = 20;

interface Hit { at: number; user: string; path: string }
export interface CompanyTrouble { orgId: string; errors: number; users: number; paths: string[] }

const hits = new Map<string, Hit[]>();
const lastAlert = new Map<string, number>();

/** หลายคนเจอ 10 ครั้งใน 5 นาที หรือคนเดียวเจอ 20 ครั้ง — คนเดียวเจอหน้าเสียครั้งสองครั้งไม่ใช่ "บริษัทล่ม" */
export function noteCompanyError(orgId: string, user: string, path: string, now = Date.now()): CompanyTrouble | null {
  for (const [id, list] of hits) if (now - list[list.length - 1]!.at > WINDOW_MS) hits.delete(id);
  for (const [id, at] of lastAlert) if (now - at > QUIET_MS) lastAlert.delete(id);
  const recent = [...(hits.get(orgId) ?? []).filter((h) => now - h.at <= WINDOW_MS), { at: now, user, path: path.split("?")[0]! }].slice(-200);
  hits.set(orgId, recent);
  const users = new Set(recent.map((h) => h.user)).size;
  if (recent.length < (users > 1 ? 10 : 20)) return null;
  if (lastAlert.has(orgId) || lastAlert.size >= MAX_PER_HOUR) return null;
  lastAlert.set(orgId, now);
  return { orgId, errors: recent.length, users, paths: [...new Set(recent.map((h) => h.path))].slice(0, 5) };
}

export function troubleMails(t: CompanyTrouble, company: string, ownerEmail: string | null, env: Record<string, string | undefined>) {
  const mails = (env.ALERT_EMAIL_TO ?? "").split(",").map((to) => to.trim()).filter(Boolean).map((to) => ({
    to,
    subject: `SmartBoss: บริษัท ${company} ใช้งานมีปัญหา`,
    lines: [`ใน 5 นาทีที่ผ่านมา บริษัท ${company} เจอหน้าจอผิดพลาด ${t.errors} ครั้ง จากผู้ใช้ ${t.users} คน`, `หน้าที่เจอ: ${t.paths.join(", ")}`, "จะไม่ส่งซ้ำเรื่องบริษัทนี้อีก 1 ชั่วโมง"],
  }));
  if (mails.length && ownerEmail && env.ALERT_OWNER_EMAIL !== "0" && !mails.some((m) => m.to.toLowerCase() === ownerEmail.toLowerCase())) {
    mails.push({
      to: ownerEmail,
      subject: "SmartBoss: ระบบของบริษัทคุณขัดข้องชั่วคราว",
      lines: [`พนักงานของ ${company} ${t.users} คนเปิดบางหน้าใน SmartBoss ไม่ได้ในช่วง 5 นาทีที่ผ่านมา`, "ทีมงาน SmartBoss ได้รับแจ้งแล้ว คุณไม่ต้องทำอะไร ลองเปิดใหม่ได้ในอีกสักครู่"],
    });
  }
  return mails;
}

/** เรียกจาก onRequestError · อ่านว่าเป็นบริษัทไหนจากคุกกี้ของคำขอที่พัง · พลาดตรงไหนก็เงียบ ไม่กระทบคำขอเดิม */
export async function alertCompanyError(request: { path: string; headers: Record<string, string | string[] | undefined> }): Promise<void> {
  try {
    const { COOKIE_ACCESS, verifyAccessToken } = await import("@smartboss/auth");
    const cookie = String(request.headers.cookie ?? "");
    const token = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE_ACCESS}=`))?.slice(COOKIE_ACCESS.length + 1);
    const claims = token ? await verifyAccessToken(token) : null;
    if (!claims?.orgId) return;
    const trouble = noteCompanyError(claims.orgId, claims.sub, request.path);
    if (!trouble) return;
    const { prisma } = await import("@smartboss/database");
    const org = await prisma.organization.findUnique({ where: { id: trouble.orgId }, select: { name: true, ownerUserId: true } }).catch(() => null);
    const owner = org?.ownerUserId
      ? await prisma.user.findFirst({ where: { orgId: trouble.orgId, id: org.ownerUserId, isActive: true }, select: { email: true } }).catch(() => null)
      : null;
    const { sendMail } = await import("./onboarding/mailer");
    for (const mail of troubleMails(trouble, org?.name ?? trouble.orgId, owner?.email ?? null, process.env)) await sendMail(mail);
  } catch (error) {
    console.error("[alert] แจ้งปัญหาของบริษัทไม่สำเร็จ", error);
  }
}
