import { beforeEach, describe, expect, it, vi } from "vitest";

/** บัญชีที่เปิด 2 ชั้น ผูก LINE ด้วยรหัสผ่านอย่างเดียวไม่ได้ — เดิมได้เซสชันโดยข้ามชั้นที่สอง */
const user = { id: "u1", orgId: "o1", isActive: true, passwordHash: "h", failedLogins: 0, lockedUntil: null, lineUserId: null, totpEnabledAt: null as Date | null };
const update = vi.fn(async () => user);
const establishSession = vi.fn(async () => ({ id: "u1", name: "ก", avatarUrl: null }));

vi.mock("@smartboss/database", () => ({ prisma: { user: { findUnique: async () => user, findFirst: async () => null, update } } }));
vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: (_why: string, run: () => unknown) => run() }));
vi.mock("@smartboss/auth", () => ({ audit: async () => undefined, rateLimit: async () => ({ allowed: true }), verifyPassword: async () => true }));
vi.mock("@/lib/line", () => ({ lineLoginConfigured: () => true, verifyLineIdToken: async () => ({ ok: true, identity: { userId: "L1" } }) }));
vi.mock("@/lib/security-settings", () => ({ loadSecuritySettings: async () => ({ maxFailedLogins: 5, lockMinutes: 15 }) }));
vi.mock("@/app/api/auth/_lib", () => ({
  clientIp: () => "1.1.1.1",
  userAgent: () => "t",
  establishSession,
  jsonError: (error: string, status: number, extra = {}) => Response.json({ error, ...extra }, { status }),
}));

const { POST } = await import("@/app/api/auth/line/link/route");
const link = () => POST(new Request("http://x", { method: "POST", body: JSON.stringify({ idToken: "t".repeat(30), email: "a@b.co", password: "p" }) }) as never);

beforeEach(() => {
  update.mockClear();
  establishSession.mockClear();
});

describe("ผูกบัญชี LINE กับบัญชีที่เปิด 2 ชั้น", () => {
  it("เปิด 2 ชั้น = 403 ไม่ผูก ไม่ออกเซสชัน", async () => {
    user.totpEnabledAt = new Date();
    const res = await link();
    expect(res.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
    expect(establishSession).not.toHaveBeenCalled();
  });

  it("ไม่ได้เปิด 2 ชั้น = ผูกได้ตามเดิม", async () => {
    user.totpEnabledAt = null;
    expect((await link()).status).toBe(200);
    expect(establishSession).toHaveBeenCalledTimes(1);
  });
});
