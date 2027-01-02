import type OpenAI from "openai";
import { DRAFT_TOOLS } from "./assistant-draft-tools";

/**
 * รายการเครื่องมือที่ผู้ช่วย AI เรียกได้ (TOR แถว 55) — ไฟล์นี้ไม่แตะฐานข้อมูล ใช้สร้างเอกสาร docs/api/llm-tools.* ได้ตรง ๆ
 * แก้ที่นี่แล้วรัน: cd apps/web && npx tsx scripts/gen-llm-tools-doc.ts (เทสต์ company-ai-tools.test.ts จะล้มถ้าลืม)
 */
type Tool = OpenAI.Responses.FunctionTool;

const day = { type: "string", description: "YYYY-MM-DD (ค.ศ.) ว่าง = ใช้ค่าเริ่มต้น 30 วันล่าสุด" };

const TOOLS: OpenAI.Responses.FunctionTool[] = [
  fn("search_reports", "ค้นรายงานจากห้องรายงาน (daily/weekly/monthly และห้องอื่น) ตามช่วงวัน คำค้น คน หรือห้อง — คืนข้อความรายงานแบบย่อ + ความคิดเห็นใต้รายงาน", {
    from: day, to: day, keyword: str("คำที่ต้องมีในรายงาน เช่น HS2, สินเชื่อ"), person: str("ชื่อคนส่ง (บางส่วนก็ได้)"), room: str("ชื่อห้อง (บางส่วนก็ได้)"),
    tag: str("ชื่อแท็กที่ติดไว้กับรายงาน (บางส่วนก็ได้) เช่น ซ่อมปั๊มน้ำ"),
    page: { type: "integer", description: "หน้าที่ 1–3 (หน้าละ 80 ฉบับ ใหม่สุดก่อน) ใช้เมื่อหน้าแรกบอกว่ามีอีก" },
  }),
  fn("count_mentions", "นับว่าเรื่อง/คำนี้ถูกพูดถึงในรายงานและแชทกลุ่มกี่ครั้ง แยกตามเดือน/สัปดาห์/คน/ห้อง พร้อมวันแรก-วันล่าสุดและตัวอย่างสั้น ๆ — ใช้ก่อนเสมอกับคำถามแบบ 'กี่ครั้ง' 'บ่อยแค่ไหน' 'ช่วงไหน' 'ใครพูดถึง' หรือช่วงเวลายาว (ย้อนได้ 3 ปี) ถูกกว่าอ่านรายงานทีละฉบับมาก", {
    keyword: str("คำที่ต้องการนับ เช่น HS2, เครื่องเกลือ, น้ำรั่ว (จำเป็น)"), from: day, to: day, by: str("month | week | person | room (ค่าเริ่มต้น month)"),
  }),
  fn("report_summaries", "สรุปรายรอบที่ AI ทำเก็บไว้แล้ว (ด่วน/รอ Boss/ค้าง/รายคน) — สั้นกว่ารายงานเต็ม ถูกกว่า เหมาะดูภาพรวมหลายวัน/หลายเดือน (เก็บถาวรตั้งแต่เปิดใช้สรุป)", { from: day, to: day }),
  fn("search_group_chat", "ค้นข้อความในห้องแชทกลุ่ม (ไม่รวมแชทส่วนตัว)", {
    from: day, to: day, keyword: str("คำในข้อความ"), person: str("ชื่อคนพิมพ์"), room: str("ชื่อห้องแชท"),
  }),
  fn("tasks", "งาน/โปรเจกต์บนบอร์ดงาน: ใครทำอะไร สถานะ กำหนดส่ง เลยกำหนด", {
    status: str("todo | in_progress | review | done | overdue (เลยกำหนดยังไม่เสร็จ) | open (ทุกอันที่ยังไม่เสร็จ)"), person: str("ชื่อผู้รับผิดชอบหรือคนสั่ง"), keyword: str("คำในชื่องาน"),
    tag: str("ป้ายของงาน: ชื่อหมวดงานหรือชื่อโปรเจกต์ (บางส่วนก็ได้)"),
    from: day, to: day,
  }),
  fn("work_orders", "ใบแจ้งซ่อม / PM ของบ้าน: เรื่องอะไร บ้านไหน ใครรับ สถานะ กำหนดเสร็จ", {
    from: day, to: day, status: str("open | in_progress | completed | cancelled | ว่าง=ทั้งหมด"), keyword: str("คำในหัวข้อ/เลขใบ"), house: str("ชื่อบ้าน"), person: str("ชื่อผู้รับผิดชอบ"),
    category: str("หมวดบ้านหรือหมวดอุปกรณ์ (บางส่วนก็ได้) เช่น แอร์"),
    tag: str("แท็กที่ติดไว้กับใบแจ้งซ่อม (บางส่วนก็ได้)"),
  }),
  fn("purchases_expenses", "ใบสั่งซื้อ (PR/PO) และค่าใช้จ่ายซ่อมบำรุง: ซื้ออะไร เท่าไร บ้านไหน รวมยอด", { from: day, to: day, keyword: str("คำในรายการ"), house: str("ชื่อบ้าน") }),
  fn("money_requests", "คำขอเบิกเงิน / เงินทดรอง / OT / เงินสดย่อย: ใครขอ เท่าไร อนุมัติหรือยัง", {
    from: day, to: day, kind: str("ชนิด เช่น ot, advance, reimburse (ว่าง=ทั้งหมด)"), status: str("สถานะ (ว่าง=ทั้งหมด)"), person: str("ชื่อคนขอ/ผู้รับเงิน"),
  }),
  fn("attendance", "การลงเวลาเข้างาน: สาย ขาด ไม่ได้ลงเวลา วันลา รายคน (สรุปต่อคน)", { from: day, to: day, person: str("ชื่อพนักงาน") }),
  fn("leave", "ใบลา/วันหยุด: ใครลา วันไหน ประเภท สถานะ — ลาล่วงหน้าค้นได้ (from/to เป็นวันในอนาคตได้ · ไม่ใส่ = ย้อน 30 วันถึงอีก 180 วัน)", { from: day, to: day, person: str("ชื่อพนักงาน"), status: str("APPROVED | SUBMITTED (รออนุมัติ) | ว่าง=ทั้งหมด") }),
  fn("salary", "เงินเดือน/ค่าแรงรายงวด: รายได้รวม หักรวม ภาษี ประกันสังคม รับสุทธิ ต่อคน และยอดรวมของงวด (ไม่มีเลขบัญชี)", {
    period: str("งวด YYYY-MM (ว่าง = งวดล่าสุด)"), person: str("ชื่อพนักงาน"),
  }),
  fn("scores", "คะแนนประเมิน/คะแนนที่ถูกหัก: ใครโดนหักเรื่องอะไร รวมกี่คะแนน", { from: day, to: day, person: str("ชื่อพนักงาน") }),
  fn("people", "รายชื่อพนักงานทั้งหมดและแผนก — ใช้ตอนไม่แน่ใจชื่อหรือทีม", {}),
  fn("system_guide", "คู่มือใช้งานระบบ SmartBoss: ฟังก์ชันนี้คืออะไร อยู่หน้าไหน เปิดปิดตรงไหน ตั้งค่ายังไง (เหมือนกันทุกบริษัท) — ใช้กับคำถามวิธีใช้ระบบ ไม่ใช่กฎของบริษัท", { query: str("สิ่งที่ต้องการรู้ (จำเป็น)") }),
  fn("app_pages", "รายชื่อหน้าต่าง ๆ ในระบบ SmartBoss ที่ Boss เปิดได้ (ชื่อ + ลิงก์) — ใช้ตอนต้องพา Boss ไปหน้าไหน เช่น 'ไปหน้าเงินเดือน' 'ดูใบแจ้งซ่อมทั้งหมดที่ไหน'", {}),
];
/** ค้นด้วยความหมาย — มีเมื่อเปิด SEMANTIC_SEARCH=1 เท่านั้น */
const SEMANTIC_TOOL =
  fn("semantic_search", "ค้นรายงานที่ความหมายใกล้เคียง แม้ใช้คำต่างกัน (เช่น 'กลับก่อนเลิกงาน' พบ 'ออกก่อนเวลา') — ใช้เมื่อค้นด้วยคำแล้วไม่พบ หรือถามเป็นเรื่องราว", {
    query: str("สิ่งที่ต้องการหา เป็นประโยคธรรมดา"), from: day, to: day,
  });
/** ค้นข้อความในไฟล์บริษัท (TOR แถว 50, 51, 111, 112) — มีเมื่อเปิด SEMANTIC_SEARCH=1 และคนถามเข้าไฟล์บริษัทได้ */
const FILES_TOOL =
  fn("search_company_files", "ค้นเนื้อหาในไฟล์บริษัท (นโยบาย ระเบียบ คู่มือ ข้อบังคับ เอกสาร PDF/Word/Excel/ข้อความ) ตามความหมาย แม้ใช้คำต่างกัน — คืนชื่อไฟล์ ลิงก์ และข้อความตอนที่เกี่ยวข้อง ใช้เมื่อถามกฎ ระเบียบ ขั้นตอน หรือสิ่งที่เขียนไว้ในเอกสาร", {
    query: str("สิ่งที่ต้องการหา เป็นประโยคธรรมดา (จำเป็น)"), file: str("ชื่อไฟล์ (บางส่วนก็ได้) ถ้าต้องการค้นเฉพาะไฟล์นั้น"),
  });
function fn(name: string, description: string, props: Record<string, unknown>): OpenAI.Responses.FunctionTool {
  return { type: "function", name, description, parameters: { type: "object", properties: props, additionalProperties: false }, strict: false };
}
function str(description: string) {
  return { type: "string", description };
}

/** เครื่องมือที่ส่งให้ AI ในคำถามหนึ่ง */
export function companyTools(on: { semantic: boolean; files: boolean }): Tool[] {
  return on.semantic ? [...TOOLS, SEMANTIC_TOOL, ...(on.files ? [FILES_TOOL] : [])] : TOOLS;
}

/* ───────── เอกสาร ───────── */

const CONDITION: Record<string, string> = {
  semantic_search: "มีเมื่อตั้ง SEMANTIC_SEARCH=1",
  search_company_files: "มีเมื่อตั้ง SEMANTIC_SEARCH=1 และคนถามมีสิทธิ์เข้าไฟล์บริษัท",
  ...Object.fromEntries(DRAFT_TOOLS.map((t) => [t.name, "บริษัทเปิด \"ให้ AI ร่างรายการ\" (ปิดเป็นค่าเริ่มต้น) และคนถามมีสิทธิ์ทำเรื่องนั้นเอง · ร่างเท่านั้น คนต้องกดยืนยัน"])),
};

/** เนื้อเอกสารจากรายการจริง — สคริปต์สร้างและเทสต์ใช้ตัวเดียวกัน */
export function llmToolsDoc(): { json: string; md: string } {
  const tools = [...companyTools({ semantic: true, files: true }), ...DRAFT_TOOLS].map((t) => ({
    name: t.name,
    description: t.description ?? "",
    ...(CONDITION[t.name] ? { availableWhen: CONDITION[t.name] } : {}),
    parameters: t.parameters,
  }));
  const cell = (v: string) => v.replace(/\|/g, "\\|").replace(/\s+/g, " ");
  const md = [
    "# เครื่องมือที่ผู้ช่วย AI เรียกได้",
    "",
    "สร้างจากโค้ด ห้ามแก้มือ: `cd apps/web && npx tsx scripts/gen-llm-tools-doc.ts` · ต้นทาง `apps/web/modules/report_task/lib/boss-brief/company-ai-tools.ts`",
    "",
    "ใช้ผ่าน `POST /api/ai-assistant` (Boss) AI เลือกเรียกเอง ผลเป็นข้อมูลของบริษัทที่ล็อกอินเท่านั้น ทุกช่องไม่บังคับเว้นแต่เขียนว่าจำเป็น",
    "",
    "พนักงาน (เมื่อบริษัทเปิด) ใช้ชุดแยกที่กรองตามสิทธิ์ของคนถาม ดู `staff-tools.ts` · เครื่องมือ draft_* ทำได้แค่ร่าง การยืนยันคือคนกดปุ่ม (`POST /api/ai-assistant/draft`) AI เรียกไม่ได้",
    ...tools.flatMap((t) => {
      const props = Object.entries((t.parameters as { properties: Record<string, { type: string; description?: string }> }).properties);
      return [
        "",
        `## ${t.name}`,
        "",
        t.description,
        ...(t.availableWhen ? ["", `เงื่อนไข: ${t.availableWhen}`] : []),
        "",
        ...(props.length ? ["| ช่อง | ชนิด | คำอธิบาย |", "|---|---|---|", ...props.map(([k, p]) => `| ${k} | ${p.type} | ${cell(p.description ?? "")} |`)] : ["ไม่มีช่องให้ใส่"]),
      ];
    }),
    "",
  ].join("\n");
  return { json: JSON.stringify({ tools }, null, 2) + "\n", md };
}
