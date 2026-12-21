"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

/** บอกวิธีปิดงานแบบใหม่บนบอร์ดใบงาน — กดเข้าใจแล้วไม่ขึ้นอีกในเครื่องนี้ */
export function CloseHowtoBanner({ userId }: { userId: string }) {
  const tx = useTranslations("maint");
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
        <p className="font-bold">{tx.raw("k27")}</p>
        <p>{tx.raw("k28")}</p>
        <ul className="list-disc pl-5">
          <li><b>{tx.raw("k29")}</b>{tx.raw("k30")}</li>
          <li><b>{tx.raw("k31")}</b>{tx.raw("k32")}</li>
          <li><b>{tx.raw("k33")}</b>{tx.raw("k34")}</li>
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
      >{tx.raw("k35")}</button>
    </div>
  );
}
