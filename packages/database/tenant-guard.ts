import { Prisma } from "@prisma/client";
import { activeCrossOrgReason } from "./cross-org";

/**
 * ─────────────────────────────────────────────────────────────────────────
 *  Tenant isolation guard (row-level multi-tenancy safety net)
 * ─────────────────────────────────────────────────────────────────────────
 *  Smartboss เก็บทุกบริษัทไว้ในฐานเดียวกัน แยกกันด้วยคอลัมน์ `orgId` เท่านั้น
 *  (shared-database, row-level tenancy) ความปลอดภัยจึงขึ้นกับ "ทุก query ที่
 *  แตะตารางของบริษัทต้องกรอง orgId เสมอ" ถ้าพลาดที่เดียว = ข้อมูลรั่วข้ามบริษัท
 *
 *  ส่วนขยายนี้เป็น "การ์ด" ชั้นสุดท้าย: ดักทุก query ที่วิ่งเข้าโมเดลที่มี orgId
 *  แล้วถ้าไม่พบเงื่อนไข orgId จะเตือน (หรือ throw เมื่อเปิดโหมดเข้ม) — กันลืม
 *  ไม่ใช่แทนการกรองในโค้ด
 *
 *  โหมด (ผ่าน env TENANT_GUARD):
 *    "off"    = ปิด (ไม่ตรวจ)
 *    "warn"   = ค่าเริ่มต้น — log ข้อผิดพลาดแต่ปล่อย query ผ่าน (ไม่พังของเดิม)
 *    "strict" = throw ทันที — แนะนำเปิดใน dev/CI เพื่อจับจุดที่ลืมกรอง
 *
 *  ⚠ ALLOWLIST ด้านล่างสร้างจากการสแกน prisma schema (โมเดลที่มี orgId) — เพิ่ม
 *  โมเดลใหม่ที่มี orgId ต้องมาต่อรายการนี้ด้วย (มีเทสต์เตือนไว้ใน tenant-guard.test.ts)
 */

/** โมเดล (ชื่อ PascalCase ตามที่ Prisma ส่งใน query extension) ที่ผูกกับ orgId */
export const TENANT_SCOPED_MODELS = new Set<string>([
  // core
  "User", "Role", "Department", "Notification", "OrgModule", "SecuritySetting",
  "PerformanceEvent", "PerformanceSetting", "DocumentCounter", "ExampleItem",
  "DayOffQuotaSetting", "EmployeeDayOffQuota", "EmployeeDayOffQuotaDefault", "InternPayment",
  "WebPushSubscription", "AppInstall", "NotificationPreference", "BillingPayment", "SearchVector", "ErrorLog",
  // report_task
  "ReportTask", "ReportTaskCollection", "ReportTaskStore", "ReportBossBrief",
  // chat
  "ChatChannel", "ChatChannelMember", "ChatMessage", "ChatReadState", "ChatReaction", "ChatFile",
  "ChatAlbum", "ChatAlbumItem", "ChatNote", "ChatNoteComment", "ChatNoteLike", "ChatCall",
  "ChatKeepItem", "ChatKeepCollection",
  // company_files
  "CompanyFolder", "CompanyFile", "CompanyFileActivity",
  // maintenance
  "Asset", "Contractor", "ContractorHistory", "EquipmentReturn", "Expense",
  "LineConfig", "LineNotificationLog", "PmSchedule", "Property", "PropertyCategory",
  "PurchaseOrder", "PurchaseOrderComment", "WorkOrder", "WorkOrderComment",
  "WorkOrderExternalPhoto", "WorkOrderUploadLink", "MaintenanceActivity",
  // ads (Google Ads Report)
  "AdsAccount", "AdsCampaign", "AdsAdGroup", "AdsCampaignDaily", "AdsAdGroupDaily",
  "AdsKeywordDaily", "AdsSearchTermDaily", "AdsKpiBenchmark", "AdsAnalysisSetting",
  "AdsAiReport", "AdsAiAction", "AdsSyncLog", "AdsAgentToken", "AdsAgentSetting", "AdsSummary", "AdsChangeProposal",
  // requests (เบิกจ่าย & OT) — มี RLS ของตัวเองด้วย ชั้นนี้เป็นตัวเตือนเพิ่ม
  "MoneyRequest", "MoneyRequestPayment", "MoneyRequestEvent", "MoneyVendor", "MoneyPettyCashEntry", "MoneyRequestSettings",
  // chat stickers
  "ChatStickerPack", "ChatSticker",
  // commission (ค่าคอม)
  "CommissionSetting", "CommissionPool",
  // maintenance — คำขอเลื่อนกำหนดใบงาน
  "WorkOrderDueRequest",
  // report notes
  "ReportNoteSection", "ReportNotePage", "ReportNoteUpdate", "ReportNoteVersion",
  // สมัครใช้งาน/เจ้าของบริษัท (13/12/2569)
  "OrgInvitation", "OwnershipTransfer",
  // คนงานไม่มีอีเมล (23/12/2569)
  "WorkerAccess",
  // ลิงก์ผูกบัญชี LINE (TOR แถว 17)
  "LineInvite",
  // แชทกลุ่ม LINE ของพาร์ทเนอร์ (TOR แถว 20, 44)
  "LineGroup", "LineGroupMessage", "LineClaimCode", "LineQuickReply",
]);

/**
 * โมเดลที่มี orgId แต่ **ไม่** ใส่ในการ์ดชั้นแอปนี้ เพราะแยกบริษัทที่ชั้นฐานข้อมูล
 * แล้ว (Postgres RLS แบบ FORCE + role workforce_app — ดู migration ของแต่ละ schema)
 * โค้ดเข้าถึงผ่าน withSalaryTenant / withDailyWorkerTenant / ฯลฯ ที่ตั้ง org ใน
 * session ให้ RLS กรองเอง query จึงไม่จำเป็นต้องมี orgId ใน where — ถ้าใส่โมเดล
 * เหล่านี้ในการ์ด โหมด strict จะ throw ผิด ๆ (พิสูจน์ด้วย tenant-isolation/salary.test.ts)
 * เทสต์ใน tenant-guard.test.ts บังคับว่าทุกโมเดลที่มี orgId ต้องอยู่ในชุดใดชุดหนึ่งนี้
 */
export const DB_RLS_PROTECTED_MODELS = new Set<string>([
  // salary (การเงินพนักงาน)
  "SalarySettings", "SalaryRate", "SalaryItem", "SalaryEmployeeItem", "SalaryProfile", "SalaryRun", "SalaryRunLine", "SalaryEvent",
  // สมุดเงินสะสม (20/11/2569) — RLS FORCE อยู่แล้ว (migration 20261120140000) แค่ลืมลงรายการนี้ (เจอจากเทสต์ 27/11/2569)
  "SalarySavingsEntry",
  // บริษัทที่ออกเงินเดือน (27/11/2569) — RLS FORCE ใน migration 20261127150000
  "SalaryCompany",
  // daily_worker (คนงานรายวัน)
  "DailyWorkerPayment", "DailyWorkerPayRate", "DailyWorkerTimeEdit", "DailyWorkerSettings", "DailyWorkerAuditEvent",
  // requests — เงินสดย่อย
  "MoneyPettyTopup", "MoneyPettyHolder",
  // requests — บันทึกคืนเงินยืม (RLS FORCE ใน migration 20261202120000)
  "MoneyRepayment",
  // สถานที่ของคนงานรายวัน — RLS FORCE ใน migration 20261229100000
  "DailyWorkerPlace", "DailyWorkerPlaceMember",
]);

/**
 * ตารางลูกที่ฐานข้อมูลเติม orgId ให้เองจากตารางแม่ (trigger core.fill_org_id — migration 20261224120000)
 * **ไม่อยู่ในการ์ด** โดยตั้งใจ: query เดิมกรองผ่านตารางแม่ (userId / roleId / fileId ที่ตรวจบริษัทแล้ว) และ create ไม่ส่ง orgId
 * ใส่ในการ์ดแล้วโหมด strict บน prod จะ throw — ย้ายได้ต่อเมื่อทุก query ของโมเดลนั้นใส่ orgId ครบ
 */
export const DB_FILLED_ORG_MODELS = new Set<string>([
  "CompanyFileVersion", "CompanyFileShareLink", "DepartmentHead", "RolePermission", "UserRole", "RefreshToken", "AuditLog",
]);

/** operation ที่ "ต้อง" มี where ผูก orgId (list/bulk) — findUnique/update/delete
 * ที่คีย์ด้วย id เดี่ยวไม่ตรวจ เพราะปกติ lookup ด้วย unique key แล้วเช็ค org ในโค้ด
 * ต่อ (การตรวจจะ false-positive) แต่ findFirst ตรวจด้วยเพราะเป็นการอ่านแบบมีเงื่อนไข */
const SCOPED_OPERATIONS = new Set<string>([
  "findMany", "findFirst", "count", "aggregate", "groupBy", "updateMany", "deleteMany",
]);

type GuardMode = "off" | "warn" | "strict";
function mode(): GuardMode {
  const v = (process.env.TENANT_GUARD || "").toLowerCase();
  if (v === "off" || v === "strict") return v;
  if (v === "warn") return "warn";
  // ดีฟอลต์: warn ทุกที่ (ปลอดภัย ไม่พังของเดิม) — ทีมเปิด strict เองใน dev/CI
  return "warn";
}

/**
 * มี orgId อยู่ใน where หรือไม่ (ไล่เข้า AND/OR ด้วย)
 *
 * `orgId: null` **นับว่ามี** — User/Role/Notification มี orgId เป็น nullable
 * จริง (null = แถวระดับแพลตฟอร์ม เช่น super admin ข้ามทุกบริษัท ดูคอมเมนต์ของ
 * field นั้นในเสกีมา) การ query `{ orgId: null }` จึงเป็นการกรองที่ตั้งใจ
 * ชัดเจน ไม่ใช่ "ลืมกรอง" — เดิมเช็ค `!== null` ทำให้ query แบบนี้โดน flag เป็น
 * รั่วทั้งที่ไม่ได้รั่ว (จะพังตอนเปิด strict mode ถ้าไม่แก้จุดนี้ก่อน)
 */
function whereHasOrgId(where: unknown): boolean {
  if (!where || typeof where !== "object") return false;
  const w = where as Record<string, unknown>;
  if ("orgId" in w && w.orgId !== undefined) return true;
  for (const key of ["AND", "OR"] as const) {
    const v = w[key];
    if (Array.isArray(v) && v.some((x) => whereHasOrgId(x))) return true;
    if (v && typeof v === "object" && !Array.isArray(v) && whereHasOrgId(v)) return true;
  }
  return false;
}

/** เหตุผลเดียวกับ whereHasOrgId — `orgId: null` ใน data (สร้าง user ระดับ
 * แพลตฟอร์ม) นับว่ามี ไม่ใช่ลืมใส่ */
function dataHasOrgId(data: unknown): boolean {
  if (Array.isArray(data)) return data.length > 0 && data.every((d) => dataHasOrgId(d));
  if (!data || typeof data !== "object") return false;
  const orgId = (data as Record<string, unknown>).orgId;
  return orgId !== undefined;
}


function report(model: string, operation: string): void {
  // query นี้ห่อด้วย crossOrg(reason, fn) จาก cross-org.ts ไว้แล้ว — ตั้งใจ
  // ข้ามบริษัทจริง ผ่านการรีวิวแล้ว (ดู CROSS_ORG_REASONS) ไม่ต้องเตือน/บล็อก
  const crossOrgReason = activeCrossOrgReason();
  if (crossOrgReason) return;

  const m = mode();
  if (m === "off") return;
  const msg =
    `[tenant-guard] ${model}.${operation} ไม่มีเงื่อนไข orgId — เสี่ยงข้อมูลข้ามบริษัท ` +
    `(ถ้าตั้งใจ query ข้ามบริษัทจริง ห่อด้วย crossOrg(reason, fn) จาก ./cross-org ` +
    `ไม่ใช่ query ตรง ๆ — ไม่งั้นระบุ orgId ให้ครบ)`;
  if (m === "strict") throw new Error(msg);
  console.error(msg);
}

function inspect(model: string, operation: string, args: unknown): void {
  const a = (args ?? {}) as Record<string, unknown>;
  if (operation === "create" || operation === "createMany" || operation === "createManyAndReturn") {
    if (!dataHasOrgId(a.data)) report(model, operation);
    return;
  }
  if (operation === "upsert") {
    if (!dataHasOrgId(a.create)) report(model, operation);
    return;
  }
  if (SCOPED_OPERATIONS.has(operation)) {
    if (!whereHasOrgId(a.where)) report(model, operation);
  }
}

export const tenantGuardExtension = Prisma.defineExtension({
  name: "tenant-org-guard",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (mode() !== "off" && TENANT_SCOPED_MODELS.has(model)) {
          inspect(model, operation, args);
        }
        return query(args);
      },
    },
  },
});
