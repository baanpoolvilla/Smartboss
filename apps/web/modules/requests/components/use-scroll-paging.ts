import { useCallback, useEffect, useState } from "react";

export const SCROLL_PAGE_SIZE = 40;

/** แสดงรายการทีละชุด: เลื่อนถึงท้ายแล้วเพิ่มเอง (ปุ่มไว้กดเมื่อเบราว์เซอร์เก่าไม่มี IntersectionObserver) */
export function useScrollPaging(total: number, resetKey: string) {
  const [state, setState] = useState({ key: resetKey, count: SCROLL_PAGE_SIZE });
  const count = state.key === resetKey ? state.count : SCROLL_PAGE_SIZE;
  const [node, sentinel] = useState<HTMLDivElement | null>(null);
  const more = useCallback(() => setState({ key: resetKey, count: count + SCROLL_PAGE_SIZE }), [resetKey, count]);

  useEffect(() => {
    if (!node || count >= total || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { rootMargin: "400px" });
    io.observe(node);
    return () => io.disconnect();
  }, [node, count, total, more]);

  return { count, more, sentinel };
}
