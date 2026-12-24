import "server-only";
import { prisma } from "@smartboss/database";
import { forEachOrg } from "@/lib/cron-orgs";
import { sendMail } from "@/lib/onboarding/mailer";
import { claimTrialStage } from "@/lib/onboarding/state";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { notifyUsers, usersWithPermission } from "@/modules/maintenance/data/notify";
import { GRACE_DAYS, enforceEnabled } from "./entitlement";
import { trialSettled } from "./trial-settled";
import { trialMessage, trialStage } from "./trial-stage";

const DAY = 86_400_000;

/**
 * เตือนใกล้หมดช่วงใช้ฟรี (ผู้ใช้ 23/12/2569): เหลือ 7 / 3 / 1 วัน และวันที่หมด — ไม่เตือนทุกวัน
 * ถึงเฉพาะเจ้าของและคนที่จัดการบริษัทได้ · อีเมลเฉพาะ 7 / 1 วัน และวันที่หมด
 * รอบไหนไม่ได้รัน รอบถัดไปส่งเฉพาะขั้นล่าสุด · บริษัทที่หมดไปก่อนช่วงผ่อนผันไม่ถูกเตือนย้อนหลัง
 */
export async function runTrialReminders(now = new Date()): Promise<{ enabled: boolean; orgs: number; sent: number; errors: number }> {
  const out = { enabled: enforceEnabled(), orgs: 0, sent: 0, errors: 0 };
  if (!out.enabled) return out;
  const orgs = await prisma.organization.findMany({
    where: { isActive: true, signupSource: "self", trialEndsAt: { gt: new Date(now.getTime() - GRACE_DAYS * DAY), lte: new Date(now.getTime() + 7 * DAY) } },
    select: { id: true, name: true, trialEndsAt: true, ownerUserId: true },
  });
  out.orgs = orgs.length;
  const origin = process.env.NEXT_PUBLIC_APP_ORIGIN?.replace(/\/$/, "");
  const byId = new Map(orgs.map((o) => [o.id, o]));
  await forEachOrg("trial-remind", orgs.map((o) => o.id), async (id) => {
    const org = byId.get(id)!;
    try {
      const stage = trialStage(org.trialEndsAt!, now);
      if (stage === null || (await trialSettled(id))) return;
      if (!(await claimTrialStage(id, org.trialEndsAt!.toISOString(), stage))) return;
      const ids = [...new Set([...(org.ownerUserId ? [org.ownerUserId] : []), ...(await usersWithPermission(id, ADMIN_PERMS.orgManage))])];
      const people = await prisma.user.findMany({ where: { orgId: id, id: { in: ids }, isActive: true }, select: { id: true, email: true } });
      const m = trialMessage(stage, org.trialEndsAt!);
      // ข้อความเก่าบอกจำนวนวันที่ไม่จริงแล้ว
      await prisma.notification.deleteMany({ where: { orgId: id, type: "billing_trial" } });
      await notifyUsers(id, people.map((p) => p.id), { title: m.title, body: m.body, type: "billing_trial", referenceId: `trial-${stage}` });
      if (stage !== 3) for (const p of people) await sendMail({ to: p.email, subject: `${m.title} · ${org.name}`, lines: [`บริษัท ${org.name}`, m.title, m.body, "เปิด SmartBoss แล้วกดการ์ดบนหน้าหลักเพื่อดูราคาและชำระเงิน"], ...(origin ? { link: { url: `${origin}/billing`, label: "ดูราคาและชำระเงิน" } } : {}) });
      out.sent++;
    } catch (error) {
      console.error("[cron] trial-remind", id, error);
      out.errors++;
    }
  });
  return out;
}
