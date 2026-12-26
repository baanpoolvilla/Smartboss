import { Button } from "@smartboss/ui/components/button";
import {
  composeDisplayName,
  DEFAULT_DISPLAY_NAME_FORMAT,
  DISPLAY_NAME_FORMAT_LABELS,
  DISPLAY_NAME_FORMATS,
  isDisplayNameFormat,
  type DisplayNameFormat,
} from "@workforce/domain";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import { wfFetch, wfTry, type Company, type Paged, type Person } from "@/modules/hr/lib/api";
import { NotProvisioned, SectionCard } from "@/modules/hr/components/ui";
import { setDisplayNameFormatAction } from "../../actions";
import { getTx } from "@/lib/i18n-server";
import { getAreaTx } from "@/lib/area-tx/server";

/**
 * ตัวอย่างที่ใช้ตอนไม่มีพนักงานสักคนให้ยกมาโชว์ — ชื่อสมมติ ไม่ใช่ค่าตั้งต้นของระบบ
 */
const SAMPLE = {
  firstName: "สมชาย",
  lastName: "ใจดี",
  preferredName: "ชาย",
};
const SAMPLE_EN = { firstName: "Somchai", lastName: "Jaidee", preferredName: "Chai" };

/**
 * รูปแบบชื่อที่แสดงทั้งระบบ — ตั้งครั้งเดียว มีผลกับทุกคนทุกหน้า
 *
 * ตัวอย่างในหน้านี้คำนวณด้วย composeDisplayName ตัวเดียวกับที่ workforce ใช้จริง
 * (ไม่เขียนสูตรซ้ำ) — ที่เห็นในตัวอย่างคือสิ่งที่จะได้จริงหลังกดบันทึก
 */
export default async function DisplayNameSettingsPage() {
  const txa = await getAreaTx("hr-page");
  const tx = await getTx("people.page");
  return (
    <HrPage
      title={tx.raw("k744")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      load={async () => {
        const companies = await wfFetch<Paged<Company>>("/companies");
        const company = companies.items[0];
        if (company === undefined) {
          return <NotProvisioned what={tx.raw("k745")} />;
        }

        const current: DisplayNameFormat = isDisplayNameFormat(company.display_name_format)
          ? company.display_name_format
          : DEFAULT_DISPLAY_NAME_FORMAT;

        /*
         * ยกพนักงานจริงคนแรกที่ "มีชื่อเล่น" มาเป็นตัวอย่าง — ตัวอย่างที่ใช้คนไม่มี
         * ชื่อเล่นจะได้ผลเหมือนกันทั้งสามแบบ แล้วคนเลือกจะมองไม่ออกว่าต่างกันยังไง
         */
        const people = await wfTry<Paged<Person>>("/people?limit=50");
        const sample =
          people?.items.find((p) => p.preferred_name.trim() !== "" && p.first_name.trim() !== "") ??
          null;
        const parts =
          sample === null
            ? (tx.en ? SAMPLE_EN : SAMPLE)
            : {
                firstName: sample.first_name,
                lastName: sample.last_name,
                preferredName: sample.preferred_name,
              };

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <SettingsSubnav active="/hr/settings/names" />
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <SectionCard
                title={tx.raw("k746")}
                description={tx.raw("k747")}
              >
                <form action={setDisplayNameFormatAction} className="flex flex-col gap-3">
                  <input type="hidden" name="company_id" value={company.id} />

                  <div className="flex flex-col gap-2">
                    {DISPLAY_NAME_FORMATS.map((format) => (
                      <label
                        key={format}
                        className="flex cursor-pointer items-center gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 hover:bg-(--bg-soft)"
                      >
                        <input
                          type="radio"
                          name="display_name_format"
                          value={format}
                          defaultChecked={format === current}
                          className="h-4 w-4 shrink-0 accent-(--app,var(--brand-green))"
                        />
                        <span className="min-w-0 flex-1 text-sm text-(--ink-soft)">
                          {txa.label(DISPLAY_NAME_FORMAT_LABELS[format])}
                        </span>
                        <span className="shrink-0 text-sm font-medium text-(--ink)">
                          {composeDisplayName(parts, format)}
                        </span>
                      </label>
                    ))}
                  </div>

                  <div>
                    <Button type="submit">{tx.raw("k748")}</Button>
                  </div>
                </form>

                <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k749")}{sample === null
                    ? tx.raw("k750")
                    : tx("k751", { p0: String(parts.firstName), p1: String(parts.lastName), p2: String(parts.preferredName) })}
                </p>
              </SectionCard>

              <SectionCard title={tx.raw("k752")}>
                <ul className="ml-4 list-disc space-y-1 text-sm text-(--ink-soft)">
                  <li>{tx.raw("k753")}</li>
                  <li>{tx.raw("k754")}<strong className="text-(--ink)">{tx.raw("k391")}</strong>
                  </li>
                  <li>{tx.raw("k755")}</li>
                  <li>{tx.raw("k756")}</li>
                </ul>
              </SectionCard>
            </div>
          </div>
        );
      }}
    />
  );
}
