/** โพสต์ย่อ (FEED_WINDOW=1) ต้องให้ผลเท่าโพสต์เต็มกับทุกฟังก์ชันที่หน้าจอนับจากฟีด — TOR แถว 153 */
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { emptyPostFilters, filterPosts, type PostFilters } from "@/modules/report_task/components/report-feed/post-filter-bar";
import { collectFiles, collectLinks } from "@/modules/report_task/components/report-feed/report-topic-panels";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { normalizeReportFeedSlice, type ReportPost, type ReportTopic } from "@/modules/report_task/store/report-feed-store";
import type { Department, User } from "@/modules/report_task/types";

import { feedIndex, lightDeltas, lightPost } from "./feed-index";
import { feedPostsByIds, type FeedItem } from "./feed-window";
import { countReportTileBadge } from "./home-badge-count";
import { reportKpiBuckets } from "./kpi-buckets";
import { canSeeReportTopic } from "./permissions";
import { aboutMeCountInPost } from "./report-feed-activity";
import {
  buildUserComplianceReports,
  overallComplianceKpis,
  pendingToday,
  recentAttachmentIssues,
  recentMissedReports,
  reportBacklogEntries,
  todayComplianceSummary,
  todayStatusEntries,
} from "./report-feed-compliance";
import { postMentionsUser } from "./report-feed-mentions";
import { mentionMarker } from "./report-feed-rich-text";
import { unreadSnapshot } from "./report-unread";

const NOW = new Date(2026, 5, 30, 15, 0);
const POSTS = 2000;
const USERS = Array.from({ length: 12 }, (_, i) => `u${i}`);
/** หัวหน้า, พนักงาน 2 แผนก, คนงานรายวัน, คนนอกไดเรกทอรี */
const VIEWERS = ["u0", "u1", "u5", "u11", "u-unknown"];

let seed = 11;
const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) >>> 12) % n;
const some = (list: string[]) => list.filter(() => rand(3) === 0);
const TEXT = "วันนี้ตรวจบ้านครบทุกหลังแล้ว พบเครื่องปรับอากาศห้องนอนไม่เย็น แจ้งช่างเข้าดูช่วงบ่าย ";
const say = () => {
  let t = TEXT.repeat(1 + rand(3));
  const k = rand(14);
  if (k === 0) t += mentionMarker("user", USERS[rand(12)]!, "ชื่อ [วงเล็บ]");
  if (k === 1) t += mentionMarker("dept", rand(2) ? "d1" : "d2", "แผนก");
  if (k === 2) t += mentionMarker("everyone", "all", "ทุกคน");
  if (k === 3) t += mentionMarker("role", "ceo", "CEO");
  if (k === 4) t += `https://example.com/a/${rand(5)} และ http://example.com/b?x=${rand(5)}`;
  return t;
};

const round = (id: string, time: string) => ({ id, label: id, time, submitters: { mode: "everyone" } });
const topic = (id: string, extra: object = {}): ReportTopic =>
  ({ id, name: id, color: "#000", createdAt: new Date(2026, 3, 1).toISOString(), minImages: 0, cutoffs: [], submissionRounds: [round("am", "09:00"), round("pm", "18:00")], ...extra }) as unknown as ReportTopic;
const topics = [
  topic("t0", { minImages: 1 }),
  topic("t1", { visibility: { departmentIds: ["d1"] } }),
  topic("t2", { visibility: { userIds: ["u1", "u11"] } }),
  topic("t3", { visibility: { managerOnly: true } }),
  topic("t4", { notifyPreference: { u1: "off" }, submissionRounds: [] }),
];

function makePosts(): ReportPost[] {
  return Array.from({ length: POSTS }, (_, i) => {
    const at = new Date(NOW.getTime() - (POSTS - i) * 40 * 60_000);
    return {
      id: `p${i}`, topicId: `t${rand(5)}`, authorId: USERS[rand(12)]!, createdAt: at.toISOString(), editedAt: null,
      title: `รายงานประจำวันที่ ${i}`, pinned: rand(60) === 0, savedBy: rand(20) === 0 ? some(USERS) : [], unreadFor: rand(4) === 0 ? some(USERS) : [],
      reactions: rand(3) === 0 ? { "👍": some(USERS) } : {}, stickerReactions: [],
      sections: Array.from({ length: 1 + rand(4) }, (_, s) => ({ id: `s${s}`, heading: `หัวข้อ ${s}`, bullets: Array.from({ length: 1 + rand(3) }, say) })),
      images: Array.from({ length: rand(3) }, (_, n) => ({ id: `i${i}-${n}`, name: `รูป ${n}.jpg`, url: `/files/${i}/${n}.jpg`, ...(rand(2) ? { mime: rand(2) ? "application/pdf" : "image/jpeg" } : {}) })),
      tagIds: rand(5) === 0 ? ["tag1"] : [],
      ...(rand(2) ? { roundId: rand(2) ? "am" : "pm", roundTimeAtSubmission: "09:30" } : {}),
      ...(rand(15) === 0 ? { excludeFromSubmission: true } : {}),
      ...(rand(40) === 0 ? { lateBadgeHidden: true } : {}),
      replies: Array.from({ length: rand(3) === 0 ? rand(6) : 0 }, (_, r) => ({
        id: `r${i}-${r}`, authorId: USERS[rand(12)]!, createdAt: new Date(at.getTime() + (r + 1) * 600_000).toISOString(), body: say(),
        ...(rand(2) ? { unreadFor: some(USERS) } : {}), ...(rand(6) === 0 ? { images: [{ id: `ri${i}-${r}`, name: "x", url: "/f/x", mime: "image/png" }] } : {}),
      })),
    } as unknown as ReportPost;
  });
}

const posts = makePosts();
const data = { topics, posts, albums: [{ id: "a1", postIds: ["p1"] }], pinnedLinks: [], submitterGroups: [] };
/** ผ่าน JSON และตัวเติมช่องตัวเดียวกับที่หน้าจอใช้ */
const lightFor = (me: string): ReportPost[] =>
  normalizeReportFeedSlice(JSON.parse(JSON.stringify(feedIndex(data, me)))).posts;

beforeAll(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  useEmployeeStore.setState({
    employees: USERS.map((id, i) => ({ id, name: id, email: `${id}@test`, avatar: "", role: "", departmentId: i % 2 ? "d1" : "d2", isOwner: i === 0, isWorker: i === 11 }) as User),
  });
  useDepartmentStore.setState({ departments: [{ id: "d1", name: "หนึ่ง", headId: "u1" }, { id: "d2", name: "สอง", headId: "u2" }] as unknown as Department[] });
});
afterAll(() => void vi.useRealTimers());

describe.each(VIEWERS)("ย่อ = เต็ม ในสายตาของ %s", (me) => {
  it("ครบทุกโพสต์ ลำดับเดิม และไม่มีเนื้อหาติดไป", () => {
    const light = lightFor(me);
    expect(light.map((p) => p.id)).toEqual(posts.map((p) => p.id));
    expect(light.every((p) => p.light)).toBe(true);
    expect(JSON.stringify(light)).not.toContain(TEXT.trim());
  });

  it("ยังไม่อ่าน โพสต์แรกที่ยังไม่อ่าน และเส้น NEW ทุกห้อง", () => {
    const light = lightFor(me);
    let first = 0;
    for (const t of topics) {
      const [l, f] = [light, posts].map((set) => unreadSnapshot(set.filter((p) => p.topicId === t.id), me)) as [ReturnType<typeof unreadSnapshot>, ReturnType<typeof unreadSnapshot>];
      expect(l).toEqual(f);
      if (f.first) first++;
      const seesRoom = (set: ReportPost[]) => set.filter((p) => p.topicId === t.id && canSeeReportTopic(t.visibility, me)).map((p) => p.id);
      expect(seesRoom(light)).toEqual(seesRoom(posts));
    }
    if (me !== "u-unknown") expect(first).toBeGreaterThan(0);
  });

  it("จุดแดง ถูกแท็ก และเลขบนไทล์", () => {
    const light = lightFor(me);
    const byId = new Map(topics.map((t) => [t.id, t]));
    const about = (set: ReportPost[]) => set.map((p) => aboutMeCountInPost(p, me, byId.get(p.topicId)));
    const tagged = (set: ReportPost[]) => set.map((p) => postMentionsUser(p, me, byId.get(p.topicId)));
    expect(about(light)).toEqual(about(posts));
    expect(tagged(light)).toEqual(tagged(posts));
    expect(countReportTileBadge({ topics, posts: light }, me)).toBe(countReportTileBadge({ topics, posts }, me));
    if (me !== "u-unknown") {
      expect(tagged(posts)).toContain(true);
      expect(about(posts).some((n) => n > 0)).toBe(true);
    }
  });

  it("ตัวกรองทุกแบบได้โพสต์ชุดเดียวกัน", () => {
    const light = lightFor(me);
    const byId = new Map(topics.map((t) => [t.id, t]));
    const opts = { topicOf: (p: ReportPost) => byId.get(p.topicId), viewingAsUserId: me, submitterGroups: [] };
    // ทุกช่องของตัวกรอง: ช่องที่เป็นชุด ลองค่าที่เป็นไปได้ · ช่องเปิด/ปิด ลองเปิด
    const values = ["u1", "u5", "d1", "d2", "tag1"];
    let cases = 0;
    let hits = 0;
    for (const [key, v] of Object.entries(emptyPostFilters)) {
      const tries: unknown[] = typeof v === "boolean" ? [true] : values.map((x) => new Set([x]));
      for (const t of tries) {
        const filters = { ...emptyPostFilters, [key]: t } as PostFilters;
        const [l, f] = [light, posts].map((set) => filterPosts(set, filters, opts).map((p) => p.id)) as [string[], string[]];
        expect(l, `${key}=${t instanceof Set ? [...t].join() : String(t)}`).toEqual(f);
        cases++;
        if (f.length > 0 && f.length < posts.length) hits++;
      }
    }
    expect(cases).toBeGreaterThan(3);
    expect(hits).toBeGreaterThan(2);
  });

  it("จำนวนไฟล์กับลิงก์ในหัวแท็บ", () => {
    const light = lightFor(me);
    for (const t of topics) {
      const of = (set: ReportPost[]) => set.filter((p) => p.topicId === t.id);
      const files = (set: ReportPost[]) => collectFiles(of(set)).map((f) => `${f.postId}:${f.image.id}:${f.createdAt}`);
      const links = (set: ReportPost[]) => collectLinks(of(set)).map((l) => `${l.postId}:${l.url}`).sort();
      expect(files(light)).toEqual(files(posts));
      expect(links(light)).toEqual(links(posts));
      expect(files(posts).length * links(posts).length).toBeGreaterThan(0);
    }
  });
});

it("ส่งครบ/สาย/ขาด แดชบอร์ด และของค้าง เท่ากัน", () => {
  const light = lightFor("u0");
  const range = { from: new Date(2026, 5, 1), to: NOW };
  const all = { personId: "all", departmentId: "all" };
  const run = (set: ReportPost[]) => ({
    byUser: buildUserComplianceReports(topics, set, range),
    byUserPending: buildUserComplianceReports(topics, set, range, undefined, { countPending: true }),
    kpis: overallComplianceKpis(topics, set, range),
    today: todayComplianceSummary(topics, set),
    todayList: todayStatusEntries(topics, set),
    pending: pendingToday(topics, set),
    pie: reportKpiBuckets(topics, set, range, all),
    piePerson: reportKpiBuckets(topics, set, range, { personId: "u5", departmentId: "all" }),
    backlog: reportBacklogEntries(topics, set, range),
    missed: recentMissedReports(topics, set),
  });
  const full = run(posts);
  expect(run(light)).toEqual(full);
  // เท่ากันเพราะว่างทั้งคู่ = ไม่ได้พิสูจน์อะไร
  expect(full.today.postedToday).toBeGreaterThan(0);
  expect(full.kpis.totalPosts).toBeGreaterThan(0);
  expect(full.backlog.missed.length).toBeGreaterThan(0);
  expect(recentAttachmentIssues(topics, light, 100)).toEqual(recentAttachmentIssues(topics, posts, 100));
});

it("เนื้อหาที่ขอตาม id เท่าของเดิมทุกตัวอักษร", () => {
  for (let i = 0; i < posts.length; i += 500) {
    const want = posts.slice(i, i + 500);
    expect(feedPostsByIds(data, want.map((p) => p.id)).posts).toEqual(want);
  }
});

it("ปักหมุด/บันทึกไว้ มีชื่อโพสต์ และเห็นเฉพาะการบันทึกของตัวเอง", () => {
  const p = { ...(posts[0] as unknown as FeedItem), title: "ชื่อ", pinned: false, savedBy: ["u1", "u2"], unreadFor: ["u2", "u3"] };
  expect(lightPost(p, "u1")).toMatchObject({ title: "ชื่อ", savedBy: ["u1"] });
  expect(lightPost(p, "u1").unreadFor).toBeUndefined();
  expect(lightPost(p, "u3")).toMatchObject({ unreadFor: ["u3"] });
  expect(lightPost(p, "u3").title).toBeUndefined();
  expect(lightPost({ ...p, pinned: true }, "u3")).toMatchObject({ title: "ชื่อ", pinned: true });
});

it("ข้อมูลเก่าที่แก้ทีละรายการไม่ได้: คอมเมนต์ไม่มี id = ส่งเต็ม · โพสต์ไม่มี id / id ซ้ำ = ไม่รับ", () => {
  const p = { ...(posts[0] as unknown as FeedItem), replies: [{ body: "ไม่มี id" }] };
  expect(lightPost(p, "u1")).toBe(p);
  expect(() => feedIndex({ ...data, posts: [{ title: "x" }] }, "u1")).toThrow();
  expect(() => feedIndex({ ...data, posts: [posts[0], posts[0]] }, "u1")).toThrow();
});

it("ส่วนต่าง: ไม่เกิน 3 โพสต์ส่งเนื้อหา มากกว่านั้นส่งย่อ", () => {
  const delta = (n: number) => [{ arrays: { posts: { upsert: posts.slice(0, n), remove: [] } }, set: {}, unset: [] }] as unknown as Parameters<typeof lightDeltas>[0];
  expect(lightDeltas(delta(3), "u1")).toEqual(delta(3));
  expect((lightDeltas(delta(4), "u1")[0]!.arrays.posts!.upsert as FeedItem[]).every((p) => p.light)).toBe(true);
});

it("ขนาดที่ดาวน์โหลดตอนเปิด", () => {
  const full = JSON.stringify(data);
  const light = JSON.stringify(feedIndex(data, "u5"));
  const kb = (s: string) => `${Math.round(Buffer.byteLength(s) / 1024)} KB (gzip ${Math.round(gzipSync(s).length / 1024)} KB)`;
  console.log(`${POSTS} โพสต์: เต็ม ${kb(full)} · สารบัญ ${kb(light)}`);
  expect(Buffer.byteLength(light)).toBeLessThan(Buffer.byteLength(full) / 4);
});
