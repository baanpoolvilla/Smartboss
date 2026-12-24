import { redirect } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { Field, inputClass } from "@/modules/admin/components/ui";
import { createRoleAction } from "../../actions";
import { getTx } from "@/lib/i18n-server";

export default async function NewRolePage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  if (!hasPermission(session, ADMIN_PERMS.roleManage)) redirect("/admin/roles");

  return (
    <AppScaffold title={tx.raw("k789")} width="max-w-none" backHref="/admin/roles">
      <Card className="p-5">
        <form action={createRoleAction} className="flex flex-col gap-4">
          <Field label={tx.raw("k796")} hint={tx.raw("k797")}>
            <input name="name" required maxLength={80} className={inputClass} />
          </Field>

          <Field
            label={tx.raw("k798")}
            hint={tx.raw("k799")}
          >
            <input
              name="code"
              required
              pattern="[A-Za-z0-9_]{2,40}"
              placeholder="LEAD_TECH"
              className={`${inputClass} font-mono uppercase`}
            />
          </Field>

          <Field label={tx.raw("k800")}>
            <input name="description" maxLength={200} className={inputClass} />
          </Field>

          <p className="text-xs text-(--ink-soft)">{tx.raw("k801")}</p>

          <div>
            <Button type="submit" className="w-full sm:w-40">{tx.raw("k789")}</Button>
          </div>
        </form>
      </Card>
    </AppScaffold>
  );
}
