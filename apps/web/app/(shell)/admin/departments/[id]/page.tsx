import { emailLabel } from "@/lib/no-email";
import { readData } from "@/lib/data-api/read";
import { redirect, notFound } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { Field, SectionCard, inputClass, selectClass, Pill } from "@/modules/admin/components/ui";
import { ConfirmSubmit } from "@/modules/admin/components/confirm-submit";
import {
  addDepartmentHeadAction,
  deleteDepartmentAction,
  removeDepartmentHeadAction,
  updateDepartmentAction,
} from "../../actions";
import { getAreaTx } from "@/lib/area-tx/server";

export default async function DepartmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tx = await getAreaTx("office-ui");
  const { id } = await params;
  const session = await requireOrg();
  const _data = await readData("admin.departmentsId", { id });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { department, users, reportTaskHeadId } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  const canEdit = hasPermission(session, ADMIN_PERMS.departmentManage);
  const headUserIds = new Set(department.heads.map((h) => h.userId));
  const candidateUsers = users.filter((u) => u.isActive && !headUserIds.has(u.id));

  // แค่เตือน ไม่บังคับให้ตรงกัน — สองระบบนี้ตั้งใจแยกกันตอนนี้ (ดูคอมเมนต์ที่
  // getReportTaskDepartmentHeadId) แต่ถ้าตั้งไว้คนละคน ควรมีใครสักคนรู้
  const reportTaskHeadMismatch =
    reportTaskHeadId && !headUserIds.has(reportTaskHeadId)
      ? (users.find((u) => u.id === reportTaskHeadId)?.name ?? tx.raw("k22"))
      : null;

  return (
    <AppScaffold title={department.name} width="max-w-none" backHref="/admin/departments">
      <div className="flex flex-col gap-4">
        <SectionCard title={tx.raw("k23")}>
          {canEdit ? (
            <form action={updateDepartmentAction} className="flex flex-col gap-3">
              <input type="hidden" name="departmentId" value={department.id} />
              <Field label={tx.raw("k24")}>
                <input name="name" defaultValue={department.name} required className={inputClass} />
              </Field>
              <Field label={tx.raw("k25")}>
                <input
                  name="description"
                  defaultValue={department.description ?? ""}
                  className={inputClass}
                />
              </Field>
              <div>
                <Button type="submit" size="sm">{tx.raw("k26")}</Button>
              </div>
            </form>
          ) : (
            <div className="text-sm text-(--ink)">
              {department.description && <p>{department.description}</p>}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={tx.raw("k27")}
          description={tx.raw("k28")}
        >
          {reportTaskHeadMismatch && (
            <p className="mb-3 rounded-md border border-(--warn)/30 bg-(--warn)/5 p-2.5 text-xs text-(--ink)">{tx.raw("k29")}<span className="font-medium">{reportTaskHeadMismatch}</span>{tx.raw("k30")}</p>
          )}
          {department.heads.length === 0 ? (
            <p className="text-sm text-(--ink-soft)">{tx.raw("k31")}</p>
          ) : (
            <div className="mb-3 flex flex-wrap gap-2">
              {department.heads.map((h) => (
                <Pill key={h.userId} color="#1B2537">
                  {h.name}
                  {canEdit && (
                    <form action={removeDepartmentHeadAction} className="inline">
                      <input type="hidden" name="departmentId" value={department.id} />
                      <input type="hidden" name="userId" value={h.userId} />
                      <button
                        type="submit"
                        className="ml-1 text-(--ink-soft) hover:text-(--ink)"
                        aria-label={tx("k32", { p0: String(h.name) })}
                      >
                        ×
                      </button>
                    </form>
                  )}
                </Pill>
              ))}
            </div>
          )}

          {canEdit && candidateUsers.length > 0 && (
            <form action={addDepartmentHeadAction} className="flex items-end gap-2">
              <input type="hidden" name="departmentId" value={department.id} />
              <div className="flex-1">
                <Field label={tx.raw("k33")}>
                  <select name="userId" required className={selectClass}>
                    <option value="">{tx.raw("k34")}</option>
                    {candidateUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({emailLabel(u.email)})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Button type="submit" size="sm">{tx.raw("k35")}</Button>
            </form>
          )}
        </SectionCard>

        {canEdit && (
          <SectionCard title={tx.raw("k36")}>
            <form action={deleteDepartmentAction}>
              <input type="hidden" name="departmentId" value={department.id} />
              <ConfirmSubmit
                message={tx("k37", { p0: String(department.name) })}
                variant="danger"
              >{tx.raw("k38")}</ConfirmSubmit>
            </form>
            <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k39")}</p>
          </SectionCard>
        )}
      </div>
    </AppScaffold>
  );
}
