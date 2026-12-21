import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import { APP_CLOCK_ENABLED } from "@/modules/hr/lib/app-clock";
import { Today } from "@/app/m/today";
import { WorkerLangProvider } from "@/app/m/worker-lang";
import { tr } from "@/modules/daily_worker/i18n";

/**
 * "ลงเวลา" ของคนงาน — หน้าเดียวกับ HR → ลงเวลา (/hr/clock) ทุกอย่าง แค่ย้ายที่ให้คนงาน
 * คนงานเห็นแค่ไอคอน "คนงานรายวัน" → ลงเวลา (ระบบบุคคลซ่อนจากคนงาน — hideForRoles ใน modules/hr/manifest.ts)
 */
export default async function DailyWorkerClockPage() {
  if (!APP_CLOCK_ENABLED) redirect("/");
  const session = await requireOrg();
  const _data = await readData("dw.clock", {  });
  const { lang, userName } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <HrPage
      title={tr(lang, "menuClock")}
      permission={HR_PERMS.access}
      width="max-w-none"
      load={async () => {
        return (
          <WorkerLangProvider lang={lang}>
            <Today userName={userName} showFriendHint={false} showMyMonth={false} />
          </WorkerLangProvider>
        );
      }}
    />
  );
}
