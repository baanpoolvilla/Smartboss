import { describe, expect, it } from "vitest";
import { DEFAULT_SCORE_PERIOD } from "@/lib/score-period";
import { summarizableMonths, summarizeScores } from "@/lib/grade-summary";

const card = (userId: string, score: number) => ({ userId, name: userId, score, grade: "-" });

describe("summarizeScores", () => {
  it("เฉลี่ยเฉพาะเดือนที่เลือก", () => {
    const rows = summarizeScores(
      DEFAULT_SCORE_PERIOD,
      [
        { month: "2026-10", cards: [card("a", 80)] },
        { month: "2026-11", cards: [card("a", 91)] },
      ],
      new Map(),
    );
    expect(rows[0]).toMatchObject({ months: 2, sum: 171, average: 85.5 });
  });

  it("คนเข้าใหม่ไม่นับเดือนก่อนมาทำงาน", () => {
    const rows = summarizeScores(
      DEFAULT_SCORE_PERIOD,
      [
        { month: "2026-10", cards: [card("new", 100)] },
        { month: "2026-12", cards: [card("new", 70)] },
      ],
      new Map([["new", new Date("2026-11-30T03:00:00Z")]]),
    );
    expect(rows[0]).toMatchObject({ months: 1, average: 70 });
    expect(rows[0]!.byMonth["2026-10"]).toBeUndefined();
  });
});

describe("summarizableMonths", () => {
  it("ไม่รวมเดือนอนาคตและเดือนก่อนเริ่มนับคะแนน", () => {
    expect(summarizableMonths(DEFAULT_SCORE_PERIOD, 2026, "2026-12", new Date("2026-09-30T17:00:00Z"))).toEqual(["2026-10", "2026-11", "2026-12"]);
  });
});
