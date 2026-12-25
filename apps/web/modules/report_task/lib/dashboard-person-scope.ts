/**
 * คนที่ไม่มีสิทธิ์เลือกคนอื่นในหน้าภาพรวมต้องถูกล็อกไว้ที่ตัวเอง
 * คืน id ที่ต้องบังคับตั้ง หรือ null = ไม่ต้องแตะตัวกรอง
 *
 * ต้องรอ directoryReady ก่อนเสมอ: ตอนเปิด/รีเฟรชหน้าตรง ๆ รายชื่อยังไม่มา ผู้บริหารจะดูเหมือน
 * ไม่มีสิทธิ์ แล้วตัวกรองถูกล็อกเป็นตัวเอง ("ไม่มีงานเลยกำหนด" ทั้งที่มี)
 */
export function forcedPersonId({
  directoryReady,
  canPickPerson,
  personId,
  viewerId,
}: {
  directoryReady: boolean;
  canPickPerson: boolean;
  personId: string;
  viewerId: string;
}): string | null {
  if (!directoryReady || canPickPerson || personId === viewerId) return null;
  return viewerId;
}
