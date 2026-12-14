/**
 * จำตำแหน่งบนบอร์ดงาน: คอลัมน์ที่ดูอยู่ + เลื่อนลงถึงไหน + กดแสดงเพิ่มกี่ครั้ง (ผู้ใช้ 14/12/2569
 * "กดกำลังทำอยู่แล้วทำไมย้อนกลับมารอดำเนินการ") — เปิดการ์ดใบแจ้งซ่อม/สั่งซื้อไปหน้าอื่น กลับมาบอร์ดถูกสร้างใหม่
 * เก็บใน sessionStorage: อยู่เฉพาะแท็บนี้ ปิดแอปแล้วเริ่มใหม่
 */
const KEY = "sb-board-pos";

export interface ColumnPosition {
  top?: number;
  more?: number;
}
interface BoardPosition {
  column?: string;
  cols?: Record<string, ColumnPosition>;
}

export function readBoardPosition(): BoardPosition {
  try {
    return (JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as BoardPosition) ?? {};
  } catch {
    return {};
  }
}

function write(next: BoardPosition) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // โหมดส่วนตัว/พื้นที่เต็ม — ไม่จำตำแหน่ง บอร์ดใช้งานได้ตามเดิม
  }
}

export function saveBoardColumn(column: string) {
  write({ ...readBoardPosition(), column });
}

export function saveColumnPosition(id: string, patch: ColumnPosition) {
  const all = readBoardPosition();
  write({ ...all, cols: { ...all.cols, [id]: { ...all.cols?.[id], ...patch } } });
}
