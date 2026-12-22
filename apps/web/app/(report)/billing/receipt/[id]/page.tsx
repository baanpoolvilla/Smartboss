import { notFound } from "next/navigation";
import { requireAuth } from "@smartboss/auth";

import { PrintButton } from "@/modules/salary/components/print-button";
import { loadReceipt } from "@/lib/data-api/remote";
import { bahtText } from "@/modules/salary/lib/baht-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "ใบเสร็จรับเงิน" };

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });
const dateEn = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });
/** ป้ายสองภาษา: ไทยตัวหนา · อังกฤษตัวเล็กใต้/ต่อท้าย (ลูกค้าต่างชาติและฝ่ายบัญชีอ่านได้ทั้งคู่) */
const Bi = ({ th, en }: { th: string; en: string }) => (<>{th} <span className="text-[11px] font-normal text-(--ink-soft)">{en}</span></>);

/**
 * ใบเสร็จรับเงิน / ใบกำกับภาษีค่าบริการ — พิมพ์หรือบันทึกเป็น PDF จากเบราว์เซอร์ (A4)
 * ข้อมูลทั้งหมดมาจากที่เก็บ ณ วันที่ออก ไม่เปลี่ยนตามการตั้งค่าที่แก้ภายหลัง · อยู่นอก (shell) ไม่มีเมนูติดตอนพิมพ์
 */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const found = await loadReceipt((await params).id);
  if (!found) notFound();
  const r = found.data;
  const vat = r.vatPercent > 0;
  const buyerName = r.buyer?.name || r.buyerOrgName;
  const branchLabel = (b: string) => (b === "สำนักงานใหญ่" ? "สำนักงานใหญ่ / Head office" : b);

  return (
    <div className="min-h-screen bg-(--bg-soft) py-6 text-(--ink) print:bg-white print:py-0">
      <style>{"@page { size: A4; margin: 12mm; }"}</style>
      <div className="mx-auto mb-4 flex max-w-3xl justify-end px-4 print:hidden">
        <PrintButton />
      </div>
      <article className="mx-auto max-w-3xl bg-(--bg) p-8 text-sm shadow-sm print:max-w-none print:p-0 print:shadow-none sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-(--line) pb-5">
          <div>
            <h1 className="text-xl font-bold">{vat ? "ใบเสร็จรับเงิน / ใบกำกับภาษี" : "ใบเสร็จรับเงิน"}</h1>
            <p className="text-xs text-(--ink-soft)">{vat ? "RECEIPT / TAX INVOICE" : "RECEIPT"} · ต้นฉบับ (Original)</p>
          </div>
          <dl className="text-right">
            <div className="flex justify-end gap-2"><dt className="text-(--ink-soft)">เลขที่ / No.</dt><dd className="font-bold">{r.no}</dd></div>
            <div className="flex justify-end gap-2"><dt className="text-(--ink-soft)">วันที่ / Date</dt><dd className="font-medium">{date(r.issuedAt)} <span className="text-xs font-normal text-(--ink-soft)">({dateEn(r.issuedAt)})</span></dd></div>
          </dl>
        </header>

        <section className="grid gap-6 py-5 sm:grid-cols-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-(--ink-soft)">ผู้ขาย · Seller</h2>
            <p className="mt-1 font-bold">{r.seller.name || "—"}</p>
            <p className="whitespace-pre-line">{r.seller.address}</p>
            <p>เลขประจำตัวผู้เสียภาษี / Tax ID {r.seller.taxId || "—"} · {branchLabel(r.seller.branch)}</p>
            {r.seller.phone && <p>โทร / Tel {r.seller.phone}</p>}
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-(--ink-soft)">ผู้ซื้อ · Buyer</h2>
            <p className="mt-1 font-bold">{buyerName}</p>
            {r.buyer ? (
              <>
                <p className="whitespace-pre-line">{r.buyer.address}</p>
                {r.buyer.country && <p>{r.buyer.country}</p>}
                <p>{r.buyer.country ? "Tax ID" : "เลขประจำตัวผู้เสียภาษี / Tax ID"} {r.buyer.taxId || "—"}{r.buyer.branch ? ` · ${branchLabel(r.buyer.branch)}` : ""}</p>
              </>
            ) : (
              <p className="text-(--ink-soft)">ไม่ได้ระบุที่อยู่และเลขผู้เสียภาษี</p>
            )}
          </div>
        </section>

        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-y border-(--line) bg-(--bg-soft)">
              <th className="px-3 py-2 font-semibold"><Bi th="รายการ" en="Description" /></th>
              <th className="w-20 px-3 py-2 text-right font-semibold"><Bi th="จำนวน" en="Qty" /></th>
              <th className="w-40 px-3 py-2 text-right font-semibold"><Bi th="จำนวนเงิน (บาท)" en="Amount (THB)" /></th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-(--line) align-top">
              <td className="px-3 py-3">
                <p className="font-medium">{r.itemName} {r.months >= 12 && r.months % 12 === 0 ? `${r.months / 12} ปี` : `${r.months} เดือน`}</p>
                <p className="text-xs text-(--ink-soft)">ระยะเวลาใช้งาน / Service period: {date(r.from)} – {date(r.to)} ({dateEn(r.from)} – {dateEn(r.to)})</p>
                {r.discountPercent > 0 && <p className="text-xs text-(--ink-soft)">ส่วนลดรายปี {r.discountPercent}% รวมในราคาแล้ว / Yearly discount {r.discountPercent}% included</p>}
              </td>
              <td className="px-3 py-3 text-right">1</td>
              <td className="px-3 py-3 text-right">{baht(r.subtotal)}</td>
            </tr>
          </tbody>
          <tfoot>
            {vat && (
              <>
                <tr><td colSpan={2} className="px-3 pt-3 text-right text-(--ink-soft)"><Bi th="มูลค่าก่อนภาษีมูลค่าเพิ่ม" en="Subtotal before VAT" /></td><td className="px-3 pt-3 text-right">{baht(r.subtotal)}</td></tr>
                <tr><td colSpan={2} className="px-3 py-1 text-right text-(--ink-soft)"><Bi th={`ภาษีมูลค่าเพิ่ม ${r.vatPercent}%`} en={`VAT ${r.vatPercent}%`} /></td><td className="px-3 py-1 text-right">{baht(r.vat)}</td></tr>
              </>
            )}
            <tr className="border-t border-(--line) text-base font-bold">
              <td colSpan={2} className="px-3 py-3 text-right"><Bi th="จำนวนเงินรวมทั้งสิ้น" en="Grand total" /></td>
              <td className="px-3 py-3 text-right">{baht(r.total)}</td>
            </tr>
          </tfoot>
        </table>

        <p className="mt-2 rounded-(--radius) bg-(--bg-soft) px-3 py-2">({bahtText(r.total)})</p>
        <p className="mt-4 text-xs text-(--ink-soft)">
          ชำระโดย / Paid by: {r.via === "gateway" ? "บัตร/พร้อมเพย์ออนไลน์ (Stripe) · Card / online PromptPay" : "โอนเงินผ่านพร้อมเพย์ · PromptPay transfer"} · เอกสารนี้ออกโดยระบบอัตโนมัติ (system-generated)
        </p>
      </article>
    </div>
  );
}
