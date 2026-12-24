import "server-only";
import { signAccessToken } from "@smartboss/auth/jwt";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";

/**
 * token อายุสั้นในนามคนของบริษัทนี้ที่ถือสิทธิ์ของระบบบุคคลครบตามที่ขอ (แบบเดียวกับ lib/attendance-recalc.ts)
 * ใช้เมื่อหน้าเว็บตรวจสิทธิ์ของคนกดเองแล้ว แต่ระบบบุคคลไม่ได้ให้สิทธิ์นั้นกับบทบาทของคนกด · ผู้เรียกต้องบันทึกเองว่าใครกด
 */
export async function tokenHolding(orgId: string, permissions: string[]): Promise<string | null> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ subject: string }[]>`
      SELECT p.subject
        FROM workforce.principals p
        JOIN workforce.principal_role_assignments a ON a.principal_id = p.id
        JOIN workforce.role_permissions rp ON rp.role_id = a.role_id
       WHERE p.status = 'ACTIVE' AND a.company_id IS NULL AND (a.expires_at IS NULL OR a.expires_at > now())
         AND rp.permission = ANY(${permissions})
       GROUP BY p.subject, p.created_at
      HAVING count(DISTINCT rp.permission) = ${permissions.length}
       ORDER BY p.created_at
       LIMIT 1`,
  );
  const sub = rows[0]?.subject;
  return sub ? signAccessToken({ sub, orgId, roles: [], permissions: [] }) : null;
}
