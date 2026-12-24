/**
 * กันหน่วยความจำรั่วจากคำขอที่จบแล้ว (วัด 24/12/2569: 10,000 บริษัท เว็บล้มใน 22 นาที)
 *
 * Next ยกเลิกงานค้างของทุกคำขอด้วย Error หนึ่งตัว V8 ยังไม่แปลง stack เป็นข้อความจนกว่าจะมีคนอ่าน ระหว่างนั้น Error
 * ถือ Immediate ที่เรียกมันไว้ → _idleNext/_idlePrev ชี้ Immediate ข้างเคียง → แต่ละตัวถือข้อมูลของคำขออื่น → Error ของคำขอนั้น …
 * คำขอที่จบไปแล้วจึงเกาะกันเป็นลูกโซ่ ใครถือไว้ตัวเดียวก็ค้างทั้งสาย (ในภาพหน่วยความจำ: 1,591 คำขอ ตัดเส้นนี้เหลือ 31)
 *
 * แก้: อ่าน stack ทันทีหลังยกเลิก V8 เก็บเป็นข้อความแล้วปล่อย Immediate · ผลของ abort() เหมือนเดิมทุกอย่าง
 */
const DONE = Symbol.for("smartboss.releaseAborted");

export function releaseAbortedRequests(): void {
  const proto = AbortController.prototype as AbortController & { [DONE]?: true };
  if (proto[DONE]) return;
  const abort = proto.abort;
  proto.abort = function (this: AbortController, ...args: [reason?: unknown]) {
    abort.apply(this, args);
    try {
      const reason: unknown = this.signal.reason;
      if (reason instanceof Error) void reason.stack;
    } catch {
      // อ่าน stack ไม่ได้ ไม่เกี่ยวกับการยกเลิก
    }
  };
  Object.defineProperty(proto, DONE, { value: true });
}
