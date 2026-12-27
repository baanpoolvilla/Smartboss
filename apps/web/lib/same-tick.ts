/**
 * รวมการเรียกที่เกิดในจังหวะเดียวกัน (หลายส่วนของหน้า mount พร้อมกัน) ให้ยิงคำขอเดียว
 * เลยจังหวะนั้นแล้วเรียกใหม่ = ยิงใหม่เสมอ จึงไม่มีทางได้คำตอบของคำขอที่ส่งไปก่อนมีข้อมูลใหม่
 */
export function sameTick<A extends string | undefined>(run: (arg: A) => Promise<void>): (arg: A) => Promise<void> {
  const pending = new Map<A, Promise<void>>();
  return (arg) => {
    let job = pending.get(arg);
    if (!job) {
      job = run(arg);
      pending.set(arg, job);
      setTimeout(() => pending.delete(arg), 0);
    }
    return job;
  };
}
