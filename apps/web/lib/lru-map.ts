/**
 * Map ที่มีเพดาน — เกินแล้วทิ้งตัวที่ไม่ได้ใช้นานสุด
 * แคชรายบริษัทในโปรเซสเว็บต้องมีเพดาน: ทดสอบ 10,001 บริษัท (24/12/2569) เว็บล่มเพราะหน่วยความจำเต็มใน ~20 นาที
 * บริษัทน้อยกว่าเพดาน = เหมือน Map ธรรมดาทุกอย่าง
 */
export class LruMap<K, V> extends Map<K, V> {
  constructor(private readonly max: number) {
    super();
  }

  override get(key: K): V | undefined {
    if (!super.has(key)) return undefined;
    const value = super.get(key) as V;
    super.delete(key);
    super.set(key, value);
    return value;
  }

  override set(key: K, value: V): this {
    super.delete(key);
    super.set(key, value);
    while (this.size > this.max) super.delete(this.keys().next().value as K);
    return this;
  }
}
