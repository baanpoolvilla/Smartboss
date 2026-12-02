"use client";

import { useEffect, useState } from "react";

/** บอกวิธีปิดงานแบบใหม่บนบอร์ดใบงาน — กดเข้าใจแล้วไม่ขึ้นอีกในเครื่องนี้ */
export function CloseHowtoBanner({ userId }: { userId: string }) {
  const key = `sb-close-howto-seen:${userId}`;
  const [show, setShow] = useState(false);
  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(key) === "1";
    } catch {
      seen = false;
    }
    setShow(!seen);
  }, [key]);
  if (!show) return null;

  return (
    <div className="m-2 flex shrink-0 flex-col gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 sm:flex-row sm:items-center sm:justify-between" data-testid="close-howto">
      <div>
        <p className="font-bold">ปิดใบแจ้งซ่อม ใส่ค่าใช้จ่ายเองได้แล้ว</p>
        <p>กด &quot;ยืนยันงานเสร็จสิ้น&quot; แนบรูปหลังทำ แล้วเลือก 1 ข้อ</p>
        <ul className="list-disc pl-5">
          <li><b>ไม่มีค่าใช้จ่าย</b> ตรวจผ่านแล้วจบเลย</li>
          <li><b>รู้ราคาแล้ว</b> ใส่ราคา เช่น ล้างแอร์ 10 × 400 ตรวจผ่านแล้วจบเลย</li>
          <li><b>ยังไม่รู้ราคา</b> ตรวจผ่านแล้ว ส่งต่อให้คนลงค่าใช้จ่าย เหมือนเดิม</li>
        </ul>
      </div>
      <button
        type="button"
        onClick={() => {
          setShow(false);
          try {
            localStorage.setItem(key, "1");
          } catch {
            // เก็บไม่ได้ ครั้งหน้าขึ้นใหม่
          }
        }}
        className="h-9 shrink-0 rounded-lg bg-(--brand-navy) px-4 text-sm font-semibold text-white"
      >
        เข้าใจแล้ว
      </button>
    </div>
  );
}
