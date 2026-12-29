import { describe, expect, it } from "vitest";

import { cleanPlaceName, groupByPlace, inPlace, NO_PLACES, pickPlace, UNASSIGNED, type Places } from "./places";

const places: Places = { places: [{ id: "p", name: "พัทยา" }, { id: "b", name: "บางแสน" }], of: { e1: "b", e2: "p", e3: "gone" } };
const rows = ["e1", "e2", "e3", "e4", null];
const emp = (r: string | null) => r;

describe("สถานที่ของคนงาน", () => {
  it("ยังไม่ตั้งสถานที่ = กลุ่มเดียวไม่มีหัว และไม่กรองอะไร", () => {
    expect(groupByPlace(NO_PLACES, rows, emp)).toEqual([{ id: null, name: null, rows }]);
    expect(pickPlace(NO_PLACES, "p")).toBe("");
  });
  it("จัดกลุ่มตามลำดับสถานที่ คนไม่มีสถานที่อยู่ท้าย", () => {
    expect(groupByPlace(places, ["e1", "e2", "e4", null], emp).map((g) => [g.id, g.rows])).toEqual([["p", ["e2"]], ["b", ["e1"]], [UNASSIGNED, ["e4", null]]]);
  });
  it("กรองตามที่เลือก", () => {
    expect(inPlace(places, rows, emp, "p")).toEqual(["e2"]);
    expect(inPlace(places, rows, emp, UNASSIGNED)).toEqual(["e4", null]);
    expect(inPlace(places, rows, emp, "")).toEqual(rows);
  });
  it("สถานที่ที่ไม่มีแล้วใน URL = ดูทั้งหมด", () => {
    expect(pickPlace(places, "zzz")).toBe("");
    expect(pickPlace(places, "b")).toBe("b");
  });
  it("ชื่อ: ตัดช่องว่างเกิน", () => {
    expect(cleanPlaceName("  บาง   แสน ")).toBe("บาง แสน");
  });
});
