/**
 * OT พนักงานเข้ารอบเงินเดือน + เวลาสแกน — เทสกับฐานข้อมูลในเครื่อง (T-2569-0262)
 * เรียกฟังก์ชันเดียวกับหน้าจอ · รอบจำลอง 26 ส.ค.–25 ก.ย. 2569 (งวดชื่อ 2031) · ข้อมูลที่สร้าง ลบทิ้งตอนจบ
 *
 * รันเฉพาะเมื่อสั่ง: set -a; . ../../.env; set +a; TENANT_GUARD=strict REQ_DB_TEST=1 npx vitest run modules/requests/lib/ot-payroll.db.test.ts
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const RUN = process.env.REQ_DB_TEST === "1";
const ORG = "a22927e8-2ff9-4e7a-b271-0cbb2eba56b6";
const TON = "00000000-0000-0000-0000-0000000000c2";
const TAG = `เทสOTรอบ-${Date.now()}`;
const ACTOR = { userId: "t-ceo", name: "เทสOTรอบ" };
const state = vi.hoisted(() => ({ session: null as unknown }));

vi.mock("@smartboss/auth", async (orig) => ({ ...(await orig<object>()), requireOrg: async () => state.session, getSession: async () => state.session }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/ceo-title", () => ({ ceoTitle: async () => "CEO" }));
vi.mock("./notify", () => ({ clearActionNotifications: async () => {}, notifyApprovers: async () => {}, notifyClear: async () => {}, notifyPayers: async () => {}, notifyPettySpendReviewers: async () => {}, notifyPettyTopupApprovers: async () => {}, notifyPettyTopupResult: async () => {}, notifyResult: async () => {} }));

/* eslint-disable @typescript-eslint/no-explicit-any */
describe.skipIf(!RUN)("OT เข้ารอบเงินเดือน (DB จริง)", () => {
  let prisma: any, A: typeof import("../actions"), R: typeof import("@/modules/salary/lib/run"), S: typeof import("@/modules/salary/lib/db"), L: typeof import("./hr-ot-link"), Scan: typeof import("./ot-scan"), Q: typeof import("./db");
  let settings: any;
  let seq = 0;
  let period = 0;
  const T0 = new Date();
  const scanIds: string[] = [];

  async function as(userId: string) {
    const u = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, id: userId }, select: { id: true, orgId: true, roles: { select: { role: { select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } } } } } });
    state.session = { userId: u.id, orgId: u.orgId, roles: u.roles.map((r: any) => r.role.code), permissions: [...new Set(u.roles.flatMap((r: any) => r.role.permissions.map((p: any) => p.permission.code)))] };
  }
  const sql = (q: string, ...a: unknown[]): Promise<any[]> => prisma.$queryRawUnsafe(q, ...a);
  const req = async (id: string) => (await sql("select status, net_amount::float n from requests.requests where id=$1", id))[0];
  const pays = (id: string) => sql("select amount::float a, method, payroll_period p from requests.payments where request_id=$1", id);
  /** ใบ OT ของพนักงาน 15,500 ที่อนุมัติแล้ว */
  async function slip(workDate: string, o: any = {}, approve = true): Promise<string> {
    await as("t-admin");
    const r: any = await A.createRequestAction({ kind: "ot", beneficiaryUserId: "t-ton", title: `${TAG} ${++seq}`, detail: "", workDate, otStart: "18:00", otEnd: "20:00", amount: 0, attachments: [], propertyId: null, workOrderId: null, lines: [], otRateId: "normal", ...o } as any);
    expect(r).toMatchObject({ ok: true });
    if (!approve) return r.id;
    await as("t-hr");
    expect(await A.decideRequestAction({ id: r.id, outcome: "approve", note: "" } as any)).toMatchObject({ ok: true });
    if ((await req(r.id)).status === "pending") { await as("t-ceo"); await A.decideRequestAction({ id: r.id, outcome: "approve", note: "" } as any); }
    expect((await req(r.id)).status).toBe("approved");
    return r.id;
  }
  const cancel = async (id: string): Promise<any> => A.cancelRequestAction({ id, reason: TAG } as any);
  /** รอบร่าง เหลือเฉพาะคนที่ทดสอบ — ไม่แตะใบของคนอื่นในเครื่อง */
  async function only(runId: string) {
    await S.withSalaryTenant(ORG, (tx) => tx.salaryRunLine.deleteMany({ where: { orgId: ORG, runId, employmentId: { not: TON } } }));
  }
  async function open(): Promise<string> {
    const id = randomUUID();
    const d = (x: string) => new Date(`${x}T00:00:00Z`);
    await S.withSalaryTenant(ORG, (tx) => tx.salaryRun.create({ data: { id, orgId: ORG, period: `2031-${String(++period).padStart(2, "0")}`, startsOn: d("2026-08-26"), endsOn: d("2026-09-25"), payDate: d("2026-09-30"), createdBy: ACTOR.userId, createdByName: ACTOR.name } }));
    await recompute(id);
    return id;
  }
  async function recompute(id: string) { await R.computeRun(ORG, id, ACTOR); await only(id); }
  async function line(runId: string): Promise<{ refs: { id: string; amount: number; pay?: number }[]; ot: any[]; net: number; gross: number }> {
    const l: any = await S.withSalaryTenant(ORG, (tx) => tx.salaryRunLine.findFirst({ where: { orgId: ORG, runId, employmentId: TON } }));
    return { refs: (l.info?.refs?.ot ?? []) as { id: string; amount: number; pay?: number }[], ot: (l.lines as any[]).filter((x) => x.source === "ot"), net: Number(l.net), gross: Number(l.gross) };
  }
  const approveRun = (id: string) => S.withSalaryTenant(ORG, (tx) => tx.salaryRun.update({ where: { id }, data: { status: "approved" } }));
  const mode = (otMode: string) => prisma.salarySettings.update({ where: { orgId: ORG }, data: { otMode } });
  async function owner(fn: (tx: any) => Promise<unknown>) {
    await prisma.$transaction(async (tx: any) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRaw`SELECT set_config('salary.org_id', ${ORG}, true)`;
      await tx.$executeRaw`SELECT set_config('workforce.tenant_id', ${ORG}, true)`;
      await fn(tx);
    });
  }
  async function cleanRequests() {
    const ids = (await sql("select id from requests.requests where org_id=$1 and (title like $2 or hr_overtime_request_id like $2 or (beneficiary_user_id='t-ton' and work_date between '2026-08-26' and '2026-09-25' and created_at >= $3))", ORG, `${TAG}%`, T0)).map((r) => r.id);
    for (const t of ["events", "payments"]) await prisma.$executeRawUnsafe(`delete from requests.${t} where request_id = any($1::text[])`, ids);
    await prisma.$executeRawUnsafe("delete from requests.requests where id = any($1::text[])", ids);
  }
  async function cleanRuns() {
    await owner(async (tx) => {
      const ids = (await tx.salaryRun.findMany({ where: { orgId: ORG, period: { gte: "2031-01" } }, select: { id: true } })).map((r: any) => r.id);
      await tx.salaryEvent.deleteMany({ where: { orgId: ORG, OR: [{ runId: { in: ids } }, { at: { gte: T0 }, byName: ACTOR.name }] } });
      await tx.salaryRunLine.deleteMany({ where: { orgId: ORG, runId: { in: ids } } });
      await tx.salaryRun.deleteMany({ where: { orgId: ORG, id: { in: ids } } });
    });
  }
  /** ผลลงเวลาที่คำนวณจากการสแกน */
  async function scan(day: string, inAt: string | null, outAt: string | null, schedOut: string | null = "17:00", nextDay = false) {
    const id = randomUUID();
    const at = (hm: string | null, plus = 0) => (hm ? new Date(new Date(`${day}T${hm}:00+07:00`).getTime() + plus * 86400000) : null);
    await owner((tx) => tx.$executeRawUnsafe(
      `INSERT INTO workforce.attendance_results (id, tenant_id, company_id, employment_id, work_date, scheduled_out_at, actual_in_at, actual_out_at, input_digest)
       SELECT $1::uuid, tenant_id, company_id, id, $3::date, $4::timestamptz, $5::timestamptz, $6::timestamptz, '\\x00'::bytea FROM workforce.employments WHERE id=$2::uuid`,
      id, TON, day, at(schedOut), at(inAt), at(outAt, nextDay ? 1 : 0)));
    scanIds.push(id);
  }
  const note = async (id: string) => { const v = (await Q.withRequestsTenant(ORG, (tx) => Q.loadRequests(tx, ORG, { id }, 1)))[0]!; return Scan.otScanNote(ORG, v); };

  beforeAll(async () => {
    ({ prisma } = await import("@smartboss/database"));
    A = await import("../actions"); R = await import("@/modules/salary/lib/run"); S = await import("@/modules/salary/lib/db"); L = await import("./hr-ot-link"); Scan = await import("./ot-scan"); Q = await import("./db");
    settings = await prisma.salarySettings.findUnique({ where: { orgId: ORG } });
    await cleanRuns();
    await prisma.salarySettings.update({ where: { orgId: ORG }, data: { diligenceEnabled: false, otMode: "hours" } });
  }, 60_000);
  afterAll(async () => {
    if (!prisma) return;
    await prisma.salarySettings.update({ where: { orgId: ORG }, data: { otMode: settings.otMode, diligenceEnabled: settings.diligenceEnabled } });
    await cleanRuns();
    await cleanRequests();
    await owner((tx) => tx.$executeRawUnsafe("DELETE FROM workforce.attendance_results WHERE id = ANY($1::uuid[])", scanIds));
  }, 60_000);

  it("1. ใบอนุมัติแล้วเข้ารอบ 193.75 · ใบรออนุมัติ/ไม่อนุมัติ/ยกเลิก/นอกงวด ไม่เข้า", async () => {
    const a = await slip("2026-09-01");
    await slip("2026-09-02", {}, false);
    const rej = await slip("2026-09-03", {}, false); await as("t-hr"); await A.decideRequestAction({ id: rej, outcome: "reject", note: "เทส" } as any);
    const can = await slip("2026-09-04"); await as("t-hr"); expect(await cancel(can)).toMatchObject({ ok: true });
    await slip("2026-09-28"); // หลังวันตัดรอบ
    const l = await line(await open());
    expect(l.refs.map((r) => r.id)).toEqual([a]);
    expect(l.ot.reduce((n, x) => n + x.amount, 0)).toBe(193.75);
    const before = l.gross; const run = (await sql("select id from salary.runs where period='2031-01'"))[0].id;
    // 2. ใบใหม่หลังคำนวณ เข้าเมื่อดึงข้อมูลใหม่
    const b = await slip("2026-09-05"); await recompute(run);
    const l2 = await line(run); expect(new Set(l2.refs.map((r) => r.id))).toEqual(new Set([a, b])); expect(Math.round((l2.gross - before) * 100) / 100).toBe(193.75);
  }, 120_000);
  it("2. บันทึกจ่าย ปิดใบเป็นจ่ายแล้ว ยอดและงวดตรง ใบอื่นไม่ถูกแตะ", async () => {
    const run = (await sql("select id from salary.runs where period='2031-01'"))[0].id;
    const refs: { id: string }[] = (await line(run)).refs; await approveRun(run);
    await R.markPaid(ORG, ACTOR, run, "2026-09-30");
    for (const r of refs) { expect((await req(r.id)).status).toBe("paid"); expect(await pays(r.id)).toEqual([{ a: 193.75, method: "payroll", p: "2031-01" }]); }
    await expect(R.markPaid(ORG, ACTOR, run, "2026-09-30")).rejects.toThrow();
    const st = await sql("select status, count(*)::int c from requests.requests where title like $1 group by 1 order by 1", `${TAG}%`);
    expect(Object.fromEntries(st.map((x: any) => [x.status, x.c]))).toEqual({ approved: 1, cancelled: 1, paid: 2, pending: 1, rejected: 1 });
  }, 120_000);
  it("3. งวดถัดไปไม่ดึงใบที่จ่ายแล้วซ้ำ", async () => { expect((await line(await open())).refs).toEqual([]); await cleanRuns(); }, 60_000);
  it("4. ยกเลิกใบหลังคำนวณ → บันทึกจ่ายไม่ผ่าน ไม่มีใบไหนถูกจ่าย", async () => {
    const a = await slip("2026-09-07"), b = await slip("2026-09-08"); const run = await open(); await approveRun(run);
    await as("t-hr"); expect(await cancel(a)).toMatchObject({ ok: true });
    await expect(R.markPaid(ORG, ACTOR, run, "2026-09-30")).rejects.toThrow("เปลี่ยนหลังอนุมัติ");
    expect((await req(b)).status).toBe("approved"); expect(await pays(b)).toEqual([]);
    await as("t-hr"); await cancel(b); await cleanRuns();
  }, 60_000);
  it("5. จ่ายใบไปทางอื่นหลังคำนวณ → บันทึกจ่ายไม่ผ่าน ไม่จ่ายซ้ำ", async () => {
    const a = await slip("2026-09-09"); const run = await open(); await approveRun(run);
    await as("t-hr"); const p: any = await A.markPayrollAction({ period: "2026-09", payIds: [a], deductIds: [] });
    if (p.error) { await sql("update requests.requests set status='paid' where id=$1 returning id", a); }
    await expect(R.markPaid(ORG, ACTOR, run, "2026-09-30")).rejects.toThrow("เปลี่ยนหลังอนุมัติ");
    expect((await pays(a)).length).toBeLessThanOrEqual(1); await cleanRuns();
  }, 60_000);
  it("6. กดบันทึกจ่ายพร้อมกันสองครั้ง จ่ายครั้งเดียว", async () => {
    const a = await slip("2026-09-10"); const run = await open(); await approveRun(run);
    const rs = await Promise.allSettled([R.markPaid(ORG, ACTOR, run, "2026-09-30"), R.markPaid(ORG, ACTOR, run, "2026-09-30")]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1); expect(await pays(a)).toHaveLength(1); await cleanRuns();
  }, 60_000);
  it.each([0, 1, 2, 3, 4, 5])("7. ยกเลิกใบพร้อมบันทึกจ่าย ได้ผลเดียวที่ตรงกัน (รอบ %s)", async (i) => {
    const a = await slip(`2026-09-1${i + 1}`); const run = await open(); await approveRun(run); await as("t-hr");
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const [m, c] = await Promise.allSettled([R.markPaid(ORG, ACTOR, run, "2026-09-30"), wait(i * 4).then(() => cancel(a))]);
    const cancelled = c.status === "fulfilled" && (c.value as any).ok === true;
    const paid = m.status === "fulfilled";
    expect([paid, cancelled]).not.toEqual([true, true]);
    const s = (await req(a)).status, n = (await pays(a)).length;
    expect(paid ? [s, n] : [s, n]).toEqual(paid ? ["paid", 1] : [cancelled ? "cancelled" : "approved", 0]);
    if (s === "approved") await cancel(a);
    await cleanRuns();
  }, 60_000);
  it("7. ยกเลิกใบค้างอยู่กลางทางตอนกดบันทึกจ่าย → บันทึกจ่ายต้องไม่ผ่าน", async () => {
    const a = await slip("2026-09-16", { otStart: "05:00", otEnd: "06:00" }); const run = await open(); await approveRun(run);
    let m!: Promise<PromiseSettledResult<unknown>[]>;
    await prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`req-pay:${a}`}))`;
      m = Promise.allSettled([R.markPaid(ORG, ACTOR, run, "2026-09-30")]);
      await new Promise((r) => setTimeout(r, 600));
      await tx.$executeRawUnsafe("update requests.requests set status='cancelled' where id=$1", a);
    });
    expect((await m)[0]!.status).toBe("rejected"); expect((await req(a)).status).toBe("cancelled"); expect(await pays(a)).toEqual([]);
    await cleanRuns();
  }, 60_000);
  it("8. ยกเลิกใบที่จ่ายรวมเงินเดือนแล้ว ไม่ได้", async () => {
    const a = await slip("2026-09-17"); const run = await open(); await approveRun(run); await R.markPaid(ORG, ACTOR, run, "2026-09-30");
    await as("t-hr"); expect((await cancel(a)).error).toBeTruthy(); expect((await req(a)).status).toBe("paid"); await cleanRuns();
  }, 60_000);
  it("9. นับเป็นวัน: 15,500 ÷ 30 ปัดขึ้น = 517 · วันเดียวกันสองใบจ่ายวันเดียว", async () => {
    await mode("days");
    const a = await slip("2026-09-18"), b = await slip("2026-09-18", { otStart: "21:00", otEnd: "22:00" }), c = await slip("2026-09-19");
    const run = await open(); const l = await line(run);
    expect(l.ot.reduce((n, x) => n + x.amount, 0)).toBe(1034);
    await approveRun(run); await R.markPaid(ORG, ACTOR, run, "2026-09-30");
    const sum = (await Promise.all([a, b, c].map(pays))).flat().reduce((n: number, p: any) => n + p.a, 0);
    expect(sum).toBe(1034); for (const id of [a, b, c]) expect((await req(id)).status).toBe("paid");
    await cleanRuns(); await mode("hours");
  }, 90_000);
  it("10. ไม่จ่ายงวดนี้ → ใบยังค้าง งวดหน้าดึงได้", async () => {
    const a = await slip("2026-09-20"); const run = await open();
    await R.setExcluded(ORG, ACTOR, run, TON, true, "เทส");
    await S.withSalaryTenant(ORG, (tx) => tx.salaryRunLine.deleteMany({ where: { orgId: ORG, runId: run } })); await approveRun(run);
    await R.markPaid(ORG, ACTOR, run, "2026-09-30"); expect((await req(a)).status).toBe("approved");
    expect((await line(await open())).refs.map((r) => r.id)).toEqual([a]); await as("t-hr"); await cancel(a); await cleanRuns();
  }, 60_000);

  describe("เวลาสแกน", () => {
    it("11. HR อนุมัติ 60 นาทีหลังเลิกกะ → ใบ 17:00–18:00 ยอด 96.88 แล้วเข้ารอบ", async () => {
      await scan("2026-09-21", "08:00", "19:00"); await as("t-ceo");
      const r: any = await L.createOtFromHrApproval(state.session as any, { overtimeRequestId: `${TAG}-a`, employmentId: TON, workDate: "2026-09-21", category: "WORKDAY", approvedMinutes: 60 });
      expect(r.created).toHaveLength(1);
      const x = (await sql("select id, ot_start s, ot_end e, net_amount::float n, status from requests.requests where hr_overtime_request_id=$1", `${TAG}-a`))[0];
      expect(x).toMatchObject({ s: "17:00", e: "18:00", status: "approved" }); expect(x.n).toBeCloseTo(96.88, 1);
      const l = await line(await open()); expect(l.refs.map((y) => y.id)).toEqual([x.id]); expect(l.refs[0]!.amount).toBe(x.n); await cleanRuns();
      const again: any = await L.createOtFromHrApproval(state.session as any, { overtimeRequestId: `${TAG}-a`, employmentId: TON, workDate: "2026-09-21", category: "WORKDAY", approvedMinutes: 60 });
      expect(again.skipped).toBeTruthy();
    }, 60_000);
    it("12. แอดมินลงใบช่วงเดียวกันไว้ก่อน → สแกนไม่สร้างใบซ้ำ", async () => {
      await scan("2026-09-22", "08:00", "19:00"); await slip("2026-09-22", { otStart: "17:30", otEnd: "18:30" }); await as("t-ceo");
      const r: any = await L.createOtFromHrApproval(state.session as any, { overtimeRequestId: `${TAG}-b`, employmentId: TON, workDate: "2026-09-22", category: "WORKDAY", approvedMinutes: 60 });
      expect(r.skipped).toMatch("เวลาทับ");
    }, 60_000);
    it.each([
      ["ครอบพอดี", "08:00", "20:00", false, "18:00", "20:00", "ok"],
      ["ออกก่อนจบ OT", "08:00", "19:00", false, "18:00", "20:00", "warn"],
      ["ออกหลังเที่ยงคืน", "08:00", "01:00", true, "18:00", "20:00", "ok"],
      ["OT ข้ามคืน สแกนครอบ", "08:00", "02:10", true, "22:00", "02:00", "ok"],
      ["OT ข้ามคืน ออกแค่ 19:00", "08:00", "19:00", false, "18:00", "02:00", "warn"],
      ["มาหลังเริ่ม OT", "07:30", "17:00", false, "05:00", "08:00", "warn"],
      ["ไม่สแกนออก", "08:00", null, false, "18:00", "20:00", "warn"],
    ])("13. เทียบสแกน: %s", async (_n, i, o, nd, s, e, want) => {
      await owner((tx) => tx.$executeRawUnsafe("DELETE FROM workforce.attendance_results WHERE id = ANY($1::uuid[])", scanIds));
      await scan("2026-09-23", i as string, o as string | null, "17:00", nd as boolean);
      const id = await slip("2026-09-23", { otStart: s, otEnd: e }, false);
      const n = await note(id); await as("t-admin"); await cancel(id);
      expect(n?.tone, n?.text).toBe(want);
    }, 60_000);
    it("14. ไม่มีสแกนเลย → เตือน ไม่บอกว่าผ่าน", async () => { const id = await slip("2026-09-24", {}, false); expect((await note(id))?.tone).toBe("warn"); }, 60_000);
  });
});
