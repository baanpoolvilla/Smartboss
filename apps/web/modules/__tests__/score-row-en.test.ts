import test from "node:test";
import assert from "node:assert/strict";
import { enRowSpec } from "../../app/(shell)/hr/my-score/en-row";

// ประโยคประกอบแบบเดียวกับ app/(shell)/hr/my-score/row-actions.ts
const deadline = "ขอได้ถึง 25 ต.ค. 23:59";
const due = deadline.replace("ขอได้", "");
const wait = (sub: string) => enRowSpec({ status: { tone: "wait", text: "⏳ รอพิจารณา", sub } }).status!;

test("สถานะใต้รายการที่โดนหักเป็นอังกฤษครบ", () => {
  assert.deepEqual(wait(`CEO สมชาย · ต้องอนุมัติ${due}`), { tone: "wait", text: "⏳ Waiting for review", sub: "CEO สมชาย · approve by 25 Oct 23:59" });
  assert.equal(wait(`รอ HR / CEO · ต้องอนุมัติ${due}`).sub, "Waiting for HR / CEO · approve by 25 Oct 23:59");
  assert.equal(wait(`ส่งได้${due} · ส่งแล้วได้คืน 3 คะแนน`).sub, "Send by 25 Oct 23:59 · 3 points returned once sent");
  assert.equal(
    wait("ห้องปิดรับวันนี้ 18:00 น. ถ้าไม่ส่งจะเปลี่ยนเป็นไม่ส่งรายงาน").sub,
    "The room closes today at 18:00. If not sent it becomes “Report not sent”",
  );
});

test("เหตุผลที่คนพิมพ์และโน้ตไม่ถูกแปล · ค่าเหตุผลที่ส่งกลับยังเป็นไทย", () => {
  assert.equal(wait("หลักฐานไม่พอ").sub, "หลักฐานไม่พอ");
  const out = enRowSpec({
    deadline,
    open: { kind: "score", eventId: "1", label: "ใบงานเกินกำหนด", title: "ซ่อมแอร์", points: -3, day: "2026-10-01", approverText: "คนเปิดใบงาน (หรือ CEO)", reasonTags: ["อื่น ๆ"] },
  });
  assert.equal(out.deadline, "by 25 Oct 23:59");
  assert.ok(out.open?.kind === "score");
  assert.equal(out.open.label, "Work order overdue");
  assert.equal(out.open.title, "ซ่อมแอร์");
  assert.equal(out.open.approverText, "Work order opener (or CEO)");
  assert.deepEqual(out.open.reasonTags, ["อื่น ๆ"]);
  assert.equal(out.open.reasonLabels?.["อื่น ๆ"], "Other");
});
