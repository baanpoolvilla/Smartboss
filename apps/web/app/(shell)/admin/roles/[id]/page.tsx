import { emailLabel } from "@/lib/no-email";
import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import {
  ADMIN_PERMS,
  ADMIN_PERM_LABELS,
} from "@/modules/admin/permissions";
import { HR_PERM_LABELS } from "@/modules/hr/permissions";
import { MAINT_PERM_LABELS } from "@/modules/maintenance/permissions";
import { ADS_PERM_LABELS } from "@/modules/ads/permissions";
import { LINE_INBOX_PERM_LABELS } from "@/modules/line_inbox/permissions";
import { DW_PERM_LABELS } from "@/modules/daily_worker/permissions";
import { REQ_PERM_LABELS } from "@/modules/requests/permissions";
import { SALARY_PERM_LABELS } from "@/modules/salary/permissions";
import {
  Field,
  Pill,
  SectionCard,
  inputClass,
  selectClass,
} from "@/modules/admin/components/ui";
import { PermissionMatrix } from "@/modules/admin/components/permission-matrix";
import { ConfirmSubmit } from "@/modules/admin/components/confirm-submit";
import {
  addRoleHeadAction,
  deleteRoleAction,
  removeRoleHeadAction,
  setRolePermissionsAction,
  updateRoleAction,
} from "../../actions";
import { ceoText } from "@/lib/ceo-title-shared";
import { getAreaTx } from "@/lib/area-tx/server";

/** รวมป้ายไทยของสิทธิ์จากทุกโมดูล */
const PERM_LABELS: Record<string, string> = {
  ...ADMIN_PERM_LABELS,
  ...HR_PERM_LABELS,
  ...MAINT_PERM_LABELS,
  ...ADS_PERM_LABELS,
  ...DW_PERM_LABELS,
  ...REQ_PERM_LABELS,
  ...SALARY_PERM_LABELS,
  ...LINE_INBOX_PERM_LABELS,
};

export default async function RoleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tx = await getAreaTx("office-ui");
  const { id } = await params;
  const session = await requireOrg();
  const [ceo, _data] = await Promise.all([ceoTitle(), readData("admin.rolesId", { id })]);
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { role, groups, departments, holders } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  // role ระบบดูได้อย่างเดียว
  const canEdit =
    hasPermission(session, ADMIN_PERMS.roleManage) && !role.isSystem;
  const canManageDept = hasPermission(session, ADMIN_PERMS.departmentManage);

  return (
    <AppScaffold title={role.name} width="max-w-none" backHref="/admin/roles">
      <div className="flex flex-col gap-4">
        <SectionCard title={tx.raw("k53")}>
          {role.isSystem && (
            <p className="mb-3 flex items-center gap-2 text-xs text-(--ink-soft)">
              <Pill color="#9E9E9E">
                <Lock className="h-3 w-3" />{tx.raw("k54")}</Pill>{tx.raw("k55")}</p>
          )}

          {canEdit ? (
            <form action={updateRoleAction} className="flex flex-col gap-3">
              <input type="hidden" name="roleId" value={role.id} />
              <Field label={tx.raw("k56")}>
                <input
                  name="name"
                  defaultValue={role.name}
                  required
                  className={inputClass}
                />
              </Field>
              <Field label={tx.raw("k25")}>
                <input
                  name="description"
                  defaultValue={role.description ?? ""}
                  className={inputClass}
                />
              </Field>
              <Field
                label={tx.raw("k57")}
                hint={tx.raw("k58")}
              >
                <select name="departmentId" defaultValue={role.departmentId ?? ""} className={selectClass}>
                  <option value="">{tx.raw("k59")}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="text-xs text-(--ink-soft)">{tx.raw("k60")}{" "}
                <Link href="/admin/departments/new" className="underline">{tx.raw("k61")}</Link>{" "}{tx.raw("k62")}</p>
              <p className="text-xs text-(--ink-soft)">{tx.raw("k63")}<span className="font-mono">{role.code}</span>{" "}{tx.raw("k64")}</p>
              <div>
                <Button type="submit" size="sm">{tx.raw("k26")}</Button>
              </div>
            </form>
          ) : (
            <div className="text-sm text-(--ink)">
              <p className="font-mono text-xs text-(--ink-soft)">
                {role.code}
              </p>
              {role.description && <p className="mt-1">{role.description}</p>}
            </div>
          )}
        </SectionCard>

        {/* ─── ทางลัดตั้งหัวหน้าแผนก (เฉพาะ role ที่ผูกแผนกไว้) ─── */}
        {role.departmentId && (
          <SectionCard
            title={tx("k65", { p0: String(role.departmentName ?? "") })}
            description={tx.raw("k66")}
          >
            {holders.length === 0 ? (
              <p className="text-sm text-(--ink-soft)">{tx.raw("k67")}</p>
            ) : (
              <div className="flex flex-col gap-2">
                {holders.map((u) => {
                  const isHead = u.headOfDepartmentIds.includes(role.departmentId!);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 rounded-(--radius) border border-(--line) p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-(--ink)">{u.name}</p>
                        <p className="truncate text-xs text-(--ink-soft)">{emailLabel(u.email)}</p>
                      </div>
                      {canManageDept ? (
                        <form action={isHead ? removeRoleHeadAction : addRoleHeadAction}>
                          <input type="hidden" name="roleId" value={role.id} />
                          <input type="hidden" name="departmentId" value={role.departmentId!} />
                          <input type="hidden" name="userId" value={u.id} />
                          <Button type="submit" size="sm" variant={isHead ? "outline" : "primary"}>
                            {isHead ? tx.raw("k68") : tx.raw("k69")}
                          </Button>
                        </form>
                      ) : (
                        isHead && <Pill color="#1B2537">{tx.raw("k27")}</Pill>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        )}

        {/* ─── สิทธิ์ ─── */}
        <SectionCard
          title={tx.raw("k70")}
          description={
            role.isSystem
              ? tx.raw("k71")
              : tx.raw("k72")
          }
        >
          {role.isSystem ? (
            <p className="text-sm text-(--ink-soft)">{tx.raw("k73")}</p>
          ) : (
            <form action={setRolePermissionsAction} className="flex flex-col gap-4">
              <input type="hidden" name="roleId" value={role.id} />
              <PermissionMatrix
                groups={groups}
                labels={Object.fromEntries(Object.entries(PERM_LABELS).map(([k, v]) => [k, ceoText(v, ceo)]))}
                defaultSelected={role.permissionIds}
                readOnly={!canEdit}
              />
              {canEdit && (
                <div>
                  <Button type="submit">{tx.raw("k74")}</Button>
                </div>
              )}
            </form>
          )}
        </SectionCard>

        {canEdit && (
          <SectionCard title={tx.raw("k75")}>
            <form action={deleteRoleAction}>
              <input type="hidden" name="roleId" value={role.id} />
              <ConfirmSubmit
                message={tx("k76", { p0: String(role.name) })}
                variant="danger"
              >{tx.raw("k77")}</ConfirmSubmit>
            </form>
            <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k78")}</p>
          </SectionCard>
        )}
      </div>
    </AppScaffold>
  );
}
