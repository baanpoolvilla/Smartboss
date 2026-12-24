// TOR แถว 20, 44: แชทกลุ่ม LINE ของพาร์ทเนอร์ — ฐานข้อมูลจำลองที่กรอง where จริง จึงทดสอบแยกบริษัท/รับซ้ำได้
import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  t: {} as Record<string, Row[]>,
  seq: 0,
  files: new Map<string, Buffer>(),
  deleted: [] as string[],
  audits: [] as Row[],
  calls: [] as { url: string; body: Row | null; headers: Row }[],
  replyStatus: 200,
  content: Buffer.from("hello"),
}));

vi.mock("@smartboss/database", () => {
  const UNIQUE: Record<string, string[]> = { lineGroup: ["activeGroupId"], lineGroupMessage: ["lineMessageId", "clientKey"], lineClaimCode: ["codeHash"] };
  const DEFAULTS: Record<string, Row> = {
    lineGroup: { activeGroupId: null, name: "", memberCount: 0, partnerName: "", status: "open", assigneeId: null, replyToken: null, replyTokenAt: null, releasedAt: null },
    lineGroupMessage: { lineMessageId: null, clientKey: null, text: "", senderName: "", senderLineId: null, fileUrl: null, previewUrl: null, fileName: null, fileStatus: null, stickerId: null, stickerPackageId: null, sendStatus: null, sendError: null, billed: 0, unsentAt: null },
    lineClaimCode: { usedAt: null, usedGroupId: null },
    lineQuickReply: {},
  };
  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, cond]) => {
      if (key === "OR") return (cond as Row[]).some((w) => matches(row, w));
      if (key === "module" || key === "roles") return true;
      const value = row[key] ?? null;
      if (cond === null || typeof cond !== "object" || cond instanceof Date) return value === cond;
      const c = cond as Row;
      if ("gt" in c) return (value as Date) > (c.gt as Date);
      if ("gte" in c) return (value as Date) >= (c.gte as Date);
      if ("in" in c) return (c.in as unknown[]).includes(value);
      if ("not" in c) return value !== c.not;
      if ("contains" in c) return String(value).toLowerCase().includes(String(c.contains).toLowerCase());
      throw new Error(`unsupported ${key}`);
    });
  }
  const table = (name: string) => {
    const rows = () => (db.t[name] ??= []);
    const clash = (row: Row) => (UNIQUE[name] ?? []).some((k) => row[k] != null && rows().some((r) => r !== row && r[k] === row[k]));
    return {
      findUnique: async ({ where }: { where: Row }) => rows().find((x) => matches(x, where)) ?? null,
      findFirst: async ({ where }: { where: Row }) => {
        const r = rows().find((x) => matches(x, where));
        return r ? { ...r } : null;
      },
      findMany: async ({ where }: { where: Row }) => rows().filter((x) => matches(x, where)).map((r) => ({ ...r })),
      count: async ({ where }: { where: Row }) => rows().filter((x) => matches(x, where)).length,
      aggregate: async ({ where }: { where: Row }) => ({ _sum: { billed: rows().filter((x) => matches(x, where)).reduce((a, r) => a + (r.billed as number), 0) } }),
      groupBy: async () => [],
      create: async ({ data }: { data: Row }) => {
        const row = { id: `${name}-${++db.seq}`, createdAt: new Date(), ...DEFAULTS[name], ...data };
        if (clash(row)) throw Object.assign(new Error("unique"), { code: "P2002" });
        rows().push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = rows().filter((x) => matches(x, where));
        for (const r of hit) {
          const before = { ...r };
          Object.assign(r, data);
          if (clash(r)) {
            Object.assign(r, before);
            throw Object.assign(new Error("unique"), { code: "P2002" });
          }
        }
        return { count: hit.length };
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const keep = rows().filter((x) => !matches(x, where));
        const count = rows().length - keep.length;
        db.t[name] = keep;
        return { count };
      },
    };
  };
  const prisma: Record<string, unknown> = Object.fromEntries(["lineGroup", "lineGroupMessage", "lineClaimCode", "lineQuickReply", "user", "orgModule", "organization"].map((n) => [n, table(n)]));
  prisma.$transaction = async (run: (tx: unknown) => Promise<unknown>) => {
    const before = structuredClone(db.t);
    try {
      return await run(prisma);
    } catch (err) {
      db.t = before;
      throw err;
    }
  };
  return { prisma };
});
vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: (_reason: string, run: () => unknown) => run() }));
vi.mock("@smartboss/auth", () => ({
  audit: async (row: Row) => void db.audits.push(row),
  loadAuthUser: async (id: string) => db.t.user?.find((u) => u.id === id) ?? null,
  hasPermission: () => true,
}));
vi.mock("@/lib/audit-actor", () => ({ withActor: (w: unknown) => w }));
vi.mock("@/lib/queue", () => ({ queuedWebPush: async () => {} }));
vi.mock("@/lib/storage", () => ({
  putStoredFileAtKey: async (key: string, data: Buffer) => void db.files.set(key, data),
  readStoredBytes: async (key: string) => db.files.get(key) ?? null,
  deleteFile: async (url: string) => void db.deleted.push(url),
}));

import { POST } from "@/app/api/webhooks/line/route";
import { GET as MEDIA } from "@/app/api/webhooks/line/media/[id]/route";

import { parseClaimCode } from "./lib/claim-code";
import { handleLineGroupEvents, type LineEvent } from "./lib/ingest";
import { publicMediaUrl, safeExtension } from "./lib/media";
import { resetRateLimits } from "./lib/rate";
import { createClaimCode, groupDetail, listGroups, sendReply, unclaimGroup, updateGroup, type Actor } from "./lib/service";

const SECRET = "channel-secret";
const A: Actor = { orgId: "A", userId: "a1", name: "แอดมินเอ", canManage: true };
const B: Actor = { orgId: "B", userId: "b1", name: "แอดมินบี", canManage: true };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeEach(() => {
  db.t = {
    orgModule: [{ orgId: "A", isEnabled: true }, { orgId: "B", isEnabled: true }],
    organization: [{ id: "A", name: "บริษัทเอ" }, { id: "B", name: "บริษัทบี" }],
    user: [{ id: "a1", orgId: "A", isActive: true, permissions: ["line_inbox.access"], roles: [] }, { id: "b1", orgId: "B", isActive: true, permissions: ["line_inbox.access"], roles: [] }],
  };
  db.files.clear();
  db.deleted = [];
  db.audits = [];
  db.calls = [];
  db.replyStatus = 200;
  db.content = Buffer.from("hello");
  resetRateLimits();
  vi.stubEnv("LINE_CHANNEL_SECRET", SECRET);
  vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "token");
  vi.stubEnv("NEXT_PUBLIC_APP_ORIGIN", "https://app.example.com");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    db.calls.push({ url, body: init?.body ? (JSON.parse(String(init.body)) as Row) : null, headers: (init?.headers ?? {}) as Row });
    if (url.endsWith("/content")) return new Response(new Uint8Array(db.content));
    if (url.endsWith("/summary")) return Response.json({ groupName: "กลุ่มพาร์ทเนอร์" });
    if (url.endsWith("/members/count")) return Response.json({ count: 4 });
    if (url.includes("/member/")) return Response.json({ displayName: "คุณพาร์ท" });
    return new Response("{}", { status: url.endsWith("/reply") ? db.replyStatus : 200 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const groups = () => db.t.lineGroup ?? [];
const messages = () => db.t.lineGroupMessage ?? [];
let n = 0;
const msg = (text: string, over: Partial<LineEvent> = {}, groupId = "G1"): LineEvent => ({
  type: "message",
  timestamp: Date.now() + 5,
  replyToken: `rt${++n}`,
  source: { type: "group", groupId, userId: "Upartner" },
  message: { id: `m${n}`, type: "text", text },
  ...over,
});
const run = async (...events: LineEvent[]) => {
  for (const job of await handleLineGroupEvents(events)) await job();
};
const claimBy = async (actor: Actor, groupId = "G1") => {
  const { code } = await createClaimCode(actor, "พาร์ท");
  await run(msg(code, {}, groupId));
  return { code, group: groups().find((g) => g.orgId === actor.orgId && g.activeGroupId === groupId)! };
};
const pushes = () => db.calls.filter((c) => c.url.endsWith("/push"));
const replies = () => db.calls.filter((c) => c.url.endsWith("/reply"));

describe("webhook", () => {
  const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("base64");
  const call = (body: string, signature: string) => POST(new Request("http://x", { method: "POST", body, headers: { "x-line-signature": signature } }) as unknown as NextRequest);

  it("ลายเซ็นผิด = 401 ไม่เก็บอะไร · ลายเซ็นถูกจึงเก็บ", async () => {
    await claimBy(A);
    const body = JSON.stringify({ events: [msg("สวัสดี")] });
    expect((await call(body, sign(body, "wrong"))).status).toBe(401);
    expect(messages()).toHaveLength(0);
    expect((await call(body, sign(body))).status).toBe(200);
    expect(messages()).toHaveLength(1);
  });
});

describe("เชื่อมกลุ่ม", () => {
  it("กลุ่มที่ยังไม่เชื่อมไม่เก็บอะไรเลย · รหัสไม่ถูกเก็บเป็นข้อความ", async () => {
    await run(msg("ความลับก่อนเชื่อม"));
    expect(groups()).toHaveLength(0);
    expect(messages()).toHaveLength(0);
    const { group } = await claimBy(A);
    expect(group).toMatchObject({ orgId: "A", name: "กลุ่มพาร์ทเนอร์", memberCount: 4, partnerName: "พาร์ท" });
    expect(messages()).toHaveLength(0);
    expect(String((replies().at(-1)!.body!.messages as Row[])[0]!.text)).toContain("บริษัทเอ");
  });

  it("รหัสผิด / หมดอายุ / ใช้แล้ว เชื่อมไม่ได้", async () => {
    await run(msg("SB-AAAA-AAAA"));
    expect(groups()).toHaveLength(0);
    const { code } = await createClaimCode(A, "");
    db.t.lineClaimCode!.at(-1)!.expiresAt = new Date(Date.now() - 1);
    await run(msg(code));
    expect(groups()).toHaveLength(0);
    const used = (await claimBy(A)).code;
    await run(msg(used, {}, "G2"));
    expect(groups()).toHaveLength(1);
  });

  it("บริษัทอื่นแย่งกลุ่มที่เชื่อมแล้วไม่ได้ และไม่บอกว่าเป็นของใคร", async () => {
    await claimBy(A);
    const { code } = await createClaimCode(B, "");
    await run(msg(code));
    expect(groups().filter((g) => g.orgId === "B")).toHaveLength(0);
    expect(JSON.stringify(replies().at(-1)!.body)).not.toContain("บริษัทเอ");
    expect(db.t.lineClaimCode!.at(-1)!.usedAt).toBeNull();
  });

  it("ส่งซ้ำของการเชื่อมที่สำเร็จแล้ว = เงียบ", async () => {
    const { code } = await createClaimCode(A, "");
    const event = msg(code);
    await run(event);
    const before = replies().length;
    await run(event);
    expect(replies()).toHaveLength(before);
    expect(groups()).toHaveLength(1);
  });

  it("เดารหัสถี่ ๆ ถูกตัด", async () => {
    for (let i = 0; i < 8; i++) await run(msg("SB-BBBB-BBBB"));
    expect(replies()).toHaveLength(5);
  });

  it("รูปแบบรหัสเข้มงวด", () => {
    expect(parseClaimCode("ผูก sb-abcd-efgh")).toBe("SB-ABCD-EFGH");
    expect(parseClaimCode("รหัสคือ SB-ABCD-EFGH นะ")).toBeNull();
  });
});

describe("แยกบริษัท", () => {
  it("บริษัท B เห็น/แก้/ตอบกลุ่มของ A ไม่ได้", async () => {
    const { group } = await claimBy(A);
    await run(msg("ของเอ"));
    const id = group.id as string;
    expect((await listGroups("B", {})).groups).toHaveLength(0);
    expect((await listGroups("B", { q: "ของเอ" })).groups).toHaveLength(0);
    await expect(groupDetail("B", id)).rejects.toMatchObject({ status: 404 });
    await expect(updateGroup(B, id, { status: "closed" })).rejects.toMatchObject({ status: 404 });
    await expect(unclaimGroup(B, id)).rejects.toMatchObject({ status: 404 });
    await expect(sendReply(B, id, { clientKey: uuid(1), text: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(updateGroup(A, id, { assigneeId: "b1" })).rejects.toThrow("มอบหมาย");
  });

  it("A เลิกเชื่อมแล้ว B เชื่อมกลุ่มเดิม — B ไม่เห็นประวัติของ A และ A ไม่ได้ข้อความใหม่", async () => {
    const a = (await claimBy(A)).group;
    await run(msg("สมัยเอ"));
    await unclaimGroup(A, a.id as string);
    await run(msg("ช่วงว่าง"));
    const b = (await claimBy(B)).group;
    await run(msg("สมัยบี"));
    expect((await groupDetail("B", b.id as string)).messages.map((m) => m.text)).toEqual(["สมัยบี"]);
    expect((await groupDetail("A", a.id as string)).messages.map((m) => m.text)).toEqual(["สมัยเอ"]);
  });
});

describe("รับข้อความ", () => {
  it("รับซ้ำไม่เกิดข้อความซ้ำ และไม่เปิดเรื่องที่ปิดแล้วใหม่", async () => {
    const { group } = await claimBy(A);
    const event = msg("สวัสดี");
    await run(event);
    await updateGroup(A, group.id as string, { status: "closed" });
    await run(event);
    expect(messages()).toHaveLength(1);
    expect(groups()[0]!.status).toBe("closed");
    await run(msg("ใหม่"));
    expect(groups()[0]!.status).toBe("open");
  });

  it("เหตุการณ์ก่อนเวลาเชื่อมไม่เก็บ", async () => {
    await claimBy(A);
    await run(msg("เก่า", { timestamp: Date.now() - 60_000 }));
    expect(messages()).toHaveLength(0);
  });

  it("ปิดสวิตช์ = ไม่เก็บ สร้างกลุ่มใหม่ไม่ได้ · ไม่ตั้ง env = ไม่ทำอะไร", async () => {
    await claimBy(A);
    db.t.orgModule![0]!.isEnabled = false;
    await run(msg("ตอนปิด"));
    expect(messages()).toHaveLength(0);
    const { code } = await createClaimCode(A, "");
    await run(msg(code, {}, "G9"));
    expect(groups()).toHaveLength(1);
    vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "");
    db.t.orgModule![0]!.isEnabled = true;
    await run(msg("ไม่มี env"));
    expect(messages()).toHaveLength(0);
  });

  it("ยกเลิกข้อความลบเนื้อหาและไฟล์ · ยกเลิกมาก่อนตัวข้อความก็ไม่เก็บ", async () => {
    await claimBy(A);
    const image = msg("", { message: { id: "img1", type: "image" } });
    db.content = Buffer.from([0xff, 0xd8, 0xff, 0]);
    await run(image);
    expect(String(messages()[0]!.fileUrl)).toMatch(/^\/api\/files\/A\/line-inbox\/.+\.jpg$/);
    const unsend = (id: string): LineEvent => ({ type: "unsend", timestamp: Date.now(), source: { type: "group", groupId: "G1" }, unsend: { messageId: id } });
    await run(unsend("img1"));
    expect(messages()[0]).toMatchObject({ fileUrl: null, text: "" });
    expect(db.deleted).toHaveLength(1);
    await run(unsend("late"), msg("มาช้า", { message: { id: "late", type: "text", text: "มาช้า" } }));
    expect(messages().filter((m) => m.text === "มาช้า")).toHaveLength(0);
  });

  it("เลิกเชื่อมแล้ว การยกเลิกข้อความจากกลุ่มเดิมยังลบเนื้อหาให้", async () => {
    const { group } = await claimBy(A);
    await run(msg("ลับ", { message: { id: "u1", type: "text", text: "ลับ" } }));
    await unclaimGroup(A, group.id as string);
    await run({ type: "unsend", timestamp: Date.now(), source: { type: "group", groupId: "G1" }, unsend: { messageId: "u1" } });
    expect(messages()[0]!.text).toBe("");
  });

  it("บอทถูกเอาออกจากกลุ่ม = เลิกเชื่อม", async () => {
    await claimBy(A);
    await run({ type: "leave", timestamp: Date.now(), source: { type: "group", groupId: "G1" } });
    expect(groups()[0]!.activeGroupId).toBeNull();
  });

  it("ไฟล์ html จากคนนอกไม่ถูกเก็บเป็น html · ไฟล์ใหญ่เกินไม่เก็บ", async () => {
    await claimBy(A);
    db.content = Buffer.from("<script>alert(1)</script>");
    await run(msg("", { message: { id: "f1", type: "file", fileName: "x.html" } }));
    expect(String(messages()[0]!.fileUrl)).toMatch(/\.bin$/);
    db.content = Buffer.alloc(20 * 1024 * 1024 + 1);
    await run(msg("", { message: { id: "f2", type: "file", fileName: "big.zip" } }));
    expect(messages()[1]).toMatchObject({ fileUrl: null, fileStatus: "too_big" });
    expect(safeExtension(Buffer.from("<svg/>"), "a.svg")).toBe("bin");
  });
});

describe("ตอบกลับ", () => {
  async function ready() {
    const { group } = await claimBy(A);
    await run(msg("ถาม"));
    db.calls = [];
    return group.id as string;
  }

  it("ใช้ reply token ก่อน (ฟรี) ครั้งต่อไป push พร้อม retry key · กดซ้ำไม่ส่งซ้ำ", async () => {
    const id = await ready();
    expect(await sendReply(A, id, { clientKey: uuid(1), text: "หนึ่ง" })).toMatchObject({ status: "sent" });
    expect([replies().length, pushes().length]).toEqual([1, 0]);
    expect(groups()[0]!.status).toBe("replied");
    await sendReply(A, id, { clientKey: uuid(2), text: "สอง" });
    expect(pushes()[0]!.headers["x-line-retry-key"]).toBe(uuid(2));
    await sendReply(A, id, { clientKey: uuid(2), text: "สอง" });
    expect(pushes()).toHaveLength(1);
    expect(messages().at(-1)).toMatchObject({ billed: 4, sentVia: "push" });
    expect(db.audits.some((a) => a.action === "LINE_GROUP_REPLY")).toBe(true);
  });

  it("reply token ถูกปฏิเสธ = push · LINE ล้ม 500 = ไม่ push ซ้ำ", async () => {
    const id = await ready();
    db.replyStatus = 400;
    await sendReply(A, id, { clientKey: uuid(1), text: "a" });
    expect(pushes()).toHaveLength(1);
    await run(msg("อีกที"));
    db.replyStatus = 500;
    expect(await sendReply(A, id, { clientKey: uuid(2), text: "b" })).toMatchObject({ status: "failed" });
    expect(pushes()).toHaveLength(1);
  });

  it("เกินเพดานโควตาของบริษัทไม่ push", async () => {
    const id = await ready();
    groups()[0]!.replyToken = null;
    vi.stubEnv("LINE_INBOX_PUSH_PER_MONTH", "3");
    expect(await sendReply(A, id, { clientKey: uuid(1), text: "a" })).toMatchObject({ status: "failed" });
    expect(pushes()).toHaveLength(0);
  });

  it("ครบเพดานแล้ว มีคนพิมพ์เข้ามาใหม่ กดส่งข้อความเดิมได้ด้วย reply token", async () => {
    const id = await ready();
    groups()[0]!.replyToken = null;
    vi.stubEnv("LINE_INBOX_PUSH_PER_MONTH", "0");
    expect(await sendReply(A, id, { clientKey: uuid(1), text: "a" })).toMatchObject({ status: "failed" });
    await run(msg("มาแล้ว"));
    expect(await sendReply(A, id, { clientKey: uuid(1), text: "a" })).toMatchObject({ status: "sent" });
    expect([replies().length, pushes().length]).toEqual([1, 0]);
  });

  it("รูปส่งเป็นข้อความรูป JPEG และลิงก์ทั้งสองเปิดได้", async () => {
    const id = await ready();
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#f00" } }).webp().toBuffer();
    await sendReply(A, id, { clientKey: uuid(1), file: { name: "a.webp", data: png } });
    const [sent] = replies()[0]!.body!.messages as Row[];
    expect(sent).toMatchObject({ type: "image" });
    const rowId = messages().at(-1)!.id as string;
    for (const url of [sent!.originalContentUrl, sent!.previewImageUrl]) {
      const res = await MEDIA(new Request(String(url)), { params: Promise.resolve({ id: rowId }) });
      expect([res.status, res.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    }
  });

  it("จำกัดความถี่ · ไฟล์เกินขนาดถูกปฏิเสธ · สติกเกอร์นอกรายการถูกปฏิเสธ", async () => {
    const id = await ready();
    await expect(sendReply(A, id, { clientKey: uuid(1), file: { name: "a.pdf", data: Buffer.alloc(10 * 1024 * 1024 + 1) } })).rejects.toMatchObject({ status: 413 });
    await expect(sendReply(A, id, { clientKey: uuid(2), sticker: { packageId: "1", stickerId: "1" } })).rejects.toThrow("สติกเกอร์");
    await expect((async () => { for (let i = 10; i < 40; i++) await sendReply(A, id, { clientKey: uuid(i), text: "x" }); })()).rejects.toMatchObject({ status: 429 });
  });

  it("ไฟล์ส่งเป็นลิงก์ที่เซ็นแล้ว · ลายเซ็นผิด/ปิดสวิตช์เปิดไม่ได้", async () => {
    const id = await ready();
    await sendReply(A, id, { clientKey: uuid(1), file: { name: "ใบเสนอราคา.pdf", data: Buffer.from("%PDF-1.4") } });
    const text = String((replies()[0]!.body!.messages as Row[])[0]!.text);
    const url = text.slice(text.indexOf("https://"));
    const rowId = messages().at(-1)!.id as string;
    const get = (u: string) => MEDIA(new Request(u), { params: Promise.resolve({ id: rowId }) });
    expect((await get(url)).status).toBe(200);
    expect((await get(url.replace(/s=.*/, "s=AAAA"))).status).toBe(404);
    expect((await get(url.replace("v=file", "v=preview"))).status).toBe(404);
    expect((await get(publicMediaUrl("https://app.example.com", rowId, "file", 0))).status).toBe(404);
    db.t.orgModule![0]!.isEnabled = false;
    expect((await get(url)).status).toBe(404);
  });

  it("เลิกเชื่อมแล้วตอบไม่ได้", async () => {
    const id = await ready();
    await unclaimGroup(A, id);
    await expect(sendReply(A, id, { clientKey: uuid(1), text: "x" })).rejects.toMatchObject({ status: 409 });
  });
});
