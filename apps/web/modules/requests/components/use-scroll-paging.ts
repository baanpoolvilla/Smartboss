import { useCallback, useEffect, useState } from "react";

export const SCROLL_PAGE_SIZE = 40;

/** เพิ่มชุดถัดไปได้เมื่อของชุดปัจจุบันมาถึงแล้ว — แบ่งหน้าฝั่งเซิร์ฟเวอร์ต้องรอ ไม่งั้นท้ายรายการยังอยู่บนจอ จะเพิ่มรัวจนขอครบทุกใบ */
export const canLoadMore = (count: number, total: number, loaded: number) => count < total && loaded >= count;

/** แสดงรายการทีละชุด: เลื่อนถึงท้ายแล้วเพิ่มเอง (ปุ่มไว้กดเมื่อเบราว์เซอร์เก่าไม่มี IntersectionObserver) */
export function useScrollPaging(total: number, resetKey: string, loaded = total) {
  const [state, setState] = useState({ key: resetKey, count: SCROLL_PAGE_SIZE });
  const count = state.key === resetKey ? state.count : SCROLL_PAGE_SIZE;
  const [node, sentinel] = useState<HTMLDivElement | null>(null);
  const more = useCallback(() => setState({ key: resetKey, count: count + SCROLL_PAGE_SIZE }), [resetKey, count]);

  useEffect(() => {
    if (!node || !canLoadMore(count, total, loaded) || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { rootMargin: "400px" });
    io.observe(node);
    return () => io.disconnect();
  }, [node, count, total, loaded, more]);

  return { count, more, sentinel };
}
