import { renderIssueReportsPage, type SearchParams } from "./issue-reports-view";

/**
 * ตั๋วแจ้งปัญหาจากทุกบริษัทในแพลตฟอร์ม รวมไว้ที่เดียว — SUPER_ADMIN เท่านั้น
 *
 * เดิมหน้านี้เป็น "ดูอย่างเดียว" — ตอบ/รับเรื่อง/ปิดงานยังต้องเข้าไปทำใน
 * บัญชีของบริษัทนั้นเอง วันนี้เปลี่ยนแล้ว: ระบบ agent ระดับบริษัทถูกถอดออก
 * ทั้งหมด (ดู report_task/lib/permissions.ts) พนักงานทุกบริษัทแจ้งปัญหามาที่
 * ทีม Smartboss โดยตรง หน้านี้จึงต้องรับเรื่อง-ตอบ-ปิดงานได้จริงจากที่นี่
 * ที่เดียว ไม่ใช่แค่เห็นเฉยๆ (ดู issue-ticket-actions.ts และหน้ารายละเอียด
 * ที่ /admin/issue-reports/[orgId]/[id])
 */
export const dynamic = "force-dynamic";

export default async function AllIssueReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return renderIssueReportsPage(await searchParams, {});
}
