import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { STAFF_LEVEL_ROLES, listOpenInvites } from "@/modules/admin/data/invites";
import { MAIN_ROLE_CODES, roleGuide } from "@/lib/onboarding/roles";
import { ceoTitle } from "@/lib/ceo-title";
import { InviteForms } from "./invite-forms";

/**
 * เชิญคนเข้าบริษัท (13/12/2569) — ลิงก์ส่งในกลุ่ม LINE หรือส่งทางอีเมล (วางรายชื่อจาก Excel ได้)
 * คนรับตั้งชื่อ/รหัสผ่านเอง ไม่ต้องให้ผู้ดูแลตั้งรหัสให้ทีละคน
 */
export const dynamic = "force-dynamic";

export default async function InvitePage() {
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.userManage)) redirect("/admin/users");
  const canAssignAnyRole = hasPermission(session, ADMIN_PERMS.roleManage);
  const boss = await ceoTitle(session.orgId);
  const [roles, departments, invites] = await Promise.all([
    prisma.role.findMany({ where: { orgId: session.orgId }, select: { code: true, name: true } }),
    prisma.department.findMany({ where: { orgId: session.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    listOpenInvites(session.orgId),
  ]);
  const allowed = roles.filter((r) => r.code !== "SUPER_ADMIN" && (canAssignAnyRole || STAFF_LEVEL_ROLES.includes(r.code)));
  const order = (c: string) => {
    const i = (MAIN_ROLE_CODES as readonly string[]).indexOf(c);
    return i < 0 ? 10 : i;
  };
  const roleOptions = allowed
    .sort((a, b) => order(a.code) - order(b.code))
    // ฝ่ายบุคคลเป็นปุ่มให้กดเลยในหน้าเชิญ ไม่ซ่อนในรายการ (ผู้ใช้ 14/12/2569 "เชิญว่าใครเป็น HR")
    .map((r) => ({ code: r.code, ...roleGuide(r.code, boss), main: (MAIN_ROLE_CODES as readonly string[]).includes(r.code) || r.code === "HR_OFFICER" }));
  const roleName = new Map(roleOptions.map((r) => [r.code, r.label]));
  const deptName = new Map(departments.map((d) => [d.id, d.name]));

  return (
    <AppScaffold title="เชิญคนเข้าบริษัท" width="max-w-none" backHref="/admin/users">
      <InviteForms
        roles={roleOptions}
        departments={departments}
        invites={invites.map((i) => ({
          id: i.id,
          kind: i.kind as "email" | "link",
          email: i.email,
          roleLabel: roleName.get(i.roleCode) ?? i.roleCode,
          departmentName: i.departmentId ? (deptName.get(i.departmentId) ?? null) : null,
          uses: i.uses,
          maxUses: i.maxUses,
          expiresAt: i.expiresAt.toISOString(),
        }))}
      />
    </AppScaffold>
  );
}
