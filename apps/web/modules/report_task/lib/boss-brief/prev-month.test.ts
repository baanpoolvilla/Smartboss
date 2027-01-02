import { expect, test } from "vitest";
import { prevMonthOf } from "./types";

test("เดือนก่อนหน้า ข้ามปีได้", () => {
  expect(prevMonthOf("2027-01")).toBe("2026-12");
  expect(prevMonthOf("2026-11")).toBe("2026-10");
  expect(prevMonthOf("2026-10")).toBe("2026-09");
});
