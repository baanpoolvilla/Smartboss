/** หน้ารวมรายการรออนุมัติ (TOR แถว 42, 43) — รูปข้อมูลที่ส่งจากเซิร์ฟเวอร์ถึงหน้าจอ */
export type ActionKind = "leave" | "correction" | "score" | "request" | "petty_spend" | "wo_review" | "wo_due" | "wo_expense" | "po_due";

export interface PendingItem {
  id: string;
  title: string;
  who: string;
  /** บัญชีผู้ใช้ของคนใน `who` (ใช้กรอง) · employmentId = รู้แค่ทะเบียนพนักงาน จะแปลงเป็นบัญชีให้ทีหลัง */
  personId?: string;
  /** ชื่อบัญชีผู้ใช้ — ชื่อในทะเบียนพนักงาน (`who` ของใบลา ฯลฯ) อาจต่างกัน */
  personName?: string;
  employmentId?: string;
  departmentId?: string;
  department?: string;
  detail?: string;
  amount?: number;
  /** เวลาที่ยื่น (ISO) — เรียงเก่าสุดก่อน */
  at: string;
  href: string;
  /** ไม่มี = กดได้แค่เปิดรายการเต็ม · note: บังคับกรอก/กรอกก็ได้/ไม่มีช่อง (ตามปุ่มเดิมของเรื่องนั้น) */
  action?: { kind: ActionKind; approve: NoteRule; reject: NoteRule | null; version?: string };
  /** คำขอเลื่อนกำหนดส่งงาน — ตัดสินจากหน้าจอด้วยคำสั่งเดียวกับบอร์ดงาน (components/task-due-row.tsx) */
  taskDue?: { taskId: string; requestId: string; previousDate: string; newDate: string; reason?: string; forNames?: string };
}
export type NoteRule = "required" | "optional" | "none";

export interface PendingGroup {
  key: string;
  label: string;
  items: PendingItem[];
  failed?: boolean;
}
