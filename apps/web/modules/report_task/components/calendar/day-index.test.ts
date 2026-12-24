import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "@/modules/report_task/types";
import { buildDayIndex, monthGridRange, sameRange } from "./day-index";

const ev = (id: string, type: string, start: string, end?: string) =>
  ({ id, title: id, type, start, end, allDay: true }) as unknown as CalendarEvent;

// กติกาเดิมก่อนทำดัชนี — ผลต้องเท่ากันทุกวัน
const oldItems = (events: CalendarEvent[], ymd: string) =>
  events.filter((e) => {
    if (e.type === "holiday") return false;
    const start = e.start.slice(0, 10);
    const endRaw = e.end ? e.end.slice(0, 10) : start;
    const end = endRaw > start ? endRaw : start;
    return end === start ? ymd === start : ymd >= start && ymd < end;
  });
const oldHoliday = (events: CalendarEvent[], ymd: string) =>
  events.find((e) => e.type === "holiday" && ymd >= e.start.slice(0, 10) && ymd < e.end.slice(0, 10));

describe("buildDayIndex", () => {
  const events = [
    ev("span", "leave", "2026-11-29", "2026-12-03"),
    ev("task", "task", "2026-12-01", "2026-12-01"),
    ev("oneday", "dayoff", "2026-12-01", "2026-12-02"),
    ev("hol", "holiday", "2026-12-05", "2026-12-06"),
    ev("hol-zero", "holiday", "2026-12-10", "2026-12-10"),
    ev("noend", "todo", "2026-12-01"),
    ev("backward", "meeting", "2026-12-02T09:00:00", "2026-12-01T10:00:00"),
    ev("timed", "meeting", "2026-12-31T22:00:00", "2027-01-02T01:00:00"),
    ev("long", "leave", "2020-01-01", "9999-12-31"),
  ];
  const index = buildDayIndex(events);

  it("ได้รายการและลำดับเท่ากติกาเดิมทุกวัน", () => {
    for (let d = new Date("2026-11-25T00:00:00Z"); d < new Date("2027-01-06T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
      const ymd = d.toISOString().slice(0, 10);
      expect(index.itemsOn(ymd).map((e) => e.id), ymd).toEqual(oldItems(events, ymd).map((e) => e.id));
      expect(index.holidayOn(ymd)?.id, ymd).toBe(oldHoliday(events, ymd)?.id);
    }
  });
});

describe("monthGridRange", () => {
  it.each([
    [2026, 11, "2026-11-29", "2027-01-03", 5],
    [2026, 7, "2026-07-26", "2026-09-06", 6],
    [2026, 1, "2026-02-01", "2026-03-01", 4],
  ])("%i/%i", (y, m, start, end, weeks) => {
    const r = monthGridRange(new Date(y, m, 15, 13));
    expect(r.start.toLocaleDateString("en-CA")).toBe(start);
    expect(r.end.toLocaleDateString("en-CA")).toBe(end);
    expect(r.weeks).toBe(weeks);
  });
  it("sameRange เทียบเวลา ไม่ใช่ตัวอ้างอิง", () => {
    expect(sameRange(monthGridRange(new Date(2026, 11, 1)), monthGridRange(new Date(2026, 11, 24)))).toBe(true);
  });
});
