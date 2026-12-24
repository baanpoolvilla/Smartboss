import { beforeEach, describe, expect, it, vi } from "vitest";

/** ลิงก์ผูก LINE (TOR แถว 17) — ฐานข้อมูลจำลองที่ตรวจเงื่อนไข where จริง จึงทดสอบการใช้ครั้งเดียว/ยิงพร้อมกันได้ */
type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  users: [] as Row[],
  invites: [] as Row[],
  tokens: [] as Row[],
  audits: [] as Row[],
  auth: {} as Record<string, Row | null>,
  people: [] as Row[],
  workforceDown: false,
  linkError: null as null | string,
  sessions: [] as string[],
  lineUser: "Lnew" as string | null,
}));

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "NOT") return !matches(row, cond as Row);
    const value = row[key];
    if (cond === null || typeof cond !== "object" || cond instanceof Date) return value === cond;
    const c = cond as { gt?: Date | number; lt?: number; not?: unknown };
    if ("not" in c) return value !== c.not;
    if ("gt" in c) return (value as Date) > (c.gt as Date);
    if ("lt" in c) return (value as number) < (c.lt as number);
    throw new Error(`unsupported condition ${key}`);
  });
}

function table(rows: () => Row[]) {
  // รอหนึ่งจังหวะก่อนอ่าน/เขียน ให้คำขอที่ยิงพร้อมกันสลับกันได้เหมือนของจริง · ตรวจเงื่อนไขกับเขียนอยู่ในจังหวะเดียวกัน
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return {
    findFirst: async ({ where }: { where: Row }) => {
      await tick();
      const row = rows().find((r) => matches(r, where));
      return row ? { ...row } : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      await tick();
      const hit = rows().filter((r) => matches(r, where));
      if (rows() === db.users && typeof data.lineUserId === "string" && hit.length && db.linkError) {
        throw Object.assign(new Error("unique"), { code: db.linkError });
      }
      for (const r of hit) {
        for (const [k, v] of Object.entries(data)) {
          r[k] = v && typeof v === "object" && "increment" in (v as Row) ? (r[k] as number) + ((v as { increment: number }).increment) : v;
        }
      }
      return { count: hit.length };
    },
    upsert: async ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
      const row = rows().find((r) => matches(r, where));
      if (row) Object.assign(row, update);
      else rows().push({ ...create });
      return create;
    },
  };
}

vi.mock("@smartboss/database", () => {
  const prisma = {
    user: table(() => db.users),
    lineInvite: table(() => db.invites),
    refreshToken: table(() => db.tokens),
    // transaction จำลอง: ล้มแล้วย้อนทุกตาราง · ทำทีละชุดเหมือนแถวถูกล็อก
    $transaction: (run: (tx: unknown) => Promise<unknown>) => {
      const next = queue.then(async () => {
        const before = [db.users, db.invites, db.tokens].map((t) => t.map((r) => ({ ...r })));
        try {
          return await run(prisma);
        } catch (error) {
          [db.users, db.invites, db.tokens].forEach((t, i) => t.forEach((r, j) => Object.assign(r, before[i]![j])));
          throw error;
        }
      });
      queue = next.catch(() => undefined);
      return next;
    },
  };
  let queue: Promise<unknown> = Promise.resolve();
  return { prisma };
});
vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: (_why: string, run: () => unknown) => run() }));
vi.mock("@smartboss/auth", () => ({
  audit: async (entry: Row) => void db.audits.push(entry),
  rateLimit: async () => ({ allowed: true }),
  loadAuthUser: async (id: string) => db.auth[id] ?? null,
}));
vi.mock("@/lib/audit-actor", () => ({ withActor: (write: unknown) => write }));
vi.mock("@/modules/report_task/lib/db/workforce-calendar", () => ({
  withWorkforceTenant: async (_org: string, run: (tx: unknown) => unknown) => {
    if (db.workforceDown) throw new Error("down");
    return run({ $queryRawUnsafe: async () => db.people });
  },
}));
vi.mock("@/lib/line", () => ({
  lineLoginConfigured: () => true,
  verifyLineIdToken: async () => (db.lineUser ? { ok: true, identity: { userId: db.lineUser } } : { ok: false, reason: "invalid_token" }),
}));
vi.mock("@/app/api/auth/_lib", () => ({
  clientIp: () => "1.1.1.1",
  userAgent: () => "t",
  establishSession: async (id: string) => {
    db.sessions.push(id);
    return { id, name: "ก", avatarUrl: null };
  },
  jsonError: (error: string, status: number, extra = {}) => Response.json({ error, ...extra }, { status }),
}));

const lib = await import("@/lib/line-invite");
const { POST } = await import("@/app/api/auth/line/invite/route");

const user = () => db.users[0]!;
const invite = () => db.invites[0]!;

async function newToken(): Promise<string> {
  const made = await lib.createLineInvite("o1", "u1", "hr1");
  if (!made.ok) throw new Error(made.error);
  return made.token;
}

async function redeem(token: string, last4 = "5678") {
  const res = await POST(
    new Request("http://x", { method: "POST", body: JSON.stringify({ token, idToken: "t".repeat(30), last4 }) }) as never,
  );
  return { status: res.status, body: (await res.json()) as { code?: string } };
}

const staff = { orgId: "o1", roles: ["STAFF"], permissions: [], isOwner: false };

beforeEach(() => {
  db.users = [{ id: "u1", orgId: "o1", email: "a@b.co", lineUserId: null, isActive: true, totpEnabledAt: null }];
  db.invites = [];
  db.tokens = [{ userId: "u1", revokedAt: null }];
  db.audits = [];
  db.auth = { u1: staff };
  db.people = [{ id: "p1", phone: "081-234-5678" }];
  db.workforceDown = false;
  db.linkError = null;
  db.sessions = [];
  db.lineUser = "Lnew";
});

describe("สร้างลิงก์", () => {
  it("เก็บเฉพาะแฮช อายุ 7 วัน และไม่มีรหัสใน audit", async () => {
    const token = await newToken();
    expect(token).toHaveLength(43);
    expect(JSON.stringify(db.invites)).not.toContain(token);
    expect(JSON.stringify(db.audits)).not.toContain(token);
    const days = ((invite().expiresAt as Date).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect(db.audits[0]).toMatchObject({ action: "LINE_INVITE_CREATED", userId: "hr1", targetId: "u1" });
  });

  it.each([
    ["SUPER_ADMIN", { roles: ["SUPER_ADMIN"] }],
    ["ADMIN", { roles: ["ADMIN"] }],
    ["CEO", { roles: ["CEO"] }],
    ["เจ้าของบริษัท", { isOwner: true }],
    ["จัดการผู้ใช้ได้", { permissions: ["core.user.manage"] }],
    ["จัดการบทบาทได้", { permissions: ["core.role.manage"] }],
  ])("ปฏิเสธบัญชีระดับผู้ดูแล: %s", async (_name, extra) => {
    db.auth.u1 = { ...staff, ...extra };
    expect((await lib.createLineInvite("o1", "u1", "hr1")).ok).toBe(false);
    expect(db.invites).toHaveLength(0);
  });

  it("ปฏิเสธบัญชี 2 ชั้น / ปิดแล้ว / พ้นสภาพ / ต่างบริษัท / ไม่มีเบอร์", async () => {
    const refused = async (org = "o1") => expect((await lib.createLineInvite(org, "u1", "hr1")).ok).toBe(false);
    user().totpEnabledAt = new Date();
    await refused();
    user().totpEnabledAt = null;
    user().isActive = false;
    await refused();
    user().isActive = true;
    db.auth.u1 = null;
    await refused();
    db.auth.u1 = staff;
    await refused("o2");
    for (const phone of [null, "-", "1234", "0812345678, 0898765432"]) {
      db.people = [{ id: "p1", phone }];
      await refused();
    }
    expect(db.invites).toHaveLength(0);
  });
});

describe("ใช้ลิงก์", () => {
  it("เลขถูก = ผูก ออกเซสชันครั้งเดียว ใช้ซ้ำไม่ได้", async () => {
    const token = await newToken();
    expect((await redeem(token)).status).toBe(200);
    expect(user().lineUserId).toBe("Lnew");
    expect(db.sessions).toEqual(["u1"]);
    expect(db.audits.map((a) => a.action)).toContain("LINE_LINKED");
    expect(db.tokens[0]!.revokedAt).toBeNull();
    expect(await redeem(token)).toMatchObject({ status: 410, body: { code: "LINK_USED" } });
    expect(db.sessions).toHaveLength(1);
  });

  it("LINE ยืนยันไม่ผ่าน = 401 ไม่นับครั้ง", async () => {
    const token = await newToken();
    db.lineUser = null;
    expect((await redeem(token)).status).toBe(401);
    expect(invite().attempts).toBe(0);
  });

  it("รหัสไม่มีในระบบ / หมดอายุ / ออกลิงก์ใหม่แล้ว", async () => {
    const first = await newToken();
    expect((await redeem("x".repeat(43))).body.code).toBe("LINK_INVALID");
    const second = await newToken();
    expect((await redeem(first)).body.code).toBe("LINK_INVALID");
    invite().expiresAt = new Date(Date.now() - 1000);
    expect((await redeem(second)).body.code).toBe("LINK_EXPIRED");
    expect(db.sessions).toHaveLength(0);
  });

  it("สิ่งที่เปลี่ยนหลังสร้างลิงก์ก็ปฏิเสธ: 2 ชั้น / เลื่อนเป็นผู้ดูแล / ปิดบัญชี / ลบเบอร์", async () => {
    const token = await newToken();
    user().totpEnabledAt = new Date();
    expect((await redeem(token)).status).toBe(403);
    user().totpEnabledAt = null;
    db.auth.u1 = { ...staff, roles: ["ADMIN"] };
    expect((await redeem(token)).status).toBe(403);
    db.auth.u1 = null;
    expect((await redeem(token)).status).toBe(403);
    db.auth.u1 = staff;
    db.people = [{ id: "p1", phone: "" }];
    expect((await redeem(token)).body.code).toBe("NO_PHONE");
    expect(user().lineUserId).toBeNull();
    expect(invite().usedAt).toBeNull();
  });

  it("ระบบบุคคลล่ม = 503 ไม่เสียโควตา", async () => {
    const token = await newToken();
    db.workforceDown = true;
    expect((await redeem(token)).status).toBe(503);
    expect(invite().attempts).toBe(0);
  });

  it("LINE นี้ผูกกับคนอื่นแล้ว = 409 ลิงก์ยังใช้ได้", async () => {
    const token = await newToken();
    db.users.push({ id: "u2", orgId: "o2", lineUserId: "Lnew" });
    expect((await redeem(token)).body.code).toBe("LINE_ALREADY_LINKED");
    expect(user().lineUserId).toBeNull();
    expect(invite().usedAt).toBeNull();
  });

  it("ชนกันตอนเขียน (P2002) = 409 และย้อนทั้งชุด", async () => {
    const token = await newToken();
    db.linkError = "P2002";
    expect((await redeem(token)).status).toBe(409);
    expect(invite().usedAt).toBeNull();
    expect(db.sessions).toHaveLength(0);
  });

  it("ผิดครบ 5 ครั้งล็อก แม้ครั้งต่อไปจะถูก", async () => {
    const token = await newToken();
    for (let i = 0; i < 5; i++) expect((await redeem(token, "0000")).body.code).toBe("WRONG_DIGITS");
    expect((await redeem(token)).body.code).toBe("LINK_LOCKED");
    expect(user().lineUserId).toBeNull();
    expect(await lib.pendingLineInvite("o1", "u1")).toBeNull();
  });

  it("ยิงเดาพร้อมกัน 30 ครั้ง เทียบเลขได้ไม่เกิน 5", async () => {
    const token = await newToken();
    const results = await Promise.all(Array.from({ length: 30 }, () => redeem(token, "0000")));
    expect(results.filter((r) => r.body.code === "WRONG_DIGITS")).toHaveLength(5);
    expect(results.filter((r) => r.body.code === "LINK_LOCKED")).toHaveLength(25);
    expect(invite().attempts).toBe(5);
  });

  it("ใช้พร้อมกันสองคำขอ = ผูกและออกเซสชันได้คำขอเดียว", async () => {
    const token = await newToken();
    const results = await Promise.all([redeem(token), redeem(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(db.sessions).toHaveLength(1);
  });

  it("เปลี่ยนบัญชี LINE = เซสชันเดิมถูกเพิกถอน", async () => {
    user().lineUserId = "Lold";
    expect((await redeem(await newToken())).status).toBe(200);
    expect(user().lineUserId).toBe("Lnew");
    expect(db.tokens[0]!.revokedAt).toBeInstanceOf(Date);
    expect(db.audits.map((a) => a.action)).toContain("LINE_RELINKED");
  });
});

describe("ยกเลิกการผูก", () => {
  it("ปลด LINE เพิกถอนเซสชันและลิงก์ที่ค้าง พร้อมบันทึก", async () => {
    const token = await newToken();
    user().lineUserId = "Lold";
    expect(await lib.unlinkLine("o1", "u1", "hr1")).toBe(true);
    expect(user().lineUserId).toBeNull();
    expect(db.tokens[0]!.revokedAt).toBeInstanceOf(Date);
    expect(db.audits.map((a) => a.action)).toContain("LINE_UNLINKED");
    expect((await redeem(token)).body.code).toBe("LINK_USED");
  });

  it("บริษัทอื่นปลดไม่ได้ และคนที่ไม่ได้ผูกไม่ถูกออกจากระบบ", async () => {
    user().lineUserId = "Lold";
    expect(await lib.unlinkLine("o2", "u1", "hr1")).toBe(false);
    expect(user().lineUserId).toBe("Lold");
    user().lineUserId = null;
    expect(await lib.unlinkLine("o1", "u1", "hr1")).toBe(false);
    expect(db.tokens[0]!.revokedAt).toBeNull();
  });
});
