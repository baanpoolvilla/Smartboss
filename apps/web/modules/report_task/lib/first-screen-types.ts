import type { ReportPost } from "@/modules/report_task/store/report-feed-store";

/** โพสต์หนึ่งใบบนจอแรกที่เซิร์ฟเวอร์วาด — มีแค่สิ่งที่การ์ดแสดง */
export interface FirstScreenPost {
  id: string;
  authorName: string;
  authorInitials: string;
  authorAvatarUrl?: string;
  departmentName?: string;
  role?: string;
  time: string;
  pinned: boolean;
  unread: boolean;
  title: string;
  sections: ReportPost["sections"];
  long: boolean;
  images: { id: string; url?: string; mime?: string; name: string }[];
  imagesMore: number;
  replyCount: number;
  /** ชื่อคนตอบตามลำดับ (ไม่ซ้ำ) สำหรับบรรทัด "การตอบกลับ N รายการ จาก …" */
  replyNames: string[];
  /** มีแถวรีแอคชัน/สติกเกอร์ — จองที่ไว้ให้การ์ดสูงเท่าของจริง */
  reacted: boolean;
  lastReply?: { authorName: string; authorInitials: string; authorAvatarUrl?: string; time: string; body: string };
}

export interface FirstScreen {
  /** ลิงก์เปล่า: ชื่อห้องสำหรับรายการเต็มจอบนมือถือ (หน้าจอจริงเปิดรายการห้องก่อน) */
  rooms?: string[];
  /** โพสต์ก่อนเส้น NEW (ไม่มีเส้น = ทั้งหมด) เก่า → ใหม่ */
  before: FirstScreenPost[];
  /** ตั้งแต่โพสต์ที่ยังไม่อ่านอันแรก · ว่าง = จอเปิดที่ล่างสุด */
  after: FirstScreenPost[];
}
