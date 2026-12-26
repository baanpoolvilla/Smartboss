import { ceoTitle } from "@/lib/data-api/remote";
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";

import { AppScaffold } from "@/components/module/app-scaffold";
import { canManageVendors } from "@/modules/requests/lib/page";
import { typedNames } from "@/modules/requests/lib/people-summary";
import { RequestForm, type EditInitial } from "@/modules/requests/components/request-form";
import { KINDS, bangkokToday, type RequestKind } from "@/modules/requests/lib/types";
import { periodLabel, thaiDate } from "@/modules/salary/lib/types";
import { ceoText } from "@/lib/ceo-title-shared";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

const ROLE_TH: Record<string, string> = {
  ADMIN: "แอดมิน", MANAGER: "ผู้จัดการ", HR_OFFICER: "HR", ACCOUNTANT: "บัญชี", SALE_ADMIN: "แอดมินฝ่ายขาย",
  MARKETING: "การตลาด", CEO: "CEO", TECHNICIAN: "ช่าง", CARETAKER: "ผู้ดูแลบ้าน", STAFF: "พนักงาน",
};
/** บทบาทหลักของคนนั้นเป็นภาษาไทย — ใช้แยกคนชื่อซ้ำในช่องค้นหา */
const ROLE_EN: Record<string, string> = {
  ADMIN: "Admin", MANAGER: "Manager", HR_OFFICER: "HR", ACCOUNTANT: "Accounting", SALE_ADMIN: "Sales admin",
  MARKETING: "Marketing", CEO: "CEO", TECHNICIAN: "Technician", CARETAKER: "House caretaker", STAFF: "Staff",
};
const roleLabel = (roles: string[], en = false) => roles.map((r) => (en ? ROLE_EN : ROLE_TH)[r]).find(Boolean) ?? null;

/** ยื่นคำขอ — ประเภทที่เห็นขึ้นกับสิทธิ์: ทุกคนเบิกค่าใช้จ่าย/เบิกไปก่อนของตัวเองได้ · OT เบิกล่วงหน้า ช่างภายนอก = คนที่ลงให้คนอื่นได้ */
export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ kind?: string; from?: string; who?: string }> }) {
  const tx = await getTx("req");
  const en = tx.raw("lang") === "en";
  const session = await requireOrg();
  const sp = await searchParams;
  const [ceo, data] = await Promise.all([ceoTitle(), readData("requests.new", { from: sp.from, who: sp.who })]);
  if ("redirect" in data) redirect(data.redirect);
  const { viewer, source, kinds, people, properties, workOrders, vendors, settings, me, advance, workerOnly, today } = data;
  const repeat: EditInitial | undefined = source
    ? {
        beneficiaryUserId: source.beneficiaryUserId ?? "",
        onBehalf: source.beneficiaryUserId !== session.userId,
        workDate: bangkokToday(),
        otStart: "",
        otEnd: "",
        rateId: "",
        amount: source.kind === "expense" ? "" : String(source.amount),
        title: source.title,
        detail: source.detail,
        lines: source.kind === "expense" ? (source.lines.length ? source.lines.map((l) => ({ item: l.item, amount: String(l.amount), ...(l.propertyId ? { propertyId: l.propertyId } : {}) })) : [{ item: source.title, amount: String(source.amount) }]) : [],
        propertyId: source.propertyId ?? "",
        workOrderId: "",
        vendorId: "",
        vendorName: "",
        vatOn: false,
        whtPercent: 0,
        files: [],
        category: source.category ?? "",
        noReceipt: null,
      }
    : undefined;
  const advanceRound = advance
    ? tx("k704", { p0: en ? periodLabel(advance.endsOn.slice(0, 7), false, true) : advance.label, p1: String(thaiDate(advance.startsOn, false, en)), p2: String(thaiDate(advance.endsOn, false, en)), p3: String(thaiDate(advance.payDate, false, en)) })
    : null;
  const initialKind = workerOnly ? "ot" : source ? source.kind : KINDS.includes(sp.kind as RequestKind) ? (sp.kind as RequestKind) : null;

  return (
    <AppScaffold title={source ? tx("k705", { p0: String(source.title) }) : workerOnly ? tx.raw("k706") : tx.raw("k707")} backHref={workerOnly ? "/daily-workers/pay/ot" : "/requests"} width="max-w-none">
      <RequestForm
        initial={repeat}
        kinds={workerOnly ? ["ot"] : kinds}
        workerOnly={workerOnly}
        initialKind={initialKind}
        me={{ userId: session.userId, name: me?.name ?? "" }}
        canFileOthers={viewer.canFileOthers}
        canSetWorkerRate={viewer.canApprove || viewer.canApproveCeo}
        canManageVendors={data.canManageVendors}
        people={people.filter((p) => !workerOnly || p.isWorker).map((p) => ({ userId: p.userId, name: p.name, email: p.email, roleLabel: ceoText(roleLabel(p.roles, en) ?? "", ceo) || null, isWorker: p.isWorker, departmentName: p.departmentName }))}
        properties={properties}
        workOrders={workOrders}
        vendors={vendors.map((v) => ({ id: v.id, name: v.name, whtPercent: v.whtPercent, vatRegistered: v.vatRegistered }))}
        settings={settings}
        today={today}
        advanceRound={advanceRound}
        workerOtPercent={data.workerOtPercent}
        typedNames={data.typedNames.filter((t) => !workerOnly || t.kind === "worker")}
      />
    </AppScaffold>
  );
}
