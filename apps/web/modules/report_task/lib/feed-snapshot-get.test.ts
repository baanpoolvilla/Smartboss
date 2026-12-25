/** GET ฟีดรายงานหลังมีคนบันทึก ใช้ข้อมูลรุ่นล่าสุดในหน่วยความจำ ไม่ดึงก้อนใหญ่จากฐานข้อมูลซ้ำ — TOR แถว 159 */
import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ data: {} as any, version: 0, dataReads: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({
  prisma: {
    reportTaskStore: {
      findUnique: vi.fn(async ({ select }: any) => {
        if (!select.data) return { version: db.version };
        db.dataReads += 1;
        return { data: structuredClone(db.data), version: db.version };
      }),
    },
  },
}));
vi.mock("@smartboss/auth", () => ({ requireOrg: vi.fn(async () => ({ orgId: "o-snap", userId: "u1" })) }));
vi.mock("@/lib/notify-push", () => ({ announceNotification: vi.fn() }));
vi.mock("./db/report-feed-performance", () => ({ recordReportStickerEvents: vi.fn(), refundDeletedReportRoundEvents: vi.fn() }));
vi.mock("./boss-brief/instant-review", () => ({ reviewNewReports: vi.fn() }));

const { GET } = await import("@/app/api/report-task/store/[key]/route");
const { recordWrite } = await import("./db/store-delta-log");

const get = (query = "") => {
  const request = new Request(`http://x/api/report-task/store/report-feed${query}`) as any;
  request.nextUrl = new URL(request.url);
  return GET(request, { params: Promise.resolve({ key: "report-feed" }) });
};
const feed = (n: number) => ({ topics: [{ id: "t" }], posts: Array.from({ length: n }, (_, i) => ({ id: `p${i}` })) });

describe("GET report-feed", () => {
  it("รุ่นที่เพิ่งบันทึกตอบจากหน่วยความจำ · รุ่นที่ไม่รู้จักอ่านจากฐานข้อมูล", async () => {
    db.data = feed(150);
    db.version = 1;
    expect(await (await get()).json()).toEqual(db.data);
    expect(db.dataReads).toBe(1);

    db.data = feed(151);
    db.version = 2;
    recordWrite("o-snap", "report-feed", 2, structuredClone(db.data));
    const part = await get("?part=0");
    expect(part.headers.get("X-Data-Version")).toBe("2");
    expect(part.headers.get("X-Parts")).toBe("2");
    expect((await part.json()).posts).toEqual(db.data.posts.slice(0, 100));
    expect(await (await get()).json()).toEqual(db.data);
    expect(db.dataReads).toBe(1);

    // โปรเซสอื่นเขียน (ไม่ผ่าน recordWrite)
    db.data = feed(3);
    db.version = 3;
    expect(await (await get()).json()).toEqual(db.data);
    expect(db.dataReads).toBe(2);
  });
});
