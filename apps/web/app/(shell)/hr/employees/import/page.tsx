import { callData } from "@/lib/data-api/call";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { requireOrg } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  type Company,
  type Employment,
  type Paged,
  type Person,
} from "@/modules/hr/lib/api";
import {
  ApiProblem,
  EmptyState,
  Field,
  NotProvisioned,
  Pill,
  inputClass,
  selectClass,
} from "@/modules/hr/components/ui";
import { importEmployeesAction } from "../../actions";
import { employeeCodeAllocator } from "@/modules/hr/lib/employee-code";
import { getTx } from "@/lib/i18n-server";
import { loadErrorText, toEnglish } from "@/lib/error-text";

/**
 * นำเข้าพนักงานจากบัญชีผู้ใช้ที่มีอยู่แล้วใน Smartboss
 *
 * บริษัทที่เพิ่งเปิดใช้โมดูลบุคคลมีผู้ใช้อยู่แล้วสิบกว่าคน การให้ไปพิมพ์ชื่อกับอีเมล
 * ซ้ำทีละคนที่ /hr/employees/new เป็นงานที่ระบบทำแทนได้เกือบหมด — เหลือแค่สามช่อง
 * ที่ `core.users` ไม่มีทางรู้ (รหัสพนักงาน วันเริ่มงาน ประเภทการจ้าง)
 *
 * คนที่ถูกนำเข้าไปแล้วยังแสดงอยู่แต่ติ๊กไม่ได้ เพื่อให้เห็นว่า "ครบหรือยัง"
 * ไม่ใช่หายไปเฉย ๆ แล้วต้องไปไล่เทียบกับหน้าผู้ใช้เอง
 */
export default async function ImportEmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; fail?: string; msg?: string }>;
}) {
  const tx = await getTx("people.page");
  const { ok, fail, msg: rawMsg } = await searchParams;
  if (tx.en) await loadErrorText();
  // แต่ละบรรทัดต่อกันด้วย " · " (ดู importEmployeesAction) — แปลทีละรายการตอนแสดง
  const msg = tx.en
    ? rawMsg
        ?.split(" · ")
        .map((row) => {
          const whole = toEnglish(row);
          const at = row.indexOf(": ");
          return whole !== row || at < 0 ? whole : `${row.slice(0, at)}: ${toEnglish(row.slice(at + 2))}`;
        })
        .join(" · ")
    : rawMsg;
  const session = await requireOrg();

  const today = new Date().toISOString().slice(0, 10);  const _data = await readData("hr.employeesImport", {  });
  const {  } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <HrPage
      title={tx.raw("k406")}
      permission={HR_PERMS.employeeManage}
      backHref="/hr/employees"
      load={async () => {
        const [companies, users, employments, people] = await Promise.all([
          wfFetch<Paged<Company>>("/companies"),
          callData("orgUsers"),
          wfTry<Paged<Employment>>("/employments"),
          wfTry<Paged<Person>>("/people"),
        ]);

        const company = companies.items[0];
        if (company === undefined) return <NotProvisioned what={tx.raw("k407")} />;
        // ฐานค่าจ้าง: ช่องขึ้นเฉพาะ CEO + คนที่ CEO เลือก (เซิร์ฟเวอร์ก็ข้ามช่องนี้ให้คนอื่นอยู่แล้ว)
        const canSetPay = await callData("salaryCanEdit");

        /*
         * "นำเข้าไปแล้ว" = มีทะเบียนจ้างงานอยู่จริง ไม่ใช่แค่มี person
         *
         * person ที่ไม่มี employment เกิดได้เมื่อการนำเข้ารอบก่อนล้มกลางทาง —
         * คนกลุ่มนั้นต้องยังติ๊กนำเข้าได้ ไม่งั้นจะค้างอยู่แบบนำเข้าซ้ำก็ไม่ได้
         * แก้เองก็ไม่ได้ (ตัว action ใช้ person เดิมซ้ำอยู่แล้ว ไม่สร้างใบใหม่)
         */
        const employedPersonIds = new Set(
          (employments?.items ?? []).map((row) => row.person_id)
        );
        const importedEmails = new Set(
          (people?.items ?? [])
            .filter((row) => row.email !== null && employedPersonIds.has(row.id))
            .map((row) => row.email!.toLowerCase())
        );

        const rows = users
          .filter((user) => user.isActive)
          .map((user) => ({
            ...user,
            imported: importedEmails.has(user.email.toLowerCase()),
          }));
        const pending = rows.filter((user) => !user.imported);
        // รหัสพนักงาน: เว้นว่าง = ระบบตั้งให้ต่อจากเลขล่าสุด เรียงตามคนที่ติ๊ก
        const nextCode = employeeCodeAllocator((employments?.items ?? []).map((row) => row.employee_code)).peek();

        return (
          <>
            {ok !== undefined && (
              <div className="mb-4">
                <ApiProblem
                  heading={tx("k408", { p0: String(ok), p1: String(fail ?? 0) })}
                  detail={msg ?? undefined}
                />
              </div>
            )}

            <Card className="mb-4 p-4">
              <p className="text-sm text-(--ink)">{tx.raw("k409")}</p>
              <p className="mt-1 text-sm text-(--ink-soft)">
                <b>{tx.raw("k378")}</b>{tx.raw("k410")}</p>
            </Card>

            {pending.length === 0 ? (
              <EmptyState>{tx.raw("k411")}</EmptyState>
            ) : (
              <form action={importEmployeesAction} className="flex flex-col gap-3">
                <input type="hidden" name="company_id" value={company.id} />

                {pending.map((user) => (
                  <Card key={user.id} className="p-4">
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        name="pick"
                        value={user.id}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-(--ink)">
                          {user.name}
                        </span>
                        <span className="block truncate text-xs text-(--ink-soft)">
                          {user.email}
                        </span>
                      </span>
                      {user.roleNames.length > 0 && (
                        <Pill>{user.roleNames.join(", ")}</Pill>
                      )}
                    </label>

                    {/* ค่าที่ระบบเติมให้ ส่งไปกับฟอร์มโดยไม่ต้องให้พิมพ์ซ้ำ */}
                    <input type="hidden" name={`label.${user.id}`} value={user.name} />
                    <input type="hidden" name={`email.${user.id}`} value={user.email} />
                    <input
                      type="hidden"
                      name={`preferred_name.${user.id}`}
                      value={user.name}
                    />

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label={tx.raw("k412")}>
                        <input
                          name={`first_name.${user.id}`}
                          defaultValue={firstNameOf(user.name)}
                          maxLength={100}
                          className={inputClass}
                        />
                      </Field>
                      <Field label={tx.raw("k388")} hint={tx.raw("k413")}>
                        <input
                          name={`last_name.${user.id}`}
                          maxLength={100}
                          className={inputClass}
                        />
                      </Field>
                      <Field label={tx.raw("k397")} hint={tx("k398", { p0: String(nextCode) })}>
                        <input
                          name={`employee_code.${user.id}`}
                          maxLength={32}
                          placeholder={tx.raw("k399")}
                          className={`${inputClass} font-mono`}
                        />
                      </Field>
                      <Field label={tx.raw("k403")} hint={tx.raw("k414")}>
                        <input
                          type="date"
                          name={`hired_on.${user.id}`}
                          max={today}
                          className={inputClass}
                        />
                      </Field>
                      <Field label={tx.raw("k400")}>
                        <select
                          name={`employment_type.${user.id}`}
                          defaultValue="MONTHLY"
                          className={selectClass}
                        >
                          <option value="MONTHLY">{tx.raw("k307")}</option>
                          <option value="DAILY">{tx.raw("k401")}</option>
                          <option value="HOURLY">{tx.raw("k402")}</option>
                        </select>
                      </Field>
                      {canSetPay && (
                        <Field label={tx.raw("k404")} hint={tx.raw("k415")}>
                          <input
                            name={`amount.${user.id}`}
                            inputMode="decimal"
                            placeholder="0.00"
                            className={inputClass}
                          />
                        </Field>
                      )}
                    </div>
                  </Card>
                ))}

                <div className="sticky bottom-3 flex justify-end">
                  <Button type="submit" className="w-full sm:w-auto">{tx.raw("k416")}</Button>
                </div>
              </form>
            )}

            {rows.some((user) => user.imported) && (
              <>
                <h2 className="mb-2 mt-6 text-base font-bold text-(--ink)">{tx.raw("k417")}</h2>
                <div className="flex flex-col gap-2">
                  {rows
                    .filter((user) => user.imported)
                    .map((user) => (
                      <Card key={user.id} className="flex items-center gap-3 p-3">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-(--ink)">
                            {user.name}
                          </span>
                          <span className="block truncate text-xs text-(--ink-soft)">
                            {user.email}
                          </span>
                        </span>
                        <Link
                          href="/hr/employees"
                          className="shrink-0 text-sm text-(--app-strong) hover:underline"
                        >{tx.raw("k418")}</Link>
                      </Card>
                    ))}
                </div>
              </>
            )}
          </>
        );
      }}
    />
  );
}

/**
 * เดาชื่อจริงจากชื่อบัญชี — เอาแค่คำแรกก่อนช่องว่างหรือขีด
 *
 * ชื่อบัญชีในระบบมักเป็น "ชื่อ-ชื่อเล่น-แผนก" (เช่น `Chayanun-กาย-MC`) ซึ่งไม่ใช่
 * ชื่อจริงตามบัตร — เติมให้เป็นจุดตั้งต้นเท่านั้น ผู้กรอกแก้ทับได้ทุกช่อง
 * และ **ไม่เดานามสกุลให้เลย** เพราะเดาผิดแล้วจะติดไปถึงสลิปกับแบบยื่นราชการ
 */
function firstNameOf(name: string): string {
  const first = name.trim().split(/[\s-]+/)[0] ?? "";
  return first.slice(0, 100);
}
