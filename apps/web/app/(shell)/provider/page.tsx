import { redirect } from "next/navigation";
import { Bot, Building2, Bug, CreditCard, HardDrive, Moon, ReceiptText, Settings2, TimerReset, TriangleAlert, Users } from "lucide-react";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { CLOSED_STATUSES, type IssueStatus } from "@/modules/report_task/types/issue";
import { Attention, HubCard, SectionTitle } from "@/modules/provider/ui";

export const dynamic = "force-dynamic";

/** หน้ารวมของผู้ให้บริการ — เรื่องของลูกค้าทุกบริษัทอยู่ที่เดียว (28/12/2569) */
export default async function ProviderPage() {
  const tx = await getAreaTx("office-page");
  const L = (th: string, en: string) => (tx.en ? en : th);
  const [data, store] = await Promise.all([readData("provider.overview"), readData("provider.storage")]);
  if ("redirect" in data) redirect(data.redirect as string);
  if ("redirect" in store) redirect(store.redirect as string);
  const { rows, tickets } = data as Exclude<typeof data, { redirect: unknown }>;
  const { totalBytes } = store as Exclude<typeof store, { redirect: unknown }>;
  const ai = await readData("provider.ai");
  if ("redirect" in ai) redirect(ai.redirect as string);
  const aiThb = (ai as Exclude<typeof ai, { redirect: unknown }>).rows.reduce((sum, r) => sum + r.thb, 0);

  const customers = rows.filter((r) => !r.ours && r.isActive);
  const newIssues = tickets.filter((t) => t.status === "new").length;
  const openIssues = tickets.filter((t) => !CLOSED_STATUSES.includes(t.status as IssueStatus)).length;
  const expiring = customers.filter((c) => c.billing && (c.billing.state === "expired" || (c.billing.daysLeft !== null && c.billing.daysLeft <= 7))).length;
  const slips = customers.reduce((sum, c) => sum + (c.billing?.pending ?? 0), 0);
  const quiet = customers.filter((c) => c.idleDays === null || c.idleDays > 7).length;
  const activeWeek = customers.length - quiet;
  const gb = totalBytes / 1024 ** 3;

  return (
    <AppScaffold title={L("ผู้ให้บริการ", "Provider")} width="max-w-5xl">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-7">
        <section>
          <SectionTitle>{L("ต้องดูตอนนี้", "Needs attention")}</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Attention href="/admin/issue-reports" count={newIssues} label={L("ปัญหาใหม่รอรับ", "New issues")} tone="danger" icon={Bug} />
            <Attention href="/billing/review" count={slips} label={L("สลิปรอตรวจ", "Slips to review")} tone="warn" icon={ReceiptText} />
            <Attention href="/provider/usage" count={expiring} label={L("หมดอายุ / ใกล้หมด", "Expired or ending")} tone="warn" icon={TimerReset} />
            <Attention href="/provider/usage" count={quiet} label={L("เงียบเกิน 7 วัน", "Quiet 7+ days")} tone="info" icon={Moon} />
          </div>
        </section>

        <section>
          <SectionTitle>{L("ดูแลลูกค้า", "Customers")}</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <HubCard href="/admin/organizations" icon={Building2} tone="info" title={L("บริษัทลูกค้า", "Companies")} value={L(`${customers.length} บริษัท`, `${customers.length}`)} hint={L("รายชื่อ และเปิดบริษัทใหม่", "List and create companies")} />
            <HubCard href="/admin/issue-reports" icon={Bug} tone="danger" title={L("ปัญหาจากลูกค้า", "Issue reports")} value={L(`${openIssues} เรื่อง`, `${openIssues}`)} hint={L("ยังไม่ปิด ทุกบริษัท", "Open, all companies")} />
            <HubCard href="/provider/errors" icon={TriangleAlert} tone="warn" title={L("บันทึกข้อผิดพลาด", "Error log")} value={L("ทุกบริษัท", "All")} hint={L("ดูว่าลูกค้าเจออะไร ที่หน้าไหน", "What customers hit, and where")} />
            <HubCard href="/provider/usage" icon={Users} tone="info" title={L("การใช้งานรายบริษัท", "Usage by company")} value={`${activeWeek}/${customers.length}`} hint={L("บริษัทที่เข้าใช้ใน 7 วันนี้", "Active in the last 7 days")} />
          </div>
        </section>

        <section>
          <SectionTitle>{L("ค่าใช้จ่ายและรายได้", "Costs and billing")}</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <HubCard href="/provider/ai" icon={Bot} tone="info" title={L("ค่า AI รายบริษัท", "AI cost")} value={`฿${aiThb.toLocaleString("th-TH", { maximumFractionDigits: 2 })}`} hint={L("รวมเดือนนี้", "This month, total")} />
            <HubCard href="/admin/storage" icon={HardDrive} tone="info" title={L("พื้นที่เก็บไฟล์", "File storage")} value={`${gb.toLocaleString("th-TH", { maximumFractionDigits: 2 })} GB`} hint={L("ใช้รวมทุกบริษัท", "Used by all companies")} />
            <HubCard href="/billing/customers" icon={CreditCard} tone="info" title={L("ค่าบริการ", "Billing")} value={L(`${customers.filter((c) => c.billing).length} ราย`, `${customers.filter((c) => c.billing).length}`)} hint={L("บริษัทที่สมัครเอง", "Self-signup companies")} />
          </div>
        </section>

        <section>
          <SectionTitle>{L("ระบบ", "System")}</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <HubCard href="/platform-settings" icon={Settings2} tone="muted" title={L("ตั้งค่าระบบกลาง", "Platform settings")} value={L("ทุกบริษัท", "Global")} hint={L("ราคา ข้อมูลผู้ขาย และค่ากลาง", "Price, seller and shared values")} />
          </div>
        </section>

        <section className="rounded-(--radius-lg) border border-dashed border-(--line) p-4">
          <SectionTitle>{L("กำลังจะมา", "Coming next")}</SectionTitle>
          <p className="text-sm text-(--ink-soft)">
            {L("เข้าไปจัดการบริษัทลูกค้า (เจ้าของอนุญาต) · ประวัติการแก้ไขโดยทีมเรา · สถานะระบบ · ประกาศถึงลูกค้า · ข้อความจาก LINE",
              "Manage a customer company (with approval) · Change history · System status · Announcements · LINE messages")}
          </p>
        </section>
      </div>
    </AppScaffold>
  );
}
