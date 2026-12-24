import { salaryAccess } from "@/lib/data-api/remote";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import { wfFetch, wfTry, type Company, type Employment, type Paged } from "@/modules/hr/lib/api";
import { employeeCodeAllocator } from "@/modules/hr/lib/employee-code";
import { Field, NotProvisioned, inputClass, selectClass } from "@/modules/hr/components/ui";
import { createEmployeeAction } from "../../actions";
import { requireOrg } from "@smartboss/auth";
import { getTx } from "@/lib/i18n-server";

export default async function NewEmployeePage() {
  const tx = await getTx("people.page");
  return (
    <HrPage
      title={tx.raw("k382")}
      permission={HR_PERMS.employeeManage}
      backHref="/hr/employees"
      width="max-w-none"
      load={async () => {
        const companies = await wfFetch<Paged<Company>>("/companies");
        const company = companies.items[0];

        if (!company) return <NotProvisioned what={tx.raw("k382")} />;
        // ฐานค่าจ้าง: ช่องนี้ขึ้นเฉพาะ CEO + คนที่ CEO เลือก (คนอื่นสร้างพนักงานได้ แต่ไม่เห็น/ไม่กรอกเงินเดือน)
        const canSetPay = (await salaryAccess(await requireOrg())).canEdit;

        const today = new Date().toISOString().slice(0, 10);
        // เว้นว่าง = ระบบตั้งให้ต่อจากเลขล่าสุด (บันทึกจริงคิดใหม่อีกรอบตอนกดบันทึก)
        const employments = await wfTry<Paged<Employment>>("/employments?limit=200");
        const nextCode = employeeCodeAllocator((employments?.items ?? []).map((row) => row.employee_code)).peek();

        return (
          <form action={createEmployeeAction} className="flex flex-col gap-4">
            <input type="hidden" name="company_id" value={company.id} />

            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold text-(--ink)">{tx.raw("k386")}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={tx.raw("k387")}>
                  <input name="first_name" required maxLength={100} className={inputClass} />
                </Field>
                <Field label={tx.raw("k388")}>
                  <input name="last_name" required maxLength={100} className={inputClass} />
                </Field>
                <Field label={tx.raw("k389")}>
                  <input name="preferred_name" maxLength={100} className={inputClass} />
                </Field>
                <Field label={tx.raw("k390")}>
                  <input type="date" name="date_of_birth" className={inputClass} />
                </Field>
                <Field label={tx.raw("k391")}>
                  <input type="email" name="email" maxLength={200} className={inputClass} />
                </Field>
                <Field label={tx.raw("k392")}>
                  <input name="phone" maxLength={32} className={inputClass} />
                </Field>
                <Field
                  label={tx.raw("k393")}
                  hint={tx.raw("k394")}
                >
                  <input name="national_id" maxLength={32} className={inputClass} />
                </Field>
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold text-(--ink)">{tx.raw("k395")}</h2>
              <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("k396")}<span className="font-medium">{company.display_name}</span>
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={tx.raw("k397")} hint={tx("k398", { p0: String(nextCode) })}>
                  <input
                    name="employee_code"
                    maxLength={32}
                    placeholder={tx.raw("k399")}
                    className={`${inputClass} font-mono`}
                  />
                </Field>
                <Field label={tx.raw("k400")}>
                  <select name="employment_type" defaultValue="MONTHLY" className={selectClass}>
                    <option value="MONTHLY">{tx.raw("k307")}</option>
                    <option value="DAILY">{tx.raw("k401")}</option>
                    <option value="HOURLY">{tx.raw("k402")}</option>
                  </select>
                </Field>
                <Field label={tx.raw("k403")}>
                  <input
                    type="date"
                    name="hired_on"
                    required
                    defaultValue={today}
                    className={inputClass}
                  />
                </Field>
                {canSetPay && (
                  <Field
                    label={tx.raw("k404")}
                    hint={tx.raw("k405")}
                  >
                    <input
                      name="amount"
                      inputMode="decimal"
                      placeholder="0.00"
                      className={inputClass}
                    />
                  </Field>
                )}
              </div>
            </Card>

            <div>
              <Button type="submit" className="w-full sm:w-48">{tx.raw("k382")}</Button>
            </div>
          </form>
        );
      }}
    />
  );
}
