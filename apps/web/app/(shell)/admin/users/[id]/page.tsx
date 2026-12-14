import { canAssignAnyRole, manageBlockReason } from "@/modules/admin/data/role-authority";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { Building2, ShieldCheck } from "lucide-react";
import { requireOrg, hasPermission, isSuperAdmin } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { getOrgUser, getUserAnyOrg } from "@/modules/admin/data/users";
import { listAllOrganizations } from "@/modules/admin/data/orgs";
import { listRoles } from "@/modules/admin/data/roles";
import { countDepartmentsHeadedBy, listDepartments } from "@/modules/admin/data/departments";
import { loadSecuritySettings } from "@/lib/security-settings";
import {
  Field,
  Pill,
  SectionCard,
  inputClass,
  selectClass,
} from "@/modules/admin/components/ui";
import { ConfirmSubmit } from "@/modules/admin/components/confirm-submit";
import { DeleteUserButton } from "@/modules/admin/components/delete-user-button";
import {
  deleteUserAction,
  moveUserOrgAction,
  resetPasswordAction,
  resetTwoFactorAction,
  setUserActiveAction,
  setUserDepartmentAction,
  setUserRolesAction,
  unlockUserAction,
  updateUserAction,
} from "../../actions";
import { PasswordInput } from "@/components/password-input";

function fmt(d: Date): string {
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

export default async function AdminUserDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ moveTo?: string }>;
}) {
  const { id } = await params;
  const { moveTo } = await searchParams;
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.userView)) redirect("/admin");
  // หัวหน้า (ไม่มีสิทธิ์จัดการบทบาท) เปิดบัญชีระดับสูงกว่าได้แต่แก้ไม่ได้ · เปลี่ยนบทบาทตัวเองไม่ได้ (role-authority.ts)
  const blockReason = hasPermission(session, ADMIN_PERMS.userManage) ? await manageBlockReason(session, id) : null;
  const canManage = hasPermission(session, ADMIN_PERMS.userManage) && !blockReason;

  const superAdmin = isSuperAdmin(session);

  // SUPER_ADMIN เปิดดูผู้ใช้ของบริษัทไหนก็ได้ คนอื่นเห็นเฉพาะบริษัทตัวเอง —
  // ตัวที่ไม่ต้องรอ user (ความยาวรหัสผ่านขั้นต่ำ, รายชื่อบริษัท) ยิงคู่ขนานไปเลย
  const [user, { passwordMinLength }, organizations] = await Promise.all([
    superAdmin ? getUserAnyOrg(id) : getOrgUser(session.orgId, id),
    loadSecuritySettings(session.orgId),
    superAdmin ? listAllOrganizations() : Promise.resolve([]),
  ]);
  if (!user) notFound();

  // บทบาท/แผนกต้องมาจากบริษัท "ที่ผู้ใช้คนนี้สังกัด" ไม่ใช่บริษัทของคนที่กำลังดู
  // ทั้งสามตัวนี้ขึ้นกับ user แล้ว แต่ไม่ได้ขึ้นกับกันเอง ยิงคู่ขนานได้
  const [allRoles, departments, headOfCount] = await Promise.all([
    user.orgId ? listRoles(user.orgId) : Promise.resolve([]),
    user.orgId ? listDepartments(user.orgId) : Promise.resolve([]),
    countDepartmentsHeadedBy(user.id),
  ]);
  const orgRoles = allRoles.filter((r) => !r.isSystem);

  const currentOrgName =
    organizations.find((o) => o.id === user.orgId)?.name ?? null;

  // บริษัทปลายทางที่กำลังจะย้ายไป — ต้องโหลดบทบาทของบริษัทนั้นมาให้เลือกด้วย
  const moveTarget =
    superAdmin && moveTo && moveTo !== user.orgId
      ? (organizations.find((o) => o.id === moveTo) ?? null)
      : null;
  const moveTargetRoles = moveTarget
    ? (await listRoles(moveTarget.id)).filter((r) => !r.isSystem)
    : [];
  const heldRoleIds = new Set(user.roles.map((r) => r.roleId));
  const systemRoles = user.roles.filter((r) => r.role.isSystem);
  const isSelf = user.id === session.userId;
  const canEditRoles = canManage && (canAssignAnyRole(session) || !isSelf);

  return (
    <AppScaffold title={user.name} width="max-w-none" backHref="/admin/users">
      <div className="flex flex-col gap-4">
        {/* ─── ข้อมูลพื้นฐาน ─── */}
        <SectionCard title="ข้อมูลผู้ใช้">
          <p className="mb-3 text-sm text-(--ink-soft)">
            {user.email}
            {!user.isActive && (
              <span className="ml-2">
                <Pill color="#DC2626">ปิดใช้งาน</Pill>
              </span>
            )}
          </p>
          <p className="mb-3 text-xs text-(--ink-soft)">
            สร้างเมื่อ {fmt(user.createdAt)}
          </p>

          {superAdmin && (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-(--ink-soft)">
              <Building2 className="h-3.5 w-3.5" />
              สังกัด{" "}
              <span className="font-semibold text-(--ink)">
                {currentOrgName ?? "ระดับแพลตฟอร์ม (ไม่สังกัดบริษัท)"}
              </span>
            </p>
          )}

          {systemRoles.length > 0 && (
            <p className="mb-3 flex items-center gap-2 text-xs text-(--ink-soft)">
              <Pill color="#8B5CF6">
                <ShieldCheck className="h-3 w-3" />
                {systemRoles.map((r) => r.role.name).join(", ")}
              </Pill>
              บทบาทระดับระบบ — แก้ไขจากหน้านี้ไม่ได้
            </p>
          )}

          {canManage ? (
            <form action={updateUserAction} className="flex flex-col gap-3">
              <input type="hidden" name="userId" value={user.id} />
              <Field label="ชื่อ-นามสกุล">
                <input
                  name="name"
                  defaultValue={user.name}
                  required
                  maxLength={120}
                  className={inputClass}
                />
              </Field>
              <Field label="LINE User ID" hint="สำหรับส่งแจ้งเตือนผ่าน LINE">
                <input
                  name="lineUserId"
                  defaultValue={user.lineUserId ?? ""}
                  placeholder="Uxxxxxxxx..."
                  className={inputClass}
                />
              </Field>
              <div>
                <Button type="submit" size="sm">
                  บันทึก
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-(--ink)">{user.name}</p>
          )}
        </SectionCard>

        {blockReason && (
          <p className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink-soft)" data-testid="user-locked">
            {blockReason}
          </p>
        )}

        {/* ─── บทบาท ─── */}
        <SectionCard
          title="บทบาท"
          description="กำหนดได้หลายบทบาท สิทธิ์จะรวมกันทั้งหมด"
        >
          {orgRoles.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">
              ยังไม่มีบทบาทของบริษัท
            </p>
          ) : (
            <form action={setUserRolesAction} className="flex flex-col gap-2">
              <input type="hidden" name="userId" value={user.id} />
              {orgRoles.map((r) => (
                <label
                  key={r.id}
                  className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) p-2.5"
                >
                  <input
                    type="checkbox"
                    name="roleIds"
                    value={r.id}
                    defaultChecked={heldRoleIds.has(r.id)}
                    disabled={!canEditRoles}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-(--ink)">
                      {r.name}{" "}
                      <span className="font-normal text-(--ink-soft)">
                        ({r.code})
                      </span>
                    </span>
                    {r.description && (
                      <span className="block text-xs text-(--ink-soft)">
                        {r.description}
                      </span>
                    )}
                  </span>
                </label>
              ))}
              {canEditRoles && (
                <div className="mt-1">
                  <Button type="submit" size="sm">
                    บันทึกบทบาท
                  </Button>
                </div>
              )}
            </form>
          )}
        </SectionCard>

        {/* ─── แผนก ─── */}
        <SectionCard
          title="แผนก"
          description="มีได้อย่างละหนึ่ง — เป็นข้อมูลโครงสร้างองค์กร ไม่มีผลต่อสิทธิ์เมนู (สิทธิ์มาจากบทบาทเท่านั้น)"
        >
          {departments.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">
              ยังไม่มีแผนกของบริษัท — สร้างได้ที่{" "}
              <Link href="/admin/departments" className="underline">
                แผนก
              </Link>
            </p>
          ) : (
            <form action={setUserDepartmentAction} className="flex flex-col gap-3">
              <input type="hidden" name="userId" value={user.id} />
              <Field label="แผนก">
                <select
                  name="departmentId"
                  defaultValue={user.departmentId ?? ""}
                  disabled={!canManage}
                  className={selectClass}
                >
                  <option value="">ไม่ระบุ</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              {canManage && (
                <div>
                  <Button type="submit" size="sm">
                    บันทึกแผนก
                  </Button>
                </div>
              )}
            </form>
          )}
        </SectionCard>

        {/* ─── ย้ายบริษัท (เฉพาะผู้ดูแลระบบสูงสุด) ─── */}
        {superAdmin && canManage && !isSelf && (
          <SectionCard
            title="ย้ายไปบริษัทอื่น"
            description="บทบาทผูกกับบริษัท การย้ายจะล้างบทบาทเดิมและให้เลือกบทบาทใหม่ ผู้ใช้จะถูกออกจากระบบทุกอุปกรณ์"
          >
            {/* เลือกบริษัทก่อน (GET) เพื่อโหลดบทบาทของบริษัทนั้น แล้วค่อยยืนยัน */}
            <form method="GET" className="mb-3 flex flex-wrap items-end gap-3">
              <label className="flex min-w-[220px] flex-1 flex-col gap-1">
                <span className="text-xs font-medium text-(--ink-soft)">
                  บริษัทปลายทาง
                </span>
                <select
                  name="moveTo"
                  defaultValue={moveTarget?.id ?? ""}
                  className={selectClass}
                >
                  <option value="">เลือกบริษัท</option>
                  {organizations
                    .filter((o) => o.id !== user.orgId)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.isActive ? "" : " (ปิดใช้งาน)"}
                      </option>
                    ))}
                </select>
              </label>
              <Button type="submit" size="sm" variant="outline">
                โหลดบทบาท
              </Button>
            </form>

            {moveTarget && (
              <form action={moveUserOrgAction} className="flex flex-col gap-3">
                <input type="hidden" name="userId" value={user.id} />
                <input type="hidden" name="orgId" value={moveTarget.id} />
                <Field
                  label={`บทบาทใน ${moveTarget.name} *`}
                  hint="สิทธิ์สูงสุดของบริษัทคือ ผู้ดูแลบริษัท (ADMIN)"
                >
                  <select
                    name="roleId"
                    required
                    defaultValue=""
                    className={selectClass}
                  >
                    <option value="" disabled>
                      เลือกบทบาท
                    </option>
                    {moveTargetRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                </Field>
                <div>
                  <ConfirmSubmit
                    message={`ย้าย ${user.name} ไปบริษัท ${moveTarget.name}? บทบาทเดิมจะถูกล้างทั้งหมด`}
                  >
                    ย้ายบริษัท
                  </ConfirmSubmit>
                </div>
              </form>
            )}
          </SectionCard>
        )}

        {canManage && (
          <>
            {/* ─── รหัสผ่าน ─── */}
            <SectionCard
              title="ตั้งรหัสผ่านใหม่"
              description="ตั้งแล้วผู้ใช้จะถูกออกจากระบบทุกอุปกรณ์"
            >
              <form action={resetPasswordAction} className="flex flex-col gap-3">
                <input type="hidden" name="userId" value={user.id} />
                <Field label="รหัสผ่านใหม่" hint={`อย่างน้อย ${passwordMinLength} ตัวอักษร`}>
                  <PasswordInput
                    name="password"
                    required
                    minLength={passwordMinLength}
                    autoComplete="new-password"
                    className={inputClass}
                  />
                </Field>
                <div>
                  <Button type="submit" size="sm" variant="outline">
                    ตั้งรหัสผ่านใหม่
                  </Button>
                </div>
              </form>
            </SectionCard>

            {/* ─── ยืนยันตัวตน 2 ชั้น ─── */}
            <SectionCard
              title="ยืนยันตัวตน 2 ชั้น"
              description="ผู้ใช้เปิด/ปิดเองที่ บัญชีของฉัน › ความปลอดภัย"
            >
              {user.totpEnabledAt ? (
                <form action={resetTwoFactorAction} className="flex flex-col gap-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <p className="text-sm text-(--ink)">
                    เปิดอยู่ตั้งแต่ {fmt(user.totpEnabledAt)}
                  </p>
                  <p className="text-xs text-(--ink-soft)">
                    ใช้เมื่อผู้ใช้ทำมือถือหายและไม่มีรหัสสำรอง — ล้างแล้วเข้าได้ด้วยรหัสผ่านอย่างเดียว
                    แล้วให้เจ้าตัวตั้งใหม่เอง · ระบบบันทึกประวัติและแจ้งเจ้าของบัญชี
                    <strong className="text-(--ink)"> ยืนยันตัวตนของคนขอให้แน่ใจก่อนกด</strong>
                  </p>
                  <div>
                    <Button type="submit" size="sm" variant="outline">
                      ล้างยืนยันตัวตน 2 ชั้น
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-(--ink-soft)">ยังไม่ได้เปิด</p>
              )}
            </SectionCard>

            {/* ─── สถานะ / ลบ ─── */}
            <SectionCard title="สถานะบัญชี">
              {user.isActive && user.disableOn && (
                <p className="mb-3 rounded-md border border-(--tone-warn) p-3 text-xs text-(--ink)">
                  บัญชีนี้จะถูกปิดเองหลังวันที่{" "}
                  {user.disableOn.toLocaleDateString("th-TH", { dateStyle: "medium", timeZone: "UTC" })}{" "}
                  (ตั้งไว้ตอนแจ้งพ้นสภาพในระบบบุคคล) — ยกเลิกได้โดยกดปิดใช้งานแล้วเปิดใช้งานใหม่
                </p>
              )}
              {user.lockedUntil && user.lockedUntil > new Date() && (
                <div className="mb-3 rounded-md border border-(--warn)/30 bg-(--warn)/5 p-3">
                  <p className="mb-2 text-xs text-(--ink)">
                    บัญชีถูกล็อกจากการกรอกรหัสผิดหลายครั้ง — จะปลดเองเมื่อ{" "}
                    {user.lockedUntil.toLocaleTimeString("th-TH", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Asia/Bangkok",
                    })}{" "}
                    น. หรือกดปลดตอนนี้เลยก็ได้
                  </p>
                  <form action={unlockUserAction}>
                    <input type="hidden" name="userId" value={user.id} />
                    <Button type="submit" size="sm" variant="outline">
                      ปลดล็อกบัญชี
                    </Button>
                  </form>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <form action={setUserActiveAction}>
                  <input type="hidden" name="userId" value={user.id} />
                  <input
                    type="hidden"
                    name="isActive"
                    value={user.isActive ? "0" : "1"}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={isSelf && user.isActive}
                  >
                    {user.isActive ? "ปิดใช้งานบัญชี" : "เปิดใช้งานบัญชี"}
                  </Button>
                </form>

                <form action={deleteUserAction} className="flex items-center gap-2">
                  <input type="hidden" name="userId" value={user.id} />
                  <DeleteUserButton userName={user.name} headOfCount={headOfCount} disabled={isSelf} />
                </form>
              </div>
              {isSelf && (
                <p className="mt-2 text-xs text-(--ink-soft)">
                  ปิดใช้งานหรือลบบัญชีของตัวเองไม่ได้
                </p>
              )}
              {headOfCount > 0 && (
                <p className="mt-2 text-xs text-(--warn)">
                  คนนี้เป็นหัวหน้าแผนกอยู่ {headOfCount} แผนก — ลบแล้วแผนกจะไม่มีหัวหน้าจนกว่าจะตั้งใหม่
                </p>
              )}
            </SectionCard>
          </>
        )}
      </div>
    </AppScaffold>
  );
}
