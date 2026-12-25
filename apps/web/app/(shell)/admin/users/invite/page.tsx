import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { STAFF_LEVEL_ROLES } from "@/modules/admin/data/invites";
import { MAIN_ROLE_CODES, roleGuide } from "@/lib/onboarding/roles";
import { onboardingText } from "@/lib/onboarding/translate";
import { InviteForms } from "./invite-forms";
import { getTx } from "@/lib/i18n-server";

/**
 * เชิญคนเข้าบริษัท (13/12/2569) — ลิงก์ส่งในกลุ่ม LINE หรือส่งทางอีเมล (วางรายชื่อจาก Excel ได้)
 * คนรับตั้งชื่อ/รหัสผ่านเอง ไม่ต้องให้ผู้ดูแลตั้งรหัสให้ทีละคน
 */
export const dynamic = "force-dynamic";

export default async function InvitePage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();

  const order = (c: string) => {
    const i = (MAIN_ROLE_CODES as readonly string[]).indexOf(c);
    return i < 0 ? 10 : i;
  };  const _data = await readData("admin.usersInvite", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { roles, departments, invites } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canAssignAnyRole = hasPermission(session, ADMIN_PERMS.roleManage);
  const boss = await ceoTitle(session.orgId);
  const allowed = roles.filter((r) => r.code !== "SUPER_ADMIN" && (canAssignAnyRole || STAFF_LEVEL_ROLES.includes(r.code)));
  const options = allowed
    .sort((a, b) => order(a.code) - order(b.code))
    // ฝ่ายบุคคลเป็นปุ่มให้กดเลยในหน้าเชิญ ไม่ซ่อนในรายการ (ผู้ใช้ 14/12/2569 "เชิญว่าใครเป็น HR")
    .map((r) => ({ code: r.code, ...roleGuide(r.code, boss), main: (MAIN_ROLE_CODES as readonly string[]).includes(r.code) || r.code === "HR_OFFICER" }));
  const roleOptions = await onboardingText(options, tx.en);
  const roleName = new Map(roleOptions.map((r) => [r.code, r.label]));
  const deptName = new Map(departments.map((d) => [d.id, d.name]));

  return (
    <AppScaffold title={tx.raw("k787")} width="max-w-none" backHref="/admin/users">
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
