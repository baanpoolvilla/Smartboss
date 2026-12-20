import { AppScaffold } from "@/components/module/app-scaffold";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { listPeople, loadSettings } from "@/modules/requests/lib/data";
import { requestsPage } from "@/modules/requests/lib/page";
import { SettingsForm } from "@/modules/requests/components/settings-form";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

/** เรื่องที่ผู้ใช้ขอเก็บไว้ทำทีหลัง (21/10/2569) — แสดงไว้ให้รู้ว่ายังไม่มี */
const LATER_EN = [
  "Verify transfer slips with the bank (read the slip QR through a service such as SlipOK / EasySlip)",
  "Issue the withholding tax certificate (50 bis) as a PDF from contractor requests",
  "Connect to payroll automatically; for now use the “Send to payroll” page and tick items",
];
const LATER = [
  "ตรวจสลิปโอนกับธนาคารจริง (อ่าน QR ในสลิป ผ่านบริการตรวจสลิป เช่น SlipOK / EasySlip — มีค่าบริการต่อสลิป)",
  "ออกหนังสือรับรองการหักภาษี ณ ที่จ่าย (50 ทวิ) เป็น PDF จากใบช่างภายนอก",
  "เชื่อมกับระบบเงินเดือนอัตโนมัติ — ตอนนี้ใช้หน้า \"ส่งเข้าเงินเดือน\" ติ๊กทีละงวด",
];

export default async function RequestSettingsPage() {
  const tx = await getTx("req");
  const { session } = await requestsPage(REQ_PERMS.settings);
  const [settings, people] = await Promise.all([loadSettings(session.orgId), listPeople(session.orgId)]);
  return (
    <AppScaffold title={tx.raw("k1144")} backHref="/requests" width="max-w-none">
      <div className="flex flex-col gap-4">
        <SettingsForm initial={settings} people={people.map((p) => ({ userId: p.userId, name: p.name, isWorker: p.isWorker }))} />
        <section className="rounded-(--radius-lg) border border-dashed border-(--line) bg-(--bg) p-4">
          <h2 className="text-sm font-bold text-(--ink)">{tx.raw("k1145")}</h2>
          <ul className="mt-2 list-disc pl-5 text-sm text-(--ink-soft)">
            {(tx.raw("lang") === "en" ? LATER_EN : LATER).map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      </div>
    </AppScaffold>
  );
}
