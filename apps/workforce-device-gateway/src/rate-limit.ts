/**
 * ตัวจำกัดอัตราของ gateway — เก็บในหน่วยความจำ (gateway มีโปรเซสเดียว)
 */

/** ต่อ IP ต่อวินาที — ขึ้นวินาทีใหม่ล้างทั้งชุด หน่วยความจำจึงไม่เกินจำนวน IP ที่ยิงมาในวินาทีเดียว */
export class IpLimiter {
  private second = -1;
  private readonly counts = new Map<string, number>();

  constructor(private readonly limit: number) {}

  hit(ip: string, nowMs: number): 'ok' | 'first-over' | 'over' {
    const second = Math.floor(nowMs / 1000);
    if (second !== this.second) {
      this.second = second;
      this.counts.clear();
    }
    const count = (this.counts.get(ip) ?? 0) + 1;
    this.counts.set(ip, count);
    if (count <= this.limit) return 'ok';
    // จด log ครั้งเดียวต่อวินาทีต่อ IP
    return count === this.limit + 1 ? 'first-over' : 'over';
  }

  get size(): number {
    return this.counts.size;
  }
}

/** ต่อเครื่องต่อนาที — รหัสเครื่องมาจากผู้เรียก จึงจำกัดจำนวนรหัสที่จำไว้ */
export class DeviceLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private nextSweepAt = 0;

  constructor(
    private readonly limit: number,
    private readonly maxDevices = 10_000,
  ) {}

  over(deviceId: string, now: number): boolean {
    if (now >= this.nextSweepAt) {
      this.nextSweepAt = now + 60_000;
      for (const [id, bucket] of this.buckets) if (now >= bucket.resetAt) this.buckets.delete(id);
    }

    const bucket = this.buckets.get(deviceId);
    if (bucket === undefined || now >= bucket.resetAt) {
      // เต็มด้วยรหัสมั่ว: ไม่จำเพิ่ม แต่ไม่บล็อก — เครื่องจริงต้องส่งต่อได้ และยังมีเพดานต่อ IP คุมอยู่
      if (bucket === undefined && this.buckets.size >= this.maxDevices) return false;
      this.buckets.set(deviceId, { count: 1, resetAt: now + 60_000 });
      return false;
    }

    bucket.count += 1;
    return bucket.count > this.limit;
  }

  get size(): number {
    return this.buckets.size;
  }
}
