import { readData } from "@/lib/data-api/read";
import { notFound } from "next/navigation";
import { AppScaffold } from "@/components/module/app-scaffold";
import { FormLab } from "./form-lab";

/**
 * ⚠ ตัวอย่างทดลอง (prototype) — "ฟอร์มรายงานแบบบังคับ + AI ช่วยวิเคราะห์"
 * เปิดได้เฉพาะ localhost (production = 404) · ข้อมูลอยู่ในเบราว์เซอร์ของคนที่ลองเท่านั้น ไม่เขียนฐานข้อมูล
 * ไฟล์ชุดนี้อยู่ใน .git/info/exclude — ไม่ถูก commit จนกว่าจะตัดสินใจสร้างของจริง
 */
export const dynamic = "force-dynamic";

export default async function ReportFormLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const _data = await readData("account.formLab", {  });
  const { me, boss } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  return (
    <AppScaffold title="ฟอร์มรายงาน (ตัวอย่างทดลอง)" width="max-w-none" backHref="/">
      <FormLab userName={me?.name ?? "คุณ"} boss={boss} />
    </AppScaffold>
  );
}
