import Link from "next/link";
import { ArrowLeft } from "lucide-react";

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
  children,
}: {
  title: string;
  width?: string;
  backHref?: string;
  backLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`mx-auto w-full ${width}`}>
      <div className="mb-2 grid grid-cols-[2rem_1fr_2rem] items-center gap-1 sm:mb-4 sm:grid-cols-[2.5rem_1fr_2.5rem]">
        <Link
          href={backHref}
          aria-label={`ย้อนกลับไป${backLabel}`}
          title={backLabel}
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
