import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { Field, inputClass } from "@/modules/admin/components/ui";
import { createDepartmentAction } from "../../actions";
import { getTx } from "@/lib/i18n-server";

export default async function NewDepartmentPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.departmentManage)) redirect("/admin/departments");

  return (
    <AppScaffold title={tx.raw("k803")} width="max-w-none" backHref="/admin/departments">
      <Card className="p-5">
        <form action={createDepartmentAction} className="flex flex-col gap-4">
          <Field label={tx.raw("k808")} hint={tx.raw("k809")}>
            <input name="name" required maxLength={80} className={inputClass} />
          </Field>

          <Field label={tx.raw("k800")}>
            <input name="description" maxLength={200} className={inputClass} />
          </Field>

          <p className="text-xs text-(--ink-soft)">{tx.raw("k810")}</p>

          <div>
            <Button type="submit" className="w-full sm:w-40">{tx.raw("k803")}</Button>
          </div>
        </form>
      </Card>
    </AppScaffold>
  );
}
