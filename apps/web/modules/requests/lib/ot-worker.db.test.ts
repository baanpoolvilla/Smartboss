/**
 * OT พนักงาน + OT คนงานรายวัน — เทสกับฐานข้อมูลในเครื่อง เรียก action เดียวกับหน้าจอ (T-2569-0262)
 * ใช้วันที่ ก.ย. 2569 · ใบ/OT/แก้เวลาที่สร้าง ลบทิ้งตอนจบ · ไม่ส่งแจ้งเตือน
 *
 * รันเฉพาะเมื่อสั่ง: set -a; . ../../.env; set +a; TENANT_GUARD=strict REQ_DB_TEST=1 npx vitest run modules/requests/lib/ot-worker.db.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const RUN = process.env.REQ_DB_TEST === "1";
const ORG = "a22927e8-2ff9-4e7a-b271-0cbb2eba56b6";
const EMP = "00000000-0000-0000-0000-0000000000e1"; // ม่อง ค่าแรง 400/วัน ×1.5
const TAG = `เทสOT-${Date.now()}`;
const state = vi.hoisted(() => ({ session: null as unknown }));

vi.mock("@smartboss/auth", async (orig) => ({ ...(await orig<object>()), requireOrg: async () => state.session, getSession: async () => state.session }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/ceo-title", () => ({ ceoTitle: async () => "CEO" }));
vi.mock("./notify", () => ({ clearActionNotifications: async () => {}, notifyApprovers: async () => {}, notifyClear: async () => {}, notifyPayers: async () => {}, notifyPettySpendReviewers: async () => {}, notifyPettyTopupApprovers: async () => {}, notifyPettyTopupResult: async () => {}, notifyResult: async () => {} }));

/* eslint-disable @typescript-eslint/no-explicit-any */
describe.skipIf(!RUN)("OT พนักงาน + คนงาน (DB จริง)", () => {
  let prisma: any, A: typeof import("../actions"), W: typeof import("@/modules/daily_worker/actions"), D: typeof import("@/modules/daily_worker/lib/data"), L: typeof import("./hr-ot-link");
  let otBefore: any;
  let seq = 0;

  async function as(userId: string) {
    const u = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, id: userId }, select: { id: true, orgId: true, roles: { select: { role: { select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } } } } } });
    state.session = { userId: u.id, orgId: u.orgId, roles: u.roles.map((r: any) => r.role.code), permissions: [...new Set(u.roles.flatMap((r: any) => r.role.permissions.map((p: any) => p.permission.code)))] };
  }
  const title = () => `${TAG} ${++seq}`;
  const base = (o: any = {}) => ({ kind: "ot", beneficiaryUserId: "t-worker", title: title(), detail: "", workDate: "2026-09-07", otStart: "17:00", otEnd: "19:00", amount: 0, attachments: [], propertyId: null, workOrderId: null, lines: [], ...o });
  const create = async (o: any = {}, who = "t-caretaker"): Promise<any> => { await as(who); return A.createRequestAction(base(o)); };
  const decide = async (id: string, outcome: "approve" | "reject" = "approve", who = "t-hr"): Promise<any> => { await as(who); return A.decideRequestAction({ id, outcome, note: outcome === "reject" ? "เทส" : "" }); };
  const row = async (id: string) => (await prisma.$queryRawUnsafe("select *, net_amount::float n, ot_percent::float pct from requests.requests where id=$1", id))[0];
  const entries = async (date?: string) => (await D.readOt(ORG)).list.filter((o) => o.employmentId === EMP && (!date || o.date === date));
  const came = async (date: string, inAt = "08:00", outAt = "19:00") => { await as("t-hr"); return W.setTimeEditAction({ employmentId: EMP, date, inAt, outAt, reason: TAG }); };
  const dayPay = async (date: string) => (await D.loadMonth(ORG, date.slice(0, 7))).workers.find((w) => w.employmentId === EMP)?.cells[Number(date.slice(8))];
  let rates: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import("@smartboss/database"));
    A = await import("../actions"); W = await import("@/modules/daily_worker/actions"); D = await import("@/modules/daily_worker/lib/data"); L = await import("./hr-ot-link");
    otBefore = (await prisma.reportTaskStore.findFirst({ where: { orgId: ORG, key: "daily-worker-ot" } }))?.data;
    rates = (await prisma.$queryRawUnsafe("select id from daily_worker.pay_rates where org_id=$1", ORG)).map((r: any) => r.id);
    for (const d of ["07", "08", "09", "10", "11", "14", "15", "16", "17", "18", "21", "22", "23"]) expect(await came(`2026-09-${d}`)).toMatchObject({ ok: true });
  }, 60000);
  afterAll(async () => {
    const ids = (await prisma.$queryRawUnsafe("select id from requests.requests where org_id=$1 and (title like $2 or hr_overtime_request_id like $3)", ORG, `${TAG}%`, `${TAG}%`)).map((r: any) => r.id);
    for (const t of ["events", "payments"]) await prisma.$executeRawUnsafe(`delete from requests.${t} where request_id = any($1::text[])`, ids);
    await prisma.$executeRawUnsafe("delete from requests.requests where id = any($1::text[])", ids);
    await prisma.$executeRawUnsafe("delete from daily_worker.time_edits where org_id=$1 and reason=$2", ORG, TAG);
    await prisma.$executeRawUnsafe("delete from daily_worker.pay_rates where org_id=$1 and not (id = any($2::text[]))", ORG, rates);
    if (otBefore) await prisma.reportTaskStore.updateMany({ where: { orgId: ORG, key: "daily-worker-ot" }, data: { data: otBefore, version: { increment: 1 } } });
  }, 60000);
  beforeEach(async () => { await as("t-hr"); });

  describe("คนงาน: ยื่น", () => {
    it("2 ชม. ×1.5 = 150 · รอ HR", async () => { const r = await create(); expect(r).toMatchObject({ ok: true }); expect(await row(r.id)).toMatchObject({ n: 150, pct: 150, status: "pending", approver_level: "hr" }); });
    it("เลือก ×2 = 200", async () => { const r = await create({ workDate: "2026-09-08", workerOtPercent: 200 }); expect((await row(r.id)).n).toBe(200); });
    it.each([[50], [600]])("อัตรา %s ไม่รับ", async (p) => expect((await create({ workDate: "2026-09-10", workerOtPercent: p })).error).toMatch("×1 ถึง ×5"));
    it("เวลาทับใบเดิม ไม่รับ", async () => expect((await create({ otStart: "18:00", otEnd: "20:00" })).error).toMatch("เวลาทับ"));
    it("วันที่ไม่ได้สแกน ลงได้ อนุมัติแล้วได้แต่ค่า OT · ยกเลิกแล้วหาย", async () => {
      const r = await create({ workDate: "2026-09-25" }); expect(r).toMatchObject({ ok: true });
      expect(await decide(r.id)).toMatchObject({ ok: true });
      expect((await dayPay("2026-09-25"))?.pay).toEqual({ wage: 0, deduct: 0, ot: 150, total: 150 });
      await as("t-hr"); expect(await A.cancelRequestAction({ id: r.id, reason: "เทส" })).toMatchObject({ ok: true });
      expect((await dayPay("2026-09-25"))?.pay).toBeUndefined();
    });
    it("วันในอนาคต ไม่รับ", async () => expect((await create({ workDate: "2099-01-01" })).error).toBeTruthy());
    it("ยาวเกิน 16 ชม. ไม่รับ", async () => expect((await create({ workDate: "2026-09-10", otStart: "01:00", otEnd: "18:00" })).error).toMatch("16"));
    it("ข้ามเที่ยงคืน 22:00–02:00 = 4 ชม. 300 บาท", async () => { const r = await create({ workDate: "2026-09-23", otStart: "22:00", otEnd: "02:00" }); expect(await row(r.id)).toMatchObject({ ot_minutes: 240, n: 300 }); });
    it("ต่อเวลาวันถัดไปที่ทับช่วงข้ามคืน ไม่รับ", async () => { await came("2026-09-24"); const r = await create({ workDate: "2026-09-24", otStart: "01:00", otEnd: "03:00" }); expect(r.error ?? "รับไป").toMatch("เวลาทับ"); });
    it("ข้ามคืน 22:00–02:00 กับ 00:30–01:30 ลงเป็นวันงานเดียวกัน = ทับ (กติกาเดิม)", async () => { const r = await create({ workDate: "2026-09-23", otStart: "00:30", otEnd: "01:30" }); expect(r.error).toMatch("เวลาทับ"); });
    it.each([["", ""], ["25:00", "26:00"], ["17:00", ""]])("เวลาเสีย %s–%s ไม่รับ", async (a, b) => expect((await create({ workDate: "2026-09-10", otStart: a, otEnd: b })).error).toBeTruthy());
    it("เวลาเริ่ม = เวลาเลิก ไม่รับ", async () => expect((await create({ workDate: "2026-09-10", otStart: "17:00", otEnd: "17:00" })).error).toBeTruthy());
    it("ช่างไม่มีสิทธิ์ลง OT", async () => expect((await create({ workDate: "2026-09-10" }, "t-ton")).error).toMatch("สิทธิ์"));
    it("คนงานเข้าไม่ได้", async () => expect((await create({ workDate: "2026-09-10" }, "t-worker")).error).toMatch("สิทธิ์"));
    it("กดส่งพร้อมกันสองครั้ง ได้ใบเดียว", async () => {
      await as("t-caretaker");
      const x = base({ workDate: "2026-09-21" });
      const rs: any[] = await Promise.all([A.createRequestAction(x as any), A.createRequestAction({ ...x } as any)]);
      expect(rs.filter((r) => r.ok).length).toBe(1);
    });
  });

  describe("คนงาน: อนุมัติ → บัญชีค่าแรง", () => {
    it("อนุมัติ ×1.5 → บัญชี 150 · กดซ้ำไม่ได้ · ใบที่สองวันเดียวกันไม่ผ่าน", async () => {
      const r = await create({ workDate: "2026-09-09" });
      expect(await decide(r.id)).toMatchObject({ ok: true });
      expect((await row(r.id)).status).toBe("paid");
      expect((await dayPay("2026-09-09"))?.pay).toMatchObject({ ot: 150 });
      expect((await decide(r.id)).error).toMatch("ตัดสินไปแล้ว");
      expect((await create({ workDate: "2026-09-09", otStart: "20:00", otEnd: "21:00" })).error).toMatch("มี OT วันนี้");
    });
    it("×3 → บัญชี 300 · ยกเลิก → บัญชีหาย", async () => {
      const r = await create({ workDate: "2026-09-10", workerOtPercent: 300 });
      await decide(r.id); expect((await dayPay("2026-09-10"))?.pay?.ot).toBe(300);
      await as("t-hr"); expect(await A.cancelRequestAction({ id: r.id, reason: "เทส" })).toMatchObject({ ok: true });
      expect((await entries("2026-09-10")).length).toBe(0); expect((await dayPay("2026-09-10"))?.pay?.ot).toBe(0);
    });
    it("ไม่อนุมัติ → ไม่เข้าบัญชี ลงใหม่ได้", async () => {
      const r = await create({ workDate: "2026-09-11" }); expect(await decide(r.id, "reject")).toMatchObject({ ok: true });
      expect((await entries("2026-09-11")).length).toBe(0);
      expect(await create({ workDate: "2026-09-11" })).toMatchObject({ ok: true });
    });
    it("HR ลงเอง → อนุมัติเองไม่ได้ ต้อง CEO", async () => {
      const r = await create({ workDate: "2026-09-14" }, "t-hr"); expect((await row(r.id)).approver_level).toBe("ceo");
      expect((await decide(r.id)).error).toBeTruthy(); expect((await decide(r.id, "approve", "t-caretaker")).error).toBeTruthy();
      expect(await decide(r.id, "approve", "t-ceo")).toMatchObject({ ok: true });
    });
    it("HR กรอกยอดเอง 333 → บัญชี 333", async () => {
      const r = await create({ workDate: "2026-09-15" }); await as("t-hr");
      expect(await A.setWorkerOtAmountAction({ id: r.id, mode: "manual", value: 333 })).toMatchObject({ ok: true });
      await decide(r.id); expect((await dayPay("2026-09-15"))?.pay?.ot).toBe(333);
    });
    it("หาร 10 ชม. → บัญชี 120", async () => {
      const r = await create({ workDate: "2026-09-16" }); await as("t-hr");
      await A.setWorkerOtAmountAction({ id: r.id, mode: "system", dayHours: 10 }); await decide(r.id);
      expect((await dayPay("2026-09-16"))?.pay?.ot).toBe(120);
    });
    it("ยอดติดลบ/ศูนย์/ไม่ใช่ตัวเลข ไม่รับ", async () => {
      const r = await create({ workDate: "2026-09-17" }); await as("t-hr");
      for (const v of [0, -5, NaN, 200000]) expect((await A.setWorkerOtAmountAction({ id: r.id, mode: "manual", value: v }) as any).error).toBeTruthy();
    });
    it("กดอนุมัติพร้อมกันสองคน เข้าบัญชีครั้งเดียว", async () => {
      const r = await create({ workDate: "2026-09-18" }); await as("t-ceo");
      const rs: any[] = await Promise.all([A.decideRequestAction({ id: r.id, outcome: "approve", note: "" }), A.decideRequestAction({ id: r.id, outcome: "approve", note: "" })]);
      expect(rs.filter((x) => x.ok).length).toBe(1); expect((await entries("2026-09-18")).length).toBe(1);
    });
    it("อนุมัติพร้อมยกเลิก: ใบยกเลิกแล้วต้องไม่มีค่า OT ค้างในบัญชี", async () => {
      let bad = 0;
      for (let i = 0; i < 8; i++) {
        const r = await create({ workDate: "2026-09-22" }); if (!r.ok) throw new Error(r.error); await as("t-hr");
        await Promise.all([A.decideRequestAction({ id: r.id, outcome: "approve", note: "" }), new Promise((z) => setTimeout(z, i * 8)).then(() => A.cancelRequestAction({ id: r.id, reason: "เทส" }))]);
        const s = (await row(r.id)).status, n = (await entries("2026-09-22")).length;
        if ((s === "cancelled" && n > 0) || (s === "paid" && n !== 1)) bad++;
        if (s !== "cancelled") await A.cancelRequestAction({ id: r.id, reason: "เทส" });
        const { list } = await D.readOt(ORG); if (list.some((o) => o.employmentId === EMP && o.date === "2026-09-22")) await W.deleteOtAction({ employmentId: EMP, date: "2026-09-22" });
      }
      expect(bad).toBe(0);
    }, 60000);
    it("หน้าคนงานลง OT ทับใบที่อนุมัติแล้ว ไม่ได้", async () => {
      await as("t-caretaker"); const r: any = await W.saveOtAction({ employmentIds: [EMP], date: "2026-09-15", start: "17:00", end: "23:00", note: "" });
      expect(r.error ?? "ลงทับได้").toMatch("REQ-"); expect((await dayPay("2026-09-15"))?.pay?.ot).toBe(333);
    });
    it("หน้าคนงานลบ OT ของใบที่อนุมัติแล้ว ไม่ได้ (ต้องยกเลิกใบ)", async () => {
      await as("t-caretaker"); const r: any = await W.deleteOtAction({ employmentId: EMP, date: "2026-09-16" });
      expect(r.error ?? "ลบได้").toMatch("REQ-"); expect((await entries("2026-09-16")).length).toBe(1);
    });
    it("หน้าคนงานลง OT เอง (ไม่มีใบ) ยังแก้/ลบได้เหมือนเดิม", async () => {
      await as("t-caretaker"); expect(await W.saveOtAction({ employmentIds: [EMP], date: "2026-09-24", start: "17:00", end: "18:00", note: "" })).toMatchObject({ ok: true });
      expect(await W.saveOtAction({ employmentIds: [EMP], date: "2026-09-24", start: "17:00", end: "19:00", note: "" })).toMatchObject({ ok: true });
      expect(await W.deleteOtAction({ employmentId: EMP, date: "2026-09-24" })).toMatchObject({ ok: true });
    });
  });

  describe("ชื่อที่ยังไม่มีในระบบ", () => {
    it("ยื่น → HR ใส่ค่าแรง 400 → 150 → อนุมัติ = รอจ่าย ไม่เข้าบัญชี", async () => {
      await as("t-caretaker"); const g: any = await A.createOtGroupAction(base({ beneficiaryUserId: null }) as any, [], ["สมมติ ก"]); expect(g.ok).toBe(true); const id = g.ids[0];
      expect((await decide(id)).error).toBeTruthy(); await as("t-hr");
      expect(await A.setUnlinkedOtAmountAction({ id, mode: "daily", value: 400 })).toMatchObject({ ok: true }); expect((await row(id)).n).toBe(150);
      expect(await decide(id)).toMatchObject({ ok: true }); expect((await row(id)).status).toBe("approved");
    });
    it("ผูกชื่อ → คิดจากค่าแรงจริง เก็บอัตราที่เลือก", async () => {
      await as("t-caretaker"); const g: any = await A.createOtGroupAction(base({ beneficiaryUserId: null, workDate: "2026-09-21", otStart: "20:00", otEnd: "22:00", workerOtPercent: 300 }) as any, [], ["สมมติ ข"]);
      expect(await A.linkOtWorkerAction({ id: g.ids[0], userId: "t-worker" })).toMatchObject({ ok: true }); expect((await row(g.ids[0])).n).toBe(300);
      expect((await A.linkOtWorkerAction({ id: g.ids[0], userId: "t-worker" }) as any).error).toBeTruthy();
    });
    it("ผูกกับพนักงานรายเดือนไม่ได้", async () => {
      await as("t-caretaker"); const g: any = await A.createOtGroupAction(base({ beneficiaryUserId: null }) as any, [], ["สมมติ ค"]);
      expect((await A.linkOtWorkerAction({ id: g.ids[0], userId: "t-ton" }) as any).error).toBeTruthy();
    });
    it("กลุ่ม: ติดคนเดียว ไม่สร้างสักใบ", async () => {
      await as("t-caretaker"); const t = title(); const g: any = await A.createOtGroupAction(base({ title: t, workDate: "2026-09-09" }) as any, ["t-ton", "t-worker"], ["สมมติ ง"]);
      expect(g.error).toMatch("ม่อง"); expect(await prisma.$queryRawUnsafe("select 1 from requests.requests where title=$1", t)).toHaveLength(0);
    });
  });

  describe("พนักงานรายเดือน", () => {
    const staff = (o: any = {}) => ({ beneficiaryUserId: "t-ton", otRateId: "normal", workDate: "2026-09-07", ...o });
    it("ยอด = เงินเดือน ÷ 30 ÷ 8 × 150% × 2", async () => { const r = await create(staff(), "t-admin"); const x = await row(r.id); if (Number(x.ot_base) > 0) expect(x.n).toBeCloseTo((Number(x.ot_base) / 240) * 1.5 * 2, 1); else expect(x.n).toBe(0); console.log("staff base", x.ot_base, x.n); });
    it("ลงให้ตัวเองไม่ได้", async () => expect((await create(staff({ beneficiaryUserId: "t-caretaker" }))).error).toMatch("ตัวเอง"));
    it("อนุมัติ = รอจ่าย/เข้ารอบเงินเดือน ไม่เข้าบัญชีคนงาน · ยกเลิกได้โดย HR ไม่ใช่คนยื่น", async () => {
      const r = await create(staff({ workDate: "2026-09-08" }), "t-admin"); if ((await row(r.id)).n <= 0) { await as("t-ceo"); await A.setUnlinkedOtAmountAction({ id: r.id, mode: "manual", value: 200 }); }
      expect(await decide(r.id)).toMatchObject({ ok: true }); expect((await row(r.id)).status).toBe("approved");
      await as("t-admin"); expect((await A.cancelRequestAction({ id: r.id, reason: "x" }) as any).error).toBeTruthy();
      await as("t-hr"); expect(await A.cancelRequestAction({ id: r.id, reason: "x" })).toMatchObject({ ok: true });
    });
    it.each([["", ""], ["99:99", "18:00"]])("เวลาเสีย %s–%s ไม่รับ", async (a, b) => expect((await create(staff({ workDate: "2026-09-10", otStart: a, otEnd: b }), "t-admin")).error).toBeTruthy());
    it("เวลาทับ ไม่รับ", async () => expect((await create(staff({ otStart: "18:30", otEnd: "20:00" }), "t-admin")).error).toMatch("เวลาทับ"));
    it("OT ของ HR → ต้อง CEO", async () => { const r = await create(staff({ beneficiaryUserId: "t-hr", workDate: "2026-09-09" }), "t-admin"); expect((await row(r.id)).approver_level).toBe("ceo"); });
    it("แก้ใบ: คนอื่นแก้ไม่ได้ · คนยื่นแก้เวลาแล้วยอดเปลี่ยน", async () => {
      const r = await create({ workDate: "2026-09-08", otStart: "05:00", otEnd: "06:00" }, "t-admin"); const i = base({ workDate: "2026-09-08", otStart: "04:00", otEnd: "06:00" });
      await as("t-caretaker"); expect((await A.updateRequestAction(r.id, i as any) as any).error).toBeTruthy();
      await as("t-admin"); expect(await A.updateRequestAction(r.id, i as any)).toMatchObject({ ok: true }); expect((await row(r.id)).n).toBe(150);
    });
    it("จาก HR อนุมัติเวลาสแกน: กดซ้ำไม่ได้ใบที่สอง", async () => {
      await as("t-ceo"); const i = { overtimeRequestId: `${TAG}-a`, employmentId: "x", workDate: "2026-09-17", category: "WORKDAY", approvedMinutes: 60 };
      const e: any = (await prisma.$queryRawUnsafe("select employment_id::text id, work_date::text d from workforce.attendance_results where is_current and actual_in_at is not null and employment_id<>$1::uuid order by work_date limit 1", EMP))[0];
      if (!e) { console.log("ไม่มีผลสแกนพนักงานให้ทดสอบ"); return; }
      const rs = await Promise.all([L.createOtFromHrApproval(state.session as any, { ...i, employmentId: e.id, workDate: e.d }), L.createOtFromHrApproval(state.session as any, { ...i, employmentId: e.id, workDate: e.d })]);
      console.log(JSON.stringify(rs)); expect(await prisma.$queryRawUnsafe("select 1 from requests.requests where hr_overtime_request_id=$1", `${TAG}-a`)).toHaveLength(rs.some((r: any) => r.created) ? 1 : 0);
    });
  });
});
