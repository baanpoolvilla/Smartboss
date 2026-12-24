/**
 * จดเวลาที่ข้อมูลงานซ่อมของบริษัทถูกแก้ล่าสุด — ใช้เป็นส่วนหนึ่งของคีย์แคชตัวเลขแดชบอร์ด (TOR แถว 13, 150)
 * จดที่ชั้น Prisma จุดเดียว ⇒ ครอบทุกทางที่เขียน (หน้าเว็บ งานตั้งเวลา โมดูลเบิกจ่าย) ไม่ต้องสั่งล้างทีละที่
 * จำในโปรเซส (เว็บมีโปรเซสเดียว) · แก้ด้วย SQL ตรงหรือจากโปรเซสอื่น = เห็นช้าไม่เกินอายุแคช
 */
const MODELS = new Set(["WorkOrder", "Expense", "PurchaseOrder", "PmSchedule", "Property", "Asset"]);
const WRITES = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);

const g = globalThis as unknown as { __maintChanged?: { all: number; orgs: Map<string, number> } };
const state = () => (g.__maintChanged ??= { all: Date.now(), orgs: new Map() });
state(); // เริ่มนับตอนเว็บสตาร์ต ไม่ใช่ตอนมีคนเปิดแดชบอร์ดครั้งแรก

function orgOf(args: unknown): string | null {
  const a = (args ?? {}) as { where?: { orgId?: unknown }; data?: unknown; create?: { orgId?: unknown } };
  const data = (Array.isArray(a.data) ? a.data[0] : a.data) as { orgId?: unknown } | undefined;
  const id = a.where?.orgId ?? data?.orgId ?? a.create?.orgId;
  return typeof id === "string" ? id : null;
}

export function noteChange(model: string | undefined, operation: string, args: unknown): void {
  if (!model || !MODELS.has(model) || !WRITES.has(operation)) return;
  const s = state();
  const org = orgOf(args);
  // ไม่รู้ว่าเป็นของบริษัทไหน (แก้ด้วย id เดี่ยว) = ถือว่าเปลี่ยนทุกบริษัท
  if (org) s.orgs.set(org, Date.now());
  else {
    s.all = Date.now();
    s.orgs.clear();
  }
}

/** เวลา (ms) ที่แก้ล่าสุด · ยังไม่มีใครแก้ = เวลาที่โปรเซสเริ่ม */
export function maintChangedAt(orgId: string): number {
  const s = state();
  return Math.max(s.all, s.orgs.get(orgId) ?? 0);
}
