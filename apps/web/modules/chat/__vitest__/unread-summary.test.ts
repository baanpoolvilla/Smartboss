/** เลขแชทยังไม่อ่านแบบเบา + คำสั่ง SQL จริง (ฐานข้อมูลในหน่วยความจำ) ต้องตรงกับรายการห้องเต็ม — TOR แถว 159 */
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as any, worker: false }));

const CHANNELS = ["org-o1", "a", "b", "muted", "empty", "clock-u1", "old"];
const MEMBER_OF = ["a", "b", "muted", "empty", "clock-u1", "old"];

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({
  prisma: {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) =>
      (await h.db.query(strings.reduce((sql, s, i) => `${sql}$${i}${s}`), values)).rows,
    chatChannel: {
      upsert: async () => ({}),
      findFirst: async () => ({ id: "keep-u1", archived: false }),
      findMany: async ({ where }: any) =>
        where.id
          ? where.id.in.filter((id: string) => id !== "old").map((id: string) => ({ id, type: "group", name: id, avatarUrl: null, departmentId: null, createdAt: new Date(0) }))
          : [],
    },
    chatChannelMember: {
      findMany: async ({ where }: any) => (where.userId ? MEMBER_OF.map((channelId) => ({ channelId })) : []),
    },
    chatReadState: {
      findMany: async ({ where }: any) =>
        (await h.db.query("SELECT channel_id, last_read_seq, muted, false AS pinned FROM chat.read_states WHERE user_id = 'u1'")).rows
          .filter((r: any) => where.channelId.in.includes(r.channel_id) && (where.muted === undefined || r.muted === where.muted))
          .map((r: any) => ({ channelId: r.channel_id, lastReadSeq: r.last_read_seq, muted: r.muted, pinned: r.pinned })),
    },
    department: { findMany: async () => [] },
    departmentHead: { findMany: async () => [] },
    user: { findMany: async () => [] },
  },
}));
vi.mock("@/lib/worker-role", () => ({ isWorkerUser: async () => h.worker, CAN_SIGN_IN: {} }));
vi.mock("@/modules/report_task/lib/db/org-store", () => ({ readStore: async () => ({ data: null, version: 0 }), writeStore: vi.fn() }));
vi.mock("@/lib/realtime/server", () => ({ publishToOrg: vi.fn(), publishToUsers: vi.fn() }));
vi.mock("@/lib/queue", () => ({ queuedWebPush: vi.fn() }));
vi.mock("@/modules/maintenance/data/notify", () => ({ notifyUsers: vi.fn() }));
vi.mock("../data/keep", () => ({ ensureKeepChannel: async () => "keep-u1" }));
vi.mock("../data/project-room", () => ({
  closedChannels: async () => ({}),
  projectGroupRooms: async () => new Map(),
  projectRooms: async () => new Map(),
  projectRoomOf: async () => null,
  forgetProjectRooms: vi.fn(),
  isChannelClosed: async () => false,
  writeChannelClosed: vi.fn(),
}));
vi.mock("../data/serialize", () => ({ ChatError: class extends Error {}, firstAttachmentKind: () => null, hydrateMessages: async () => [] }));

const { listChannelsForUser, unreadSummaryForUser } = await import("../data/channels");

beforeAll(async () => {
  h.db = new PGlite();
  await h.db.exec(`
    create schema chat;
    create table chat.messages(org_id text, id text primary key, seq bigserial, channel_id text, author_id text, kind text, body text,
      attachments jsonb default '[]', mentions text[] default '{}', deleted_at timestamp, created_at timestamp default now());
    create index on chat.messages(channel_id, seq);
    create table chat.read_states(org_id text, channel_id text, user_id text, last_read_seq bigint, muted boolean default false);
  `);
  const add = (channel: string, author: string, kind = "text", mentions: string[] = [], deleted = false, org = "o1") =>
    h.db.query("insert into chat.messages(org_id,id,channel_id,author_id,kind,body,mentions,deleted_at) values ($1, gen_random_uuid()::text, $2,$3,$4,$5,$6, case when $7 then now() end)", [org, channel, author, kind, `${channel}-${kind}`, mentions, deleted]);
  for (const channel of CHANNELS.filter((c) => c !== "empty")) {
    await add(channel, "u2");
    await add(channel, "u2", "text", ["u1"]);
    await add(channel, "u2", "text", ["all"]);
    await add(channel, "u1");
    await add(channel, "u2", "system");
    await add(channel, "u2", "album");
    await add(channel, "u2", "text", [], true);
  }
  await add("a", "u9", "text", ["u1"], false, "another-org");
  await h.db.exec(`
    insert into chat.read_states values
      ('o1','a','u1',(select min(seq) from chat.messages where channel_id='a'),false),
      ('o1','b','u1',null,false),
      ('o1','muted','u1',null,true);
  `);
});

describe("unreadSummaryForUser", () => {
  it.each([false, true])("ตรงกับผลรวมจากรายการห้อง (คนงาน = %s)", async (worker) => {
    h.worker = worker;
    const list = await listChannelsForUser("o1", "u1");
    const summary = await unreadSummaryForUser("o1", "u1");
    expect(summary.unread).toBe(list.reduce((n, c) => n + (c.muted ? c.mentionCount : c.unreadCount), 0));
    expect(summary.mutedIds).toEqual(list.filter((c) => c.muted).map((c) => c.id));
    expect(list.some((c) => c.id === "org-o1")).toBe(!worker);
  });

  it("นับและหาข้อความล่าสุดถูกต้อง", async () => {
    h.worker = false;
    const by = Object.fromEntries((await listChannelsForUser("o1", "u1")).map((c) => [c.id, c]));
    expect([by.a!.unreadCount, by.a!.mentionCount]).toEqual([2, 2]);
    expect([by.b!.unreadCount, by.b!.mentionCount]).toEqual([3, 2]);
    expect(by["clock-u1"]!.unreadCount).toBe(4); // ข้อความระบบนับด้วย
    expect([by.empty!.unreadCount, by.empty!.lastMessage]).toEqual([0, null]);
    expect(by.a!.lastMessage!.deleted).toBe(true);
    expect((await unreadSummaryForUser("o1", "u1")).unread).toBe(3 + 2 + 3 + 2 + 4);
  });
});
