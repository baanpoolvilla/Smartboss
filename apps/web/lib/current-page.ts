import { routePath } from "./error-scrub";

/** ชื่อ header ที่หน้าเว็บบอก API กลางว่ากำลังเปิดหน้าไหน (ใช้กับบันทึกข้อผิดพลาดเท่านั้น) */
export const PAGE_HEADER = "x-sb-page";

/**
 * path ของ route ที่คำขอนี้กำลังทำ เช่น "/hr" — ว่างถ้าอยู่นอกคำขอ · ต้องเรียกในคำขอนั้น
 * ถามจาก Next โดยตรง · รุ่นใหม่ย้ายไฟล์นี้ก็แค่ได้ค่าว่าง
 */
export function currentPage(): Promise<string> {
  return import("next/dist/server/app-render/work-async-storage.external")
    .then((m) => {
      const route = m.workAsyncStorage.getStore()?.route;
      return route ? routePath(route) : "";
    })
    .catch(() => "");
}
