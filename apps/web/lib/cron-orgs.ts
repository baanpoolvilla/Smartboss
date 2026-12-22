/**
 * วนงานตั้งเวลาทีละบริษัท เมื่อมีบริษัทจำนวนมาก (TOR รองรับ 10,000 บริษัท)
 *   - ทำทีละบริษัท (วัดแล้ว 22/12/2569: ทำพร้อมกัน 3 บริษัทช้าลง เพราะคอขวดอยู่ที่ CPU ของโปรเซสเว็บ)
 *   - กำหนดเวลาต่อรอบได้: หมดเวลาแล้วหยุด รอบถัดไปทำต่อจากบริษัทที่ค้าง
 *   - รอบก่อนของงานเดียวกันยังไม่จบ = รอบนี้ข้าม ไม่ซ้อนกันจนเครื่องค้าง
 * บริษัทน้อย (ทำทันในเวลา) = ทำครบทุกบริษัททุกรอบเหมือนเดิม
 *
 * ตำแหน่งที่ค้างเก็บในหน่วยความจำของโปรเซสเว็บ (รันตัวเดียว) — รีสตาร์ทแล้วเริ่มจากต้น
 */
const cursors = new Map<string, string>();
const running = new Set<string>();

export interface OrgRunResult {
  done: number;
  /** จำนวนบริษัทที่ยกไปรอบถัดไปเพราะหมดเวลา */
  deferred: number;
  /** true = รอบก่อนยังทำไม่จบ รอบนี้จึงไม่ได้ทำอะไร */
  busy?: true;
}

export async function forEachOrg(
  name: string,
  orgIds: string[],
  run: (orgId: string) => Promise<void>,
  opts: { budgetMs?: number; now?: () => number } = {},
): Promise<OrgRunResult> {
  if (running.has(name)) return { done: 0, deferred: orgIds.length, busy: true };
  running.add(name);
  try {
    const now = opts.now ?? Date.now;
    const deadline = opts.budgetMs ? now() + opts.budgetMs : Infinity;

    // เรียงตาม id ให้ลำดับคงที่ แล้วเริ่มจากตัวถัดจากที่ค้างไว้ (บริษัทใหม่/ถูกลบไม่ทำให้ตำแหน่งเพี้ยน)
    const sorted = [...orgIds].sort();
    const last = cursors.get(name);
    const from = last === undefined ? 0 : Math.max(0, sorted.findIndex((id) => id > last));
    const queue = [...sorted.slice(from), ...sorted.slice(0, from)];

    let next = 0;
    while (next < queue.length && now() < deadline) {
      await run(queue[next++]!);
    }

    if (next < queue.length) cursors.set(name, queue[next - 1] ?? last ?? "");
    else cursors.delete(name);
    return { done: next, deferred: queue.length - next };
  } finally {
    running.delete(name);
  }
}
