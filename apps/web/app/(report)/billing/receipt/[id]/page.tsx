import { notFound } from "next/navigation";
import { requireAuth } from "@smartboss/auth";

import { PrintButton } from "@/modules/salary/components/print-button";
import { loadReceipt } from "@/lib/data-api/remote";
import { bahtText } from "@/modules/salary/lib/baht-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "ใบเสร็จรับเงิน" };

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "long", year: "numeric" });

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
            <p className="text-xs text-(--ink-soft)">{vat ? "RECEIPT / TAX INVOICE" : "RECEIPT"} · ต้นฉบับ</p>
          </div>
          <dl className="text-right">
            <div className="flex justify-end gap-2"><dt className="text-(--ink-soft)">เลขที่</dt><dd className="font-bold">{r.no}</dd></div>
            <div className="flex justify-end gap-2"><dt className="text-(--ink-soft)">วันที่</dt><dd className="font-medium">{date(r.issuedAt)}</dd></div>
          </dl>
        </header>

        <section className="grid gap-6 py-5 sm:grid-cols-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-(--ink-soft)">ผู้ขาย</h2>
            <p className="mt-1 font-bold">{r.seller.name || "—"}</p>
            <p className="whitespace-pre-line">{r.seller.address}</p>
            <p>เลขประจำตัวผู้เสียภาษี {r.seller.taxId || "—"} · {r.seller.branch}</p>
            {r.seller.phone && <p>โทร {r.seller.phone}</p>}
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-(--ink-soft)">ผู้ซื้อ</h2>
            <p className="mt-1 font-bold">{buyerName}</p>
            {r.buyer ? (
              <>
                <p className="whitespace-pre-line">{r.buyer.address}</p>
                <p>เลขประจำตัวผู้เสียภาษี {r.buyer.taxId || "—"} · {r.buyer.branch}</p>
              </>
            ) : (
              <p className="text-(--ink-soft)">ไม่ได้ระบุที่อยู่และเลขผู้เสียภาษี</p>
            )}
          </div>
        </section>

        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-y border-(--line) bg-(--bg-soft)">
              <th className="px-3 py-2 font-semibold">รายการ</th>
              <th className="w-20 px-3 py-2 text-right font-semibold">จำนวน</th>
              <th className="w-36 px-3 py-2 text-right font-semibold">จำนวนเงิน (บาท)</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-(--line) align-top">
              <td className="px-3 py-3">
                <p className="font-medium">{r.itemName} {r.months >= 12 && r.months % 12 === 0 ? `${r.months / 12} ปี` : `${r.months} เดือน`}</p>
                <p className="text-xs text-(--ink-soft)">ระยะเวลาใช้งาน {date(r.from)} ถึง {date(r.to)}</p>
                {r.discountPercent > 0 && <p className="text-xs text-(--ink-soft)">ส่วนลดรายปี {r.discountPercent}% รวมในราคาแล้ว</p>}
              </td>
              <td className="px-3 py-3 text-right">1</td>
              <td className="px-3 py-3 text-right">{baht(r.subtotal)}</td>
            </tr>
          </tbody>
          <tfoot>
            {vat && (
              <>
                <tr><td colSpan={2} className="px-3 pt-3 text-right text-(--ink-soft)">มูลค่าก่อนภาษีมูลค่าเพิ่ม</td><td className="px-3 pt-3 text-right">{baht(r.subtotal)}</td></tr>
                <tr><td colSpan={2} className="px-3 py-1 text-right text-(--ink-soft)">ภาษีมูลค่าเพิ่ม {r.vatPercent}%</td><td className="px-3 py-1 text-right">{baht(r.vat)}</td></tr>
              </>
            )}
            <tr className="border-t border-(--line) text-base font-bold">
              <td colSpan={2} className="px-3 py-3 text-right">จำนวนเงินรวมทั้งสิ้น</td>
              <td className="px-3 py-3 text-right">{baht(r.total)}</td>
            </tr>
          </tfoot>
        </table>

        <p className="mt-2 rounded-(--radius) bg-(--bg-soft) px-3 py-2">({bahtText(r.total)})</p>
        <p className="mt-4 text-xs text-(--ink-soft)">
          ชำระโดย {r.via === "gateway" ? "บัตร/พร้อมเพย์ออนไลน์ (Stripe)" : "โอนเงินผ่านพร้อมเพย์"} · เอกสารนี้ออกโดยระบบอัตโนมัติ
        </p>
      </article>
    </div>
  );
}
