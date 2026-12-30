/** แถบติดตามสถานะ 4 ขั้นของผู้แจ้ง — ไม่แสดงกับเรื่องที่ปฏิเสธหรือซ้ำ */
import type { IssueStatus } from "@/modules/report_task/types/issue";

const STEPS: [string, string][] = [["ส่งแล้ว", "Sent"], ["รับเรื่องแล้ว", "Received"], ["กำลังแก้ไข", "Fixing"], ["แก้เสร็จ", "Fixed"]];

/** ขั้นที่ไปถึงแล้ว (0–3) */
export function reachedStep(status: IssueStatus): number | null {
  if (status === "rejected" || status === "duplicate") return null;
  if (status === "new") return 0;
  if (status === "triaged") return 1;
  return status === "pending_verify" || status === "resolved" ? 3 : 2;
}

export function StatusStrip({ status, en }: { status: IssueStatus; en: boolean }) {
  const reached = reachedStep(status);
  if (reached === null) return null;
  return (
    <ol className="mb-3 grid grid-cols-4 gap-1 text-center text-[11px]">
      {STEPS.map(([th, english], i) => (
        <li key={th} aria-current={i === reached ? "step" : undefined}>
          <span className={`mb-1 block h-1.5 rounded-full ${i <= reached ? "bg-teal-500" : "bg-(--line)"}`} />
          <span className={i === reached ? "font-semibold text-(--ink)" : "text-(--ink-soft)"}>{en ? english : th}</span>
        </li>
      ))}
    </ol>
  );
}
