"use client";

import { useTranslations } from "next-intl";

/** ป้ายที่เก็บเป็นค่าคงที่ (สถานะ ระดับ ช่วงเวลา เมนูแท็บ) — แปลตอนแสดง ค่าที่บันทึกไม่เปลี่ยน (TOR แถว 95) */
const EN: Record<string, string> = {
  รอดำเนินการ: "Pending", กำลังทำ: "In progress", รอตรวจ: "In review", เสร็จสิ้น: "Done", ยกเลิก: "Cancelled", เลยกำหนด: "Overdue",
  "ยังไม่ถึงกำหนด": "Not due yet", ดีเยี่ยม: "Excellent", ต้องระวัง: "Watch", เฝ้าระวัง: "Watch", วิกฤต: "Critical", ดี: "Good",
  วันนี้: "Today", เมื่อวาน: "Yesterday", สะสมรายสัปดาห์: "Week to date", สัปดาห์นี้: "This week", สัปดาห์ที่แล้ว: "Last week",
  สะสมรายเดือน: "Month to date", เดือนนี้: "This month", เดือนที่แล้ว: "Last month", สะสมรายปี: "Year to date", ปีนี้: "This year", ปีที่แล้ว: "Last year", กำหนดเอง: "Custom", ทั้งหมด: "All", กำหนดช่วงเอง: "Custom range",
  แดชบอร์ด: "Dashboard", งาน: "Tasks", ปฏิทิน: "Calendar", บันทึกกิจกรรม: "Activity log", กิจกรรม: "Activity", ตั้งค่า: "Settings", รายงาน: "Reports", โปรเจกต์: "Projects", ฝึกใช้งาน: "Practice", วิเคราะห์: "Analysis",
  ครึ่ง: "Half", เต็ม: "Full", สัปดาห์: "Week", เดือน: "Month", ปี: "Year",
  "KPI รวมของระบบ (Task + Report)": "System KPI (Task + Report)", "ภาพรวมงาน (โดนัท)": "Task overview (donut)", "ภาพรวม Report (โดนัท)": "Report overview (donut)", งานที่เลยกำหนด: "Overdue tasks", รายงานที่ยังไม่ส่ง: "Reports not sent",
  "เสร็จ ตรงเวลา": "Finished on time", เสร็จช้าแต่เลยกำหนด: "Finished late", "ยังไม่เสร็จ ในกำหนด": "Not finished, within deadline", "ยังไม่เสร็จ เลยกำหนด": "Not finished, overdue", ยกเว้น: "Exempt",
};

export function useLabel(): (text: string) => string {
  const t = useTranslations("common");
  const en = t.raw("lang") === "en";
  return (text) => (en ? (EN[text] ?? text) : text);
}
