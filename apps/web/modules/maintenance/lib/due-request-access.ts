/**
 * ใครอนุมัติคำขอเลื่อนกำหนดส่งใบงานได้ — CEO (ดูข้อมูลทั้งบริษัท) หรือคนเปิดใบงาน · คนขอเองไม่ได้
 * ใช้ทั้งหน้าใบงาน (โชว์ปุ่ม) และ server action (ตรวจซ้ำ)
 */
export function canDecideDueRequest(
  me: { userId: string; viewAll: boolean },
  wo: { createdBy: string | null },
  requestedBy: string
): boolean {
  if (me.userId === requestedBy) return false;
  return me.viewAll || wo.createdBy === me.userId;
}

/**
 * ใครแก้กำหนดส่งใบงานตรง ๆ ได้ (ไม่ต้องขออนุมัติ) — CEO หรือคนเปิดใบงาน (ผู้ใช้ขอ 19/10/2569)
 * เลื่อนออก/เลื่อนเข้าได้ แต่ไม่ก่อนวันนี้ · ใช้ทั้งหน้าใบงานและ server action
 */
export function canEditDueDate(
  me: { userId: string; viewAll: boolean },
  wo: { createdBy: string | null }
): boolean {
  return me.viewAll || wo.createdBy === me.userId;
}

/**
 * ผู้รับผิดชอบใบงานที่คนอื่นเปิดให้ ต้อง "ขอเลื่อน" ไปหาคนเปิดใบ แม้จะเป็น CEO/ดูข้อมูลทั้งบริษัทก็ตาม
 * (ผู้ใช้ 2/12/2569 "อันนี้เขาโดนมอบหมายงานนะ และเค้าจะขอคนมอบหมายงานเพื่อเลื่อนกำหนด") — กติกาเดียวกับงานบนบอร์ด
 * ใบที่ตัวเองเปิด / ไม่ได้เป็นผู้รับผิดชอบ / ไม่มีคนเปิด = แก้เองได้ตาม canEditDueDate เหมือนเดิม
 */
export function mustRequestDueChange(me: { userId: string }, wo: { createdBy: string | null }, isMember: boolean): boolean {
  return isMember && !!wo.createdBy && wo.createdBy !== me.userId;
}

/**
 * กำหนดส่งของ PR/PO (ขั้นรอเริ่มซื้อ/กำลังซื้อ) — กติกาเดียวกับใบงาน (ผู้ใช้ 13/12/2569 "เทียบจุดต่อจุดแล้วทำให้เหมือนกัน")
 * "คนเปิดใบ" = คนเปิด PR · Boss = ดูข้อมูลทั้งบริษัท หรือคนที่อนุมัติ PR ได้ (เดิมเป็นคนอนุมัติคำขอเลื่อนอยู่แล้ว)
 * แก้เองได้: Boss / คนเปิด PR — ยกเว้นเป็นผู้ซื้อ/ผู้รับของในใบที่คนอื่นเปิด ต้องขอเลื่อนเหมือนใบงาน
 * ขอเลื่อน: คนที่เกี่ยวกับใบที่แก้เองไม่ได้ · อนุมัติ: Boss / คนเปิด PR แต่ไม่ใช่คนขอเอง
 */
export function poDueAccess(
  me: { userId: string; viewAll: boolean; approver: boolean },
  po: { createdBy: string | null; memberIds: (string | null)[] }
): { canEdit: boolean; canRequest: boolean; canDecide: (requestedBy: string) => boolean } {
  const boss = me.viewAll || me.approver || po.createdBy === me.userId;
  const isMember = po.memberIds.includes(me.userId);
  const canEdit = boss && !mustRequestDueChange(me, po, isMember);
  const involved = isMember || po.createdBy === me.userId;
  return { canEdit, canRequest: involved && !canEdit, canDecide: (by) => boss && by !== me.userId };
}
