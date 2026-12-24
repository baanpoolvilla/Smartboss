import { lineLoginConfigured } from "@/lib/line";
import { LinkByInvite } from "./link-by-invite";

/** หน้าผูกบัญชี LINE ด้วยลิงก์จากฝ่ายบุคคล (TOR แถว 17) — รหัสอยู่หลัง # จึงไม่ถูกส่งไปกับคำขอหน้าเว็บ */
export const dynamic = "force-dynamic";

export default function LineInvitePage() {
  return <LinkByInvite liffId={process.env.NEXT_PUBLIC_LINE_LIFF_ID ?? ""} lineReady={lineLoginConfigured()} />;
}
