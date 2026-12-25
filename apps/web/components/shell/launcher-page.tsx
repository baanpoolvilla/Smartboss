import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

/**
 * โครงหน้าสำหรับหน้าที่ไม่ใช่โมดูล (บัญชีของฉัน ฯลฯ) — แถบบน SmartBoss ของ shell
 * วาดให้อยู่แล้ว ใช้ AppScaffold ซ้อนเข้าไปจะได้แถบหัวสองชั้น ("เอาที่วงออก ไม่สวย")
 * ลูกศรย้อนกลับอยู่บรรทัดเดียวกับหัวข้อ — เดิมเป็นบรรทัด "← หน้าหลัก" ของตัวเอง กินที่ (ผู้ใช้ 16/12/2569)
 */
export function LauncherPage({
  title,
  width = "max-w-none",
  backHref = "/",
  backLabel = "หน้าหลัก",
  tabs,
  children,
}: {
  title: string;
  width?: string;
  backHref?: string;
  backLabel?: string;
  /** แท็บของหน้า — ใส่แล้วอยู่แถวเดียวกับลูกศร+หัวข้อ (คอม) / แทนหัวข้อ (มือถือ) ประหยัดที่แนวตั้ง · ผู้ใช้ 21/12/2569 */
  tabs?: React.ReactNode;
  children: React.ReactNode;
}) {
  const tx = useMoreUiTx();
  const back = (
    <Link
      href={backHref}
      aria-label={tx("k99", { p0: tx.label(backLabel) })}
      title={tx.label(backLabel)}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-(--ink-soft) transition-colors hover:bg-(--bg) hover:text-(--ink) sm:h-9 sm:w-9"
    >
      <ArrowLeft className="h-5 w-5" />
    </Link>
  );
  if (tabs) {
    // แถวเดียว: ← หัวข้อ(เฉพาะจอกว้าง; มือถือซ่อน — ชื่อหน้าอยู่ที่แท็บล่างและแท็บบนแล้ว) แท็บ
    return (
      <div className={`mx-auto w-full ${width}`}>
        <div className="mb-3 flex items-center gap-1 border-b border-(--line) sm:gap-3">
          {back}
          <h1 className="sr-only sm:not-sr-only sm:m-0 sm:shrink-0 sm:text-xl sm:font-semibold sm:text-(--ink)">{title}</h1>
          <div className="min-w-0 flex-1 sm:ml-3">{tabs}</div>
        </div>
        {children}
      </div>
    );
  }
  return (
    <div className={`mx-auto w-full ${width}`}>
      <div className="mb-2 grid grid-cols-[2rem_1fr_2rem] items-center gap-1 sm:mb-4 sm:grid-cols-[2.5rem_1fr_2.5rem]">
        <Link
          href={backHref}
          aria-label={tx("k99", { p0: tx.label(backLabel) })}
          title={tx.label(backLabel)}
          className="flex h-8 w-8 items-center justify-center rounded-full text-(--ink-soft) transition-colors hover:bg-(--bg) hover:text-(--ink) sm:h-10 sm:w-10"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="m-0 min-w-0 text-center text-base font-semibold text-(--ink) sm:text-2xl">{title}</h1>
      </div>
      {children}
    </div>
  );
}
