import { NextResponse, type NextRequest } from "next/server";
import { getSession, hasPermission } from "@smartboss/auth";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { listExpenses, listExpensesForMonth } from "@/modules/maintenance/data/expenses";
import { listProperties } from "@/modules/maintenance/data/properties";
import { listWorkOrders } from "@/modules/maintenance/data/work-orders";
import { listPmTitles } from "@/modules/maintenance/data/pm";
import {
  costTypeLabel,
  paidByLabel,
  categoryLabel,
  THAI_MONTHS,
} from "@/modules/maintenance/lib/expense";

export const runtime = "nodejs";

function csvCell(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

/** YYYY-MM-DD → วันที่ UTC เที่ยงคืน (คอลัมน์ expense_date เป็น date — ขอบเขตเดียวกับ listExpensesForMonth) */
function parseDay(v: string | null): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const thDate = (d: Date) => `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;

/**
 * CSV รายงานค่าใช้จ่าย — โครงเดียวกับ _exportReport ของ ChangYai
 *   ?year=&month=            รายเดือน (เดิม)
 *   ?from=&to=               ช่วงวันที่ (YYYY-MM-DD ใส่ฝั่งเดียวก็ได้)
 *   ?all=1                   ตั้งแต่เริ่มระบบ
 *   &property=<id>&property=<id>  เฉพาะบ้านที่เลือก (ไม่ใส่ = ทุกบ้าน) · &cat=<id หมวด>
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session?.orgId || !hasPermission(session, MAINT_PERMS.expenseView)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const orgId = session.orgId;

  const { searchParams } = new URL(req.url);
  const now = new Date();
  const year = Number(searchParams.get("year")) || now.getFullYear();
  const month = Number(searchParams.get("month")) || now.getMonth() + 1;
  const cat = searchParams.get("cat");

  const from = parseDay(searchParams.get("from"));
  const to = parseDay(searchParams.get("to"));
  const rangeMode = searchParams.get("all") === "1" || !!from || !!to;
  const propertyIds = searchParams.getAll("property").filter(Boolean);

  const [rawExpenses, properties, workOrders] = await Promise.all([
    rangeMode
      ? listExpenses(orgId, {
          ...(from ? { from } : {}),
          // to เป็นวันสุดท้ายที่นับรวม — listExpenses ใช้ lt จึงบวกอีกหนึ่งวัน
          ...(to ? { to: new Date(to.getTime() + 86_400_000) } : {}),
        })
      : listExpensesForMonth(orgId, year, month),
    listProperties(orgId),
    listWorkOrders(orgId),
  ]);
  const expenses = propertyIds.length > 0 ? rawExpenses.filter((e) => e.propertyId && propertyIds.includes(e.propertyId)) : rawExpenses;
  if (rangeMode) expenses.sort((a, b) => a.expenseDate.getTime() - b.expenseDate.getTime());
  const pms = await listPmTitles(orgId, [...new Set(expenses.map((e) => e.pmScheduleId).filter((x): x is string => !!x))]);

  const propNames: Record<string, string> = Object.fromEntries(
    properties.map((p) => [p.id, p.name])
  );
  const woTitles: Record<string, string> = Object.fromEntries(
    workOrders.map((w) => [w.id, w.title])
  );
  const pmTitles: Record<string, string> = Object.fromEntries(
    pms.map((p) => [p.id, p.title])
  );

  /*
   * cat = id ของหมวด (เดิมเป็น prefix ของชื่อบ้าน)
   *
   * ต้องกรองด้วยเกณฑ์เดียวกับหน้าค่าใช้จ่ายเป๊ะ ๆ ไม่งั้นตัวเลขในไฟล์ที่ export
   * ออกไปจะไม่ตรงกับที่เห็นบนจอ ซึ่งเป็นข้อมูลที่เอาไปทำบัญชีต่อ
   */
  const propCat: Record<string, string | null> = Object.fromEntries(
    properties.map((p) => [p.id, p.categoryId])
  );
  const filtered = cat
    ? expenses.filter((e) =>
        e.propertyId ? propCat[e.propertyId] === cat : false
      )
    : expenses;

  const propName = (pid: string) =>
    pid === "unknown" ? "ไม่ระบุบ้าน" : (propNames[pid] ?? "ไม่ทราบชื่อ");

  // จัดกลุ่มตามบ้าน (ลำดับตามที่พบครั้งแรก เหมือนของเดิม)
  const byProp = new Map<string, typeof filtered>();
  for (const e of filtered) {
    const pid = e.propertyId ?? "unknown";
    if (!byProp.has(pid)) byProp.set(pid, []);
    byProp.get(pid)!.push(e);
  }

  const monthLabel = rangeMode
    ? from || to
      ? `${from ? thDate(from) : "เริ่มระบบ"} - ${to ? thDate(to) : "ปัจจุบัน"}`
      : "ตั้งแต่เริ่มระบบ"
    : `${THAI_MONTHS[month]} ${year}`;
  const scope =
    propertyIds.length > 0 ? ` (${propertyIds.length} บ้านที่เลือก)` : cat ? " (เฉพาะหมวดที่เลือก)" : "";
  const lines: string[] = [];
  lines.push(`รายงานค่าใช้จ่าย${rangeMode ? "" : "รายเดือน"} - ${monthLabel}${scope}`);
  lines.push("");
  lines.push(
    "บ้าน,รายการ,ประเภท,ประเภทค่าใช้จ่าย,รับผิดชอบโดย,อ้างอิง,วันที่,จำนวนเงิน (บาท)"
  );

  let grand = 0;
  for (const [pid, items] of byProp) {
    for (const e of items) {
      const amount = Number(e.amount);
      grand += amount;
      const desc = e.isNoExpense
        ? "ไม่มีค่าใช้จ่าย"
        : (e.description ?? categoryLabel(e.category));
      const catLabel = e.isNoExpense
        ? "ไม่มีค่าใช้จ่าย"
        : categoryLabel(e.category);
      const ref = e.workOrderId
        ? (woTitles[e.workOrderId] ?? e.workOrderId)
        : e.pmScheduleId
          ? (pmTitles[e.pmScheduleId] ?? e.pmScheduleId)
          : "";
      const date = thDate(new Date(e.expenseDate));
      lines.push(
        [
          csvCell(propName(pid)),
          csvCell(desc),
          csvCell(catLabel),
          csvCell(costTypeLabel(e.costType)),
          csvCell(paidByLabel(e.paidBy)),
          csvCell(ref),
          csvCell(date),
          amount.toFixed(2),
        ].join(",")
      );
    }
  }

  lines.push("");
  lines.push(
    [csvCell(rangeMode ? "รวมทั้งหมด" : "รวมทั้งเดือน"), "", "", "", "", "", "", grand.toFixed(2)].join(",")
  );

  // สรุปตามบ้าน
  lines.push("");
  lines.push("สรุปตามบ้าน");
  lines.push("บ้าน,จำนวนรายการ,รวมเงิน (บาท)");
  for (const [pid, items] of byProp) {
    const total = items.reduce((s, e) => s + Number(e.amount), 0);
    lines.push(
      [csvCell(propName(pid)), String(items.length), total.toFixed(2)].join(",")
    );
  }

  // สรุปตามเดือน (เฉพาะช่วงยาว — รายเดือนปกติมีเดือนเดียว ไม่ต้องสรุป)
  if (rangeMode) {
    lines.push("");
    lines.push("สรุปตามเดือน");
    lines.push("เดือน,จำนวนรายการ,รวมเงิน (บาท)");
    const byMonth = new Map<string, { n: number; total: number }>();
    for (const e of filtered) {
      const d = new Date(e.expenseDate);
      const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const cur = byMonth.get(k) ?? { n: 0, total: 0 };
      byMonth.set(k, { n: cur.n + 1, total: cur.total + Number(e.amount) });
    }
    for (const k of [...byMonth.keys()].sort()) {
      const v = byMonth.get(k)!;
      lines.push([k, String(v.n), v.total.toFixed(2)].join(","));
    }
  }

  // สรุปตามผู้รับผิดชอบ
  lines.push("");
  lines.push("สรุปตามผู้รับผิดชอบ");
  lines.push("รับผิดชอบโดย,จำนวนรายการ,รวมเงิน (บาท)");
  const byPaidBy = new Map<string, typeof filtered>();
  for (const e of filtered) {
    const k = paidByLabel(e.paidBy);
    if (!byPaidBy.has(k)) byPaidBy.set(k, []);
    byPaidBy.get(k)!.push(e);
  }
  for (const [k, items] of byPaidBy) {
    const total = items.reduce((s, e) => s + Number(e.amount), 0);
    lines.push([csvCell(k), String(items.length), total.toFixed(2)].join(","));
  }

  // BOM ให้ Excel อ่านภาษาไทยถูก
  const csv = "﻿" + lines.join("\r\n");
  const fileName = rangeMode
    ? `รายงานค่าใช้จ่าย_${monthLabel.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "")}.csv`
    : `รายงานค่าใช้จ่าย_${THAI_MONTHS[month]}_${year}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
