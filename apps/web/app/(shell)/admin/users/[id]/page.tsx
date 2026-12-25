import { emailLabel } from "@/lib/no-email";
import { readData } from "@/lib/data-api/read";
import { canAssignAnyRole } from "@/modules/admin/data/role-authority";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { Building2, ShieldCheck } from "lucide-react";
import { requireOrg, hasPermission, isSuperAdmin } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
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
import { LineLinkCard } from "@/modules/admin/components/line-link-card";
import { getAreaTx } from "@/lib/area-tx/server";

function fmt(d: Date, en: boolean): string {
  return new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", {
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
  const tx = await getAreaTx("office-ui");
  const { id } = await params;
  const { moveTo } = await searchParams;
  const session = await requireOrg();
  const _data = await readData("admin.usersId", { id, moveTo });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { blockReason, user, passwordMinLength, organizations, allRoles, departments, headOfCount, moveTarget, moveTargetRoles } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canManage = hasPermission(session, ADMIN_PERMS.userManage) && !blockReason;

  const superAdmin = isSuperAdmin(session);
  const orgRoles = allRoles.filter((r) => !r.isSystem);

  const currentOrgName =
    organizations.find((o) => o.id === user.orgId)?.name ?? null;
  const heldRoleIds = new Set(user.roles.map((r) => r.roleId));
  const systemRoles = user.roles.filter((r) => r.role.isSystem);
  const isSelf = user.id === session.userId;
  const canEditRoles = canManage && (canAssignAnyRole(session) || !isSelf);

  return (
    <AppScaffold title={user.name} width="max-w-none" backHref="/admin/users">
      <div className="flex flex-col gap-4">
        {/* ─── ข้อมูลพื้นฐาน ─── */}
        <SectionCard title={tx.raw("k99")}>
          <p className="mb-3 text-sm text-(--ink-soft)">
            {emailLabel(user.email)}
            {!user.isActive && (
              <span className="ml-2">
                <Pill color="#DC2626">{tx.raw("k660")}</Pill>
              </span>
            )}
          </p>
          <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("k100")}{fmt(user.createdAt, tx.en)}
          </p>

          {superAdmin && (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-(--ink-soft)">
              <Building2 className="h-3.5 w-3.5" />{tx.raw("k101")}{" "}
              <span className="font-semibold text-(--ink)">
                {currentOrgName ?? tx.raw("k93")}
              </span>
            </p>
          )}

          {systemRoles.length > 0 && (
            <p className="mb-3 flex items-center gap-2 text-xs text-(--ink-soft)">
              <Pill color="#8B5CF6">
                <ShieldCheck className="h-3 w-3" />
                {systemRoles.map((r) => r.role.name).join(", ")}
              </Pill>{tx.raw("k102")}</p>
          )}

          {canManage ? (
            <form action={updateUserAction} className="flex flex-col gap-3">
              <input type="hidden" name="userId" value={user.id} />
              <Field label={tx.raw("k103")}>
                <input
                  name="name"
                  defaultValue={user.name}
                  required
                  maxLength={120}
                  className={inputClass}
                />
              </Field>
              <input type="hidden" name="lineUserIdBefore" value={user.lineUserId ?? ""} />
              <Field label="LINE User ID" hint={tx.raw("k104")}>
                <input
                  key={user.lineUserId ?? ""}
                  name="lineUserId"
                  defaultValue={user.lineUserId ?? ""}
                  placeholder="Uxxxxxxxx..."
                  className={inputClass}
                />
              </Field>
              <div>
                <Button type="submit" size="sm">{tx.raw("k26")}</Button>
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
          title={tx.raw("k105")}
          description={tx.raw("k106")}
        >
          {orgRoles.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">{tx.raw("k107")}</p>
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
                  <Button type="submit" size="sm">{tx.raw("k108")}</Button>
                </div>
              )}
            </form>
          )}
        </SectionCard>

        {/* ─── แผนก ─── */}
        <SectionCard
          title={tx.raw("k109")}
          description={tx.raw("k110")}
        >
          {departments.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">{tx.raw("k111")}{" "}
              <Link href="/admin/departments" className="underline">{tx.raw("k109")}</Link>
            </p>
          ) : (
            <form action={setUserDepartmentAction} className="flex flex-col gap-3">
              <input type="hidden" name="userId" value={user.id} />
              <Field label={tx.raw("k109")}>
                <select
                  name="departmentId"
                  defaultValue={user.departmentId ?? ""}
                  disabled={!canManage}
                  className={selectClass}
                >
                  <option value="">{tx.raw("k112")}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              {canManage && (
                <div>
                  <Button type="submit" size="sm">{tx.raw("k113")}</Button>
                </div>
              )}
            </form>
          )}
        </SectionCard>

        {/* ─── ย้ายบริษัท (เฉพาะผู้ดูแลระบบสูงสุด) ─── */}
        {superAdmin && canManage && !isSelf && (
          <SectionCard
            title={tx.raw("k114")}
            description={tx.raw("k115")}
          >
            {/* เลือกบริษัทก่อน (GET) เพื่อโหลดบทบาทของบริษัทนั้น แล้วค่อยยืนยัน */}
            <form method="GET" className="mb-3 flex flex-wrap items-end gap-3">
              <label className="flex min-w-[220px] flex-1 flex-col gap-1">
                <span className="text-xs font-medium text-(--ink-soft)">{tx.raw("k116")}</span>
                <select
                  name="moveTo"
                  defaultValue={moveTarget?.id ?? ""}
                  className={selectClass}
                >
                  <option value="">{tx.raw("k117")}</option>
                  {organizations
                    .filter((o) => o.id !== user.orgId)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.isActive ? "" : tx.raw("k87")}
                      </option>
                    ))}
                </select>
              </label>
              <Button type="submit" size="sm" variant="outline">{tx.raw("k118")}</Button>
            </form>

            {moveTarget && (
              <form action={moveUserOrgAction} className="flex flex-col gap-3">
                <input type="hidden" name="userId" value={user.id} />
                <input type="hidden" name="orgId" value={moveTarget.id} />
                <Field
                  label={tx("k119", { p0: String(moveTarget.name) })}
                  hint={tx.raw("k120")}
                >
                  <select
                    name="roleId"
                    required
                    defaultValue=""
                    className={selectClass}
                  >
                    <option value="" disabled>{tx.raw("k121")}</option>
                    {moveTargetRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                </Field>
                <div>
                  <ConfirmSubmit
                    message={tx("k122", { p0: String(user.name), p1: String(moveTarget.name) })}
                  >{tx.raw("k123")}</ConfirmSubmit>
                </div>
              </form>
            )}
          </SectionCard>
        )}

        {canManage && <LineLinkCard userId={user.id} />}

        {canManage && (
          <>
            {/* ─── รหัสผ่าน ─── */}
            <SectionCard
              title={tx.raw("k124")}
              description={tx.raw("k125")}
            >
              <form action={resetPasswordAction} className="flex flex-col gap-3">
                <input type="hidden" name="userId" value={user.id} />
                <Field label={tx.raw("k126")} hint={tx("k127", { p0: String(passwordMinLength) })}>
                  <PasswordInput
                    name="password"
                    required
                    minLength={passwordMinLength}
                    autoComplete="new-password"
                    className={inputClass}
                  />
                </Field>
                <div>
                  <Button type="submit" size="sm" variant="outline">{tx.raw("k124")}</Button>
                </div>
              </form>
            </SectionCard>

            {/* ─── ยืนยันตัวตน 2 ชั้น ─── */}
            <SectionCard
              title={tx.raw("k4")}
              description={tx.raw("k128")}
            >
              {user.totpEnabledAt ? (
                <form action={resetTwoFactorAction} className="flex flex-col gap-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <p className="text-sm text-(--ink)">{tx.raw("k129")}{fmt(user.totpEnabledAt, tx.en)}
                  </p>
                  <p className="text-xs text-(--ink-soft)">{tx.raw("k130")}<strong className="text-(--ink)">{tx.raw("k131")}</strong>
                  </p>
                  <div>
                    <Button type="submit" size="sm" variant="outline">{tx.raw("k132")}</Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k133")}</p>
              )}
            </SectionCard>

            {/* ─── สถานะ / ลบ ─── */}
            <SectionCard title={tx.raw("k134")}>
              {user.isActive && user.disableOn && (
                <p className="mb-3 rounded-md border border-(--tone-warn) p-3 text-xs text-(--ink)">{tx.raw("k135")}{" "}
                  {user.disableOn.toLocaleDateString(tx.en ? "en-GB" : "th-TH", { dateStyle: "medium", timeZone: "UTC" })}{" "}{tx.raw("k136")}</p>
              )}
              {user.lockedUntil && user.lockedUntil > new Date() && (
                <div className="mb-3 rounded-md border border-(--warn)/30 bg-(--warn)/5 p-3">
                  <p className="mb-2 text-xs text-(--ink)">{tx.raw("k137")}{" "}
                    {user.lockedUntil.toLocaleTimeString(tx.en ? "en-GB" : "th-TH", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Asia/Bangkok",
                    })}{" "}{tx.raw("k138")}</p>
                  <form action={unlockUserAction}>
                    <input type="hidden" name="userId" value={user.id} />
                    <Button type="submit" size="sm" variant="outline">{tx.raw("k139")}</Button>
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
                    {user.isActive ? tx.raw("k140") : tx.raw("k141")}
                  </Button>
                </form>

                <form action={deleteUserAction} className="flex items-center gap-2">
                  <input type="hidden" name="userId" value={user.id} />
                  <DeleteUserButton userName={user.name} headOfCount={headOfCount} disabled={isSelf} />
                </form>
              </div>
              {isSelf && (
                <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k142")}</p>
              )}
              {headOfCount > 0 && (
                <p className="mt-2 text-xs text-(--warn)">{tx.raw("k143")}{headOfCount}{tx.raw("k144")}</p>
              )}
            </SectionCard>
          </>
        )}
      </div>
    </AppScaffold>
  );
}
