/** คำตอบตายตัวต่อสาเหตุ — ไม่เสียเงิน ใช้ก่อน AI เสมอ (ฟังก์ชันล้วน ใช้ได้ทั้งเซิร์ฟเวอร์และหน้าเว็บ) */
import type { ErrorCause } from "@/lib/error-scrub";

type Th = [th: string, en: string];
export interface HelpAnswer {
  /** false = เป็นที่ระบบ ผู้ใช้แก้เองไม่ได้ ให้ส่งเรื่องเลย */
  fixable: boolean;
  what: Th;
  steps: Th[];
}

export const HELP_ANSWERS: Record<ErrorCause, HelpAnswer> = {
  network: {
    fixable: true,
    what: ["ส่งข้อมูลไม่ถึงระบบ มักเกิดจากอินเทอร์เน็ต", "The data did not reach the system, usually the internet connection"],
    steps: [
      ["ลองเปิดเว็บอื่นดูว่าเน็ตใช้ได้ไหม หรือสลับ Wi-Fi กับเน็ตมือถือ", "Check that other sites open, or switch between Wi-Fi and mobile data"],
      ["รีเฟรชหน้านี้ แล้วลองทำรายการอีกครั้ง", "Reload the page and try again"],
    ],
  },
  file: {
    fixable: true,
    what: ["เปิดหรือบันทึกไฟล์ไม่สำเร็จ", "A file could not be opened or saved"],
    steps: [
      ["ลองแนบไฟล์ใหม่อีกครั้ง", "Attach the file again"],
      ["ถ้าเป็นรูปหรือไฟล์ใหญ่ ลองย่อให้เล็กลง หรือถ่ายภาพหน้าจอแทน", "For a large file, make it smaller or use a screenshot"],
    ],
  },
  outdated: {
    fixable: true,
    what: ["หน้าที่เปิดค้างไว้เป็นรุ่นเก่า", "The open page is an old version"],
    steps: [["รีเฟรชหน้า หรือปิดแอปแล้วเปิดใหม่", "Reload the page, or close and reopen the app"]],
  },
  database: { fixable: false, what: ["ระบบบันทึกข้อมูลไม่ได้ (ปัญหาฝั่งระบบ)", "The system could not save the data (our side)"], steps: [] },
  hr: { fixable: false, what: ["ระบบบุคคลทำงานผิดพลาด (ปัญหาฝั่งระบบ)", "The HR service failed (our side)"], steps: [] },
  code: { fixable: false, what: ["โปรแกรมทำงานผิดพลาด (ปัญหาฝั่งระบบ)", "The program has a bug (our side)"], steps: [] },
  other: {
    fixable: true,
    what: ["ระบบยังบอกสาเหตุไม่ได้", "The cause is not clear yet"],
    steps: [["รีเฟรชหน้า แล้วลองทำรายการอีกครั้ง", "Reload the page and try again"]],
  },
};
