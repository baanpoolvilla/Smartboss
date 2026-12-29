import Link from "next/link";

import { CAUSE_TEXT, type ErrorCause } from "@/lib/error-scrub";
import { Chip } from "./ui";

export interface ErrorRow {
  id: string;
  orgId: string | null;
  orgName: string | null;
  userId: string | null;
  userName: string | null;
  source: string;
  where: string;
  page: string;
  cause: ErrorCause;
  name: string;
  message: string;
  stack: string;
  ref: string | null;
  device: string;
  count: number;
  createdAt: Date | string;
  lastAt: Date | string;
}

const SOURCE: Record<string, [string, string]> = {
  server: ["หน้าเปิดไม่ขึ้น / บันทึกไม่ได้", "Request failed"],
  caught: ["ระบบดักไว้ได้", "Handled by the app"],
  browser: ["บนเครื่องผู้ใช้", "In the user's browser"],
  hr: ["ระบบบุคคล", "HR service"],
};

const time = (value: Date | string, en: boolean) =>
  new Date(value).toLocaleString(en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** รายการข้อผิดพลาด — บรรทัดบนเป็นภาษาคน รายละเอียดเทคนิคพับไว้ */
export function ErrorList({ rows, en, showCompany = true }: { rows: ErrorRow[]; en: boolean; showCompany?: boolean }) {
  const L = (th: string, eng: string) => (en ? eng : th);
  if (!rows.length) {
    return (
      <p className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-6 text-center text-sm text-(--ink-soft)">
        {L("ไม่พบข้อผิดพลาดที่ระบบบันทึกไว้ในช่วงนี้ (ถ้าลูกค้าเจอผลลัพธ์ผิดแต่หน้าไม่พัง จะไม่อยู่ในนี้)", "No recorded errors in this period. Wrong results that don't crash are not recorded.")}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) shadow-(--shadow-card)">
      {rows.map((r) => (
        <li key={r.id} className="px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 basis-56 text-sm font-bold text-(--ink)">{CAUSE_TEXT[r.cause][en ? 1 : 0]}</p>
            <div className="flex shrink-0 items-center gap-2">
              {r.count > 1 && <Chip tone="warn">{L(`${r.count} ครั้ง`, `${r.count} times`)}</Chip>}
              <span className="text-xs tabular-nums text-(--ink-soft)">{time(r.lastAt, en)}</span>
            </div>
          </div>
          <p className="mt-0.5 text-sm text-(--ink)">
            {r.where || L("ไม่ทราบหน้า", "Unknown page")}
            {r.userName && (
              <>
                {" · "}
                <Link href={`/provider/errors?org=${r.orgId}&user=${r.userId}&days=30`} className="text-(--tone-info) hover:underline">{r.userName}</Link>
              </>
            )}
            {showCompany && <span className="text-(--ink-soft)">{` · ${r.orgName ?? L("ไม่ระบุบริษัท", "No company")}`}</span>}
          </p>
          <p className="text-xs text-(--ink-soft)">{[SOURCE[r.source]?.[en ? 1 : 0] ?? r.source, r.device, r.ref ? L(`รหัส ${r.ref}`, `ref ${r.ref}`) : ""].filter(Boolean).join(" · ")}</p>
          <details className="mt-1">
            <summary className="cursor-pointer py-1 text-xs font-semibold text-(--tone-info)">{L("รายละเอียดเทคนิค", "Technical details")}</summary>
            <pre className="mt-1 max-h-64 overflow-auto rounded-(--radius) bg-(--bg-soft) p-3 text-xs whitespace-pre-wrap break-words text-(--ink)">
              {[r.page, `${r.name ? `${r.name}: ` : ""}${r.message}`, r.stack].filter(Boolean).join("\n")}
            </pre>
          </details>
        </li>
      ))}
    </ul>
  );
}
