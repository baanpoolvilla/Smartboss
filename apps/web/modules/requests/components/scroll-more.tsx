"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { SCROLL_MAX, SCROLL_PAGE_SIZE } from "../lib/page-size";

/** ท้ายรายการที่เซิร์ฟเวอร์ส่งมาทีละชุด: เลื่อนถึงแล้วขอชุดถัดไปด้วย ?n= (ปุ่มไว้กดเมื่อเลื่อนแล้วไม่โหลดเอง) */
export function ScrollMore({ shown, total, baseQuery }: { shown: number; total: number; baseQuery: string }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const done = shown >= total || shown >= SCROLL_MAX;
  const more = useCallback(() => {
    start(() => router.replace(`${baseQuery}&n=${shown + SCROLL_PAGE_SIZE}`, { scroll: false }));
  }, [router, baseQuery, shown]);

  useEffect(() => {
    // ระหว่างรอชุดใหม่ไม่ขอซ้ำ
    if (!node || done || pending || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { rootMargin: "400px" });
    io.observe(node);
    return () => io.disconnect();
  }, [node, done, pending, more]);

  if (done) return null;
  return (
    <div ref={setNode} className="border-t border-(--line) p-2 text-center">
      <button type="button" onClick={more} disabled={pending} className="h-9 px-4 text-sm font-semibold text-(--ink) disabled:opacity-50">
        {tx.raw("k60")}{total - shown}{tx.raw("k61")}
      </button>
    </div>
  );
}
