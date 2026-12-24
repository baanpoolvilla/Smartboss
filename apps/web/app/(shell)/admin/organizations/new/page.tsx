import { redirect } from "next/navigation";
import { requireOrg, isSuperAdmin } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { Field, SectionCard, inputClass, selectClass } from "@/modules/admin/components/ui";
import { ENABLED_MODULES, ORG_ROLES } from "@smartboss/database/defaults";
import { createOrganizationAction } from "../../actions";
import { getAreaTx } from "@/lib/area-tx/server";

/**
 * เปิดบริษัทใหม่ — หน้าจอรับลูกค้ารายใหม่เข้าแพลตฟอร์ม
 *
 * ฟอร์มเดียวจบ เพราะบริษัทที่ไม่มีผู้ดูแลคือบริษัทที่ไม่มีใครเข้าไปตั้งค่าได้
 * จึงบังคับให้สร้างผู้ดูแลคนแรกไปพร้อมกัน
 */
export const dynamic = "force-dynamic";

const MODULE_LABELS: Record<string, string> = {
  report_task: "งาน / Task",
  hr: "ระบบบุคคล",
  maintenance: "แจ้งซ่อมบำรุง",
};

export default async function NewOrganizationPage() {
  const tx = await getAreaTx("office-page");
  const session = await requireOrg();
  if (!isSuperAdmin(session)) redirect("/admin");

  return (
    <AppScaffold
      title={tx.raw("k36")}
      width="max-w-none"
      backHref="/admin/organizations"
    >
      <form action={createOrganizationAction} className="flex flex-col gap-4">
        <SectionCard
          title={tx.raw("k37")}
          description={tx.raw("k38")}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tx.raw("k39")}>
              <input
                type="text"
                name="name"
                required
                maxLength={120}
                placeholder={tx.raw("k40")}
                className={inputClass}
              />
            </Field>
            <Field label={tx.raw("k41")} hint={tx.raw("k42")}>
              <input
                type="text"
                name="slug"
                required
                pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]"
                maxLength={40}
                placeholder="tuayang"
                className={inputClass}
              />
            </Field>
            <Field label={tx.raw("k43")}>
              <select name="planCode" defaultValue="PRO" className={selectClass}>
                <option value="FREE">FREE</option>
                <option value="PRO">PRO</option>
                <option value="ENTERPRISE">ENTERPRISE</option>
              </select>
            </Field>
          </div>
        </SectionCard>

        <SectionCard
          title={tx.raw("k44")}
          description={tx.raw("k45")}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tx.raw("k46")}>
              <input
                type="text"
                name="adminName"
                required
                maxLength={120}
                className={inputClass}
              />
            </Field>
            <Field label={tx.raw("k47")} hint={tx.raw("k48")}>
              <input type="email" name="adminEmail" required className={inputClass} />
            </Field>
            <Field label={tx.raw("k49")} hint={tx.raw("k50")}>
              <input
                type="text"
                name="adminPassword"
                required
                minLength={12}
                className={inputClass}
              />
            </Field>
          </div>
          <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k51")}</p>
        </SectionCard>

        <Card className="p-4">
          <p className="mb-2 text-sm font-semibold text-(--ink)">{tx.raw("k52")}</p>
          <ul className="flex list-inside list-disc flex-col gap-1 text-xs text-(--ink-soft)">
            <li>{tx.raw("k53")}{ORG_ROLES.length}{tx.raw("k54")}</li>
            <li>{tx.raw("k55")}{" "}
              {ENABLED_MODULES.map((c) => tx.label(MODULE_LABELS[c] ?? c)).join(" · ")}
            </li>
            <li>{tx.raw("k56")}</li>
            <li>{tx.raw("k57")}</li>
          </ul>
          <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k58")}</p>

          <Button type="submit" className="mt-4 w-full sm:w-40">{tx.raw("k59")}</Button>
        </Card>
      </form>
    </AppScaffold>
  );
}
