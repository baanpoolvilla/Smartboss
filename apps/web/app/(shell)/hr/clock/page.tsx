import { callData } from "@/lib/data-api/call";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { WorkerLangProvider } from "@/app/m/worker-lang";
import { requireOrg } from "@smartboss/auth";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import { APP_CLOCK_ENABLED } from "@/modules/hr/lib/app-clock";
import { Today } from "@/app/m/today";
import { getTx } from "@/lib/i18n-server";

/**
 * "ลงเวลา" — เมนูแรกของระบบบุคคล (หน้าที่เปิดมาเจอเมื่อกดเข้า HR) · หน้าจอ "วันนี้" ตัวเดียวกับ LINE Mini App
 * (app/m/today.tsx): มือถือ = แผนที่ + ปุ่มใหญ่ปุ่มเดียว เข้า/ออกสลับเอง · คอม = QR ไปลงเวลาบนมือถือ (คอมไม่มี GPS)
 *
 * เดิมอยู่นอกระบบบุคคล (/clock + ปุ่มกลางแถบล่างของหน้าแรก) — ย้ายมาไว้ใน HR ที่เดียว
 * ("เอาออกจากหน้าหลัก ให้ไปอยู่ใน HR เป็นหัวข้อนึง ... เมนูลงเวลาแยกมาเป็นอีกเมนู")
 */
export default async function HrClockPage() {
  const tx = await getTx("hr");
  if (!APP_CLOCK_ENABLED) redirect("/hr");
  const session = await requireOrg();
  const _data = await readData("hr.clock", {  });
  const { en } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <HrPage
      title={tx.raw("k103")}
      permission={HR_PERMS.access}
      width="max-w-none"
      load={async () => {
        const userName = await callData("userName");
        const today = <Today userName={userName} showFriendHint={false} buttonFirst />;
        // โหมดอังกฤษใช้คำแปลชุดเดียวกับหน้าจอคนงาน · ไทยเหมือนเดิม
        return en ? <WorkerLangProvider lang="en">{today}</WorkerLangProvider> : today;
      }}
    />
  );
}
