/** สถานที่ของคนงาน — จัดกลุ่ม/กรองรายชื่อเท่านั้น ไม่เกี่ยวกับการคิดเวลาหรือเงิน */
export interface Places {
  places: { id: string; name: string }[];
  /** employmentId → placeId */
  of: Record<string, string>;
}

export const NO_PLACES: Places = { places: [], of: {} };
/** ค่าใน ?place= ของ "ยังไม่ได้เลือกสถานที่" */
export const UNASSIGNED = "none";

const keyOf = (p: Places, employmentId: string | null | undefined) => (employmentId ? (p.of[employmentId] ?? UNASSIGNED) : UNASSIGNED);

/** ค่าจาก URL ที่ใช้ได้จริง — สถานที่ที่ถูกลบไปแล้ว = ดูทั้งหมด */
export function pickPlace(p: Places, raw: string | undefined): string {
  if (p.places.length === 0 || !raw) return "";
  return raw === UNASSIGNED || p.places.some((x) => x.id === raw) ? raw : "";
}

export function inPlace<T>(p: Places, rows: T[], empOf: (row: T) => string | null | undefined, selected: string): T[] {
  return selected ? rows.filter((r) => keyOf(p, empOf(r)) === selected) : rows;
}

export interface PlaceGroup<T> {
  /** null = บริษัทนี้ยังไม่ได้ตั้งสถานที่ (กลุ่มเดียว ไม่มีหัว) */
  id: string | null;
  name: string | null;
  rows: T[];
}

/** กลุ่มตามลำดับสถานที่ · "ยังไม่ได้เลือก" (name = null, id = none) อยู่ท้ายสุด · กลุ่มว่างไม่แสดง */
export function groupByPlace<T>(p: Places, rows: T[], empOf: (row: T) => string | null | undefined): PlaceGroup<T>[] {
  if (p.places.length === 0) return [{ id: null, name: null, rows }];
  return [...p.places, { id: UNASSIGNED, name: null }]
    .map((x) => ({ id: x.id, name: x.name, rows: rows.filter((r) => keyOf(p, empOf(r)) === x.id) }))
    .filter((g) => g.rows.length > 0);
}

export function cleanPlaceName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 60);
}
