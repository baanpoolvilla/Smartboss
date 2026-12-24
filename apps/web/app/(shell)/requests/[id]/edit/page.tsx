import { ceoTitle } from "@/lib/data-api/remote";
import { notFound, redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";
import { readData } from "@/lib/data-api/read";

import { AppScaffold } from "@/components/module/app-scaffold";
import { canManageVendors } from "@/modules/requests/lib/page";
import { RequestForm, type EditInitial } from "@/modules/requests/components/request-form";
import { activeOtRates, bangkokToday, round2 } from "@/modules/requests/lib/types";
import { ceoText } from "@/lib/ceo-title-shared";
import { getTx } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

const ROLE_TH: Record<string, string> = {
  ADMIN: "แอดมิน", MANAGER: "ผู้จัดการ", HR_OFFICER: "HR", ACCOUNTANT: "บัญชี", SALE_ADMIN: "แอดมินฝ่ายขาย",
  MARKETING: "การตลาด", CEO: "CEO", TECHNICIAN: "ช่าง", CARETAKER: "ผู้ดูแลบ้าน", STAFF: "พนักงาน",
};
const ROLE_EN: Record<string, string> = {
  ADMIN: "Admin", MANAGER: "Manager", HR_OFFICER: "HR", ACCOUNTANT: "Accounting", SALE_ADMIN: "Sales admin",
  MARKETING: "Marketing", CEO: "CEO", TECHNICIAN: "Technician", CARETAKER: "House caretaker", STAFF: "Staff",
};
const roleLabel = (roles: string[], en = false) => roles.map((r) => (en ? ROLE_EN : ROLE_TH)[r]).find(Boolean) ?? null;

/** แก้ไขใบที่ยังรออนุมัติ — เฉพาะคนยื่น · ใบที่มีคนตัดสินแล้ว (รวมขั้นแรกของ HR) กลับไปหน้าใบ */
export default async function EditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const tx = await getTx("req");
  const session = await requireOrg();
  const { id } = await params;
  const [ceo, data] = await Promise.all([ceoTitle(), readData("requests.edit", { id })]);
  if ("redirect" in data) redirect(data.redirect);
  if ("notFound" in data) notFound();
  const { viewer, r, people, properties, workOrders, vendors, settings, me } = data;

  const selfKind = r.kind === "expense" || r.kind === "cash_advance";
  const initial: EditInitial = {
    beneficiaryUserId: r.beneficiaryUserId ?? "",
    onBehalf: selfKind && r.beneficiaryUserId !== session.userId,
    pendingName: !r.beneficiaryUserId && r.kind !== "contractor" && r.kind !== "ot" ? r.beneficiaryName : undefined,
    pendingKind: r.beneficiaryKind === "worker" ? "worker" : "staff",
    workDate: r.workDate,
    otStart: r.otStart ?? "",
    otEnd: r.otEnd ?? "",
    rateId: activeOtRates(settings).find((x) => x.label === r.otRateLabel)?.id ?? "",
    otAmount: r.kind === "ot" && r.beneficiaryKind === "worker" && r.otRateLabel === "ผู้ยื่นกรอกยอดเอง" ? String(r.amount) : "",
    workerOtPercent: r.kind === "ot" && r.beneficiaryKind === "worker" && (r.otRateLabel ?? "").includes("เลือกในใบ") ? r.otPercent : null,
    amount: r.kind === "ot" ? (r.otBaseKind === "manual" ? String(r.amount) : "") : r.kind === "expense" ? "" : r.whtBorne ? String(round2(r.amount - r.whtAmount)) : String(r.amount),
    title: r.title,
    detail: r.detail,
    lines: r.kind === "expense" ? (r.lines.length ? r.lines.map((l) => ({ item: l.item, amount: String(l.amount), ...(l.propertyId ? { propertyId: l.propertyId } : {}) })) : [{ item: r.title, amount: String(r.amount) }]) : [],
    category: r.category ?? "",
    noReceipt: r.noReceipt ? { seller: r.noReceipt.seller, sellerAddress: r.noReceipt.sellerAddress, reason: r.noReceipt.reason } : null,
    propertyId: r.propertyId ?? "",
    workOrderId: r.workOrderId ?? "",
    vendorId: r.vendorId ?? "",
    vendorName: r.kind === "contractor" && !r.vendorId ? r.beneficiaryName : "",
    vatOn: r.vatPercent > 0,
    whtPercent: r.whtPercent,
    whtBorne: r.whtBorne,
    files: r.attachments.map((a) => ({ ...a, duplicateOf: null })),
  };

  return (
    <AppScaffold title={tx("k1146", { p0: String(r.code) })} backHref={`/requests/${id}`} width="max-w-none">
      <RequestForm
        editId={id}
        initial={initial}
        kinds={[r.kind]}
        initialKind={r.kind}
        me={{ userId: session.userId, name: me?.name ?? "" }}
        canFileOthers={viewer.canFileOthers}
        canSetWorkerRate={viewer.canApprove || viewer.canApproveCeo}
        canManageVendors={data.canManageVendors}
        people={people.map((p) => ({ userId: p.userId, name: p.name, email: p.email, roleLabel: ceoText(roleLabel(p.roles, tx.raw("lang") === "en") ?? "", ceo) || null, isWorker: p.isWorker, departmentName: p.departmentName }))}
        properties={properties}
        workOrders={workOrders}
        vendors={vendors.map((v) => ({ id: v.id, name: v.name, whtPercent: v.whtPercent, vatRegistered: v.vatRegistered }))}
        settings={settings}
        today={bangkokToday()}
      />
    </AppScaffold>
  );
}
