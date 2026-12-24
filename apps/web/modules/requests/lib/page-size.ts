/** จำนวนแถวต่อชุดที่ทยอยโหลด และเพดานต่อหน้า (TOR แถว 153) */
export const SCROLL_PAGE_SIZE = 40;
export const SCROLL_MAX = 5000;

/** ?n=… จากลิงก์ → จำนวนแถวที่ให้โหลด */
export const scrollLimit = (n: string | undefined) => Math.max(SCROLL_PAGE_SIZE, Math.min(Math.floor(Number(n)) || 0, SCROLL_MAX));
