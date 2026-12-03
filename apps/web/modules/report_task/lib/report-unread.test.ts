import { describe, expect, it } from "vitest";
import type { ReportPost } from "@/modules/report_task/store/report-feed-store";
import { answeredAfter, unreadSnapshot } from "./report-unread";

const at = (n: number) => new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString();
const reply = (id: string, authorId: string, n: number, unread = false) => ({ id, authorId, body: "", createdAt: at(n), unreadFor: unread ? ["ME"] : [] });
const post = (id: string, n: number, unread: boolean, replies: unknown[] = [], authorId = "A") =>
  ({ id, topicId: "t", authorId, createdAt: at(n), unreadFor: unread ? ["ME"] : [], replies }) as unknown as ReportPost;

describe("จุดแรกที่ยังไม่อ่าน", () => {
  it("โพสต์ใหม่ 10 อัน → อันแรก", () => {
    const posts = [post("p0", 0, false), ...Array.from({ length: 10 }, (_, i) => post(`p${i + 1}`, i + 1, true))];
    expect(unreadSnapshot(posts, "ME").first).toEqual({ postId: "p1", replyId: null });
  });
  it("อ่านหมดแล้ว → ไม่มี NEW", () => expect(unreadSnapshot([post("a", 1, false), post("b", 2, false)], "ME").first).toBeNull());
  it("เคสในรูป: ตอบไปแล้ว มีคนตอบต่อ → NEW ที่คำตอบใหม่ ไม่ใช่ที่โพสต์", () => {
    const posts = [post("p", 1, true, [reply("r1", "B", 2), reply("mine", "ME", 4), reply("r2", "B", 5, true)])];
    const s = unreadSnapshot(posts, "ME");
    expect(s.first).toEqual({ postId: "p", replyId: "r2" });
    expect([...s.unreadIds]).toEqual(["r2"]);
  });
  it("โพสต์ที่อ่านแล้ว (ไม่ได้ตอบ) มีคำตอบแรกเข้ามา → NEW ที่คำตอบ", () => {
    const posts = [post("p", 1, true, [reply("r", "B", 9, true)]), post("later", 5, false)];
    expect(unreadSnapshot(posts, "ME").first).toEqual({ postId: "p", replyId: "r" });
  });
  it("โพสต์ใหม่ที่มีคนตอบแล้ว → NEW ที่โพสต์", () => {
    const posts = [post("old", 1, false), post("p", 5, true, [reply("r", "B", 6, true)])];
    expect(unreadSnapshot(posts, "ME").first).toEqual({ postId: "p", replyId: null });
  });
  it("โพสต์ของเราเอง มีคนมาตอบ → NEW ที่คำตอบ", () => {
    expect(unreadSnapshot([post("p", 1, true, [reply("r", "B", 2, true)], "ME")], "ME").first).toEqual({ postId: "p", replyId: "r" });
  });
  it("กด 'ทำเป็นยังไม่อ่าน' เอง → NEW ที่โพสต์นั้น", () => {
    expect(unreadSnapshot([post("p", 1, true), post("q", 2, false)], "ME").first).toEqual({ postId: "p", replyId: null });
  });
  it("คำตอบใหม่ในโพสต์เก่า + โพสต์ใหม่ → อันบนสุดก่อน", () => {
    const posts = [post("old", 1, true, [reply("r", "B", 9, true)]), post("mid", 2, false), post("new", 8, true)];
    const s = unreadSnapshot(posts, "ME");
    expect(s.first?.replyId).toBe("r");
    expect(s.targets.map((t) => t.postId)).toEqual(["old", "new"]);
  });
  it("โพสต์เก่าไกลเกิน 100 → เปิดที่โพสต์ใหม่แทน", () => {
    const posts = [post("old", 0, true, [reply("r", "B", 500, true)]), ...Array.from({ length: 120 }, (_, i) => post(`m${i}`, i + 1, false)), post("new", 400, true)];
    const s = unreadSnapshot(posts, "ME");
    expect(s.first?.postId).toBe("new");
    expect(s.targets[0]?.postId).toBe("old");
  });
  it("ตอบหรือโพสต์ต่อแล้ว NEW หาย", () => {
    const a = [post("p", 1, true, [reply("r", "B", 2, true)])];
    expect(answeredAfter(a, { postId: "p", replyId: "r" }, "ME")).toBe(false);
    a[0]!.replies.push(reply("m", "ME", 3) as never);
    expect(answeredAfter(a, { postId: "p", replyId: "r" }, "ME")).toBe(true);
    expect(answeredAfter([post("p", 1, true), post("m", 2, false, [], "ME")], { postId: "p", replyId: null }, "ME")).toBe(true);
  });
});
