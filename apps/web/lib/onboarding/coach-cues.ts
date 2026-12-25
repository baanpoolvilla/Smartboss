/**
 * ตัวนำสอนบนหน้าจริง (ผู้ใช้ 23/12/2569) — ชี้ทีละจุดว่าต้องกด/กรอกตรงไหน
 * ไม่มีลำดับที่ต้องจำ: ทุกครั้งดูจากหน้าจอว่าจุดไหนยังไม่ทำ แล้วชี้จุดแรกที่ยังไม่ทำ ทำแล้วเลื่อนไปเอง
 */
export interface Cue {
  id: string;
  /** css หรือ { btn } = ปุ่มที่มีข้อความนี้ */
  /** btnEn = ข้อความปุ่มเดียวกันบนหน้าจอภาษาอังกฤษ */
  at: string | { btn: string; btnEn?: string; exact?: boolean };
  title: string;
  body?: string;
  /** กรอกครบและออกจากช่องแล้ว = ทำแล้ว */
  filled?: boolean;
  /** เจอสิ่งนี้บนหน้า = ทำแล้ว */
  until?: string;
  /** ช่องนี้มีค่าแล้ว = ทำแล้ว */
  has?: string;
  /** กดในจุดนี้ครั้งเดียว = ทำแล้ว */
  once?: boolean;
  /** จุดที่ค่าเดิมใช้ได้หรือข้ามได้ — มีปุ่มนี้ให้กดผ่าน */
  ok?: string;
  /** วางกล่องใต้จุด เมื่อข้อความที่ต้องอ่านอยู่เหนือปุ่ม */
  under?: boolean;
}

const t = (id: string) => `[data-testid='${id}']`;

export const SIGNUP_CUES: Cue[] = [
  { id: "name", at: t("signup-name"), title: "พิมพ์ชื่อของคุณ", body: "ทีมจะเห็นชื่อนี้ แก้ทีหลังได้", filled: true },
  { id: "email", at: t("signup-email"), title: "ใส่อีเมลที่เปิดอ่านได้ตอนนี้", body: "เราจะส่งรหัส 6 หลักไปที่อีเมลนี้", filled: true },
  { id: "password", at: t("signup-password"), title: "ตั้งรหัสผ่าน", body: "ยาวตามที่บอกเหนือช่อง กดรูปตาเพื่อดูที่พิมพ์", filled: true },
  { id: "accept", at: t("signup-accept"), title: "ติ๊กยอมรับเงื่อนไข", until: `${t("signup-accept")}:checked` },
  { id: "next", at: t("signup-next"), title: "กดปุ่มนี้เพื่อรับรหัสทางอีเมล" },
  { id: "code", at: t("signup-code"), title: "ใส่รหัส 6 หลักจากอีเมล", body: "ไม่เห็นอีเมล ลองดูในจดหมายขยะ", filled: true },
  { id: "verify", at: t("signup-verify"), title: "กดยืนยัน" },
  { id: "company", at: t("signup-company"), title: "ใส่ชื่อบริษัทหรือร้าน", filled: true },
  { id: "biz", at: t("signup-biz"), title: "เลือกประเภทธุรกิจ", body: "ระบบตั้งแผนกให้ตามที่เลือก แก้ทีหลังได้", once: true },
  { id: "role", at: t("signup-roles"), title: "คุณเป็นใครในบริษัท", body: "ถ้ามาตั้งระบบให้คนอื่น เลือก IT แล้วโอนให้เจ้าของทีหลังได้", once: true, ok: "ถูกแล้ว" },
  { id: "complete", at: t("signup-complete"), title: "กดเพื่อเริ่มใช้งาน" },
];

/** พนักงานเปิดลิงก์ชวน (บริษัทที่สมัครเอง) */
export const JOIN_CUES: Cue[] = [
  { id: "first", at: t("join-first"), title: "ใส่ชื่อจริงของคุณ", filled: true },
  { id: "last", at: t("join-last"), title: "ใส่นามสกุล", filled: true },
  { id: "dept", at: t("join-dept"), title: "เลือกแผนกของคุณ", body: "ไม่แน่ใจ เลือกที่ใกล้เคียงได้ ผู้ดูแลจะตรวจอีกครั้ง", filled: true },
  { id: "start", at: t("join-start"), title: "เริ่มงานวันไหน", body: "เพิ่งเริ่มวันนี้ กดปุ่มเริ่มวันนี้ได้เลย", ok: "ใส่แล้ว" },
  { id: "email", at: t("join-email"), title: "ใส่อีเมลของคุณ", body: "ใช้เข้าสู่ระบบครั้งต่อไป", filled: true },
  { id: "password", at: t("join-password"), title: "ตั้งรหัสผ่าน", body: "จำไว้ใช้เข้าสู่ระบบ", filled: true },
  { id: "confirm", at: t("join-confirm"), title: "พิมพ์รหัสผ่านเดิมอีกครั้ง", filled: true },
  { id: "submit", at: t("join-submit"), title: "กดเข้าร่วมบริษัท" },
];

const HOME: Cue[] = [{ id: "go", at: t("home-step-go"), title: "เริ่มจากตรงนี้", body: "การ์ดนี้บอกเรื่องที่ต้องทำต่อ กดปุ่มแล้วระบบพาไป", under: true }];
const START: Cue[] = [{ id: "go", at: "details[open] [data-step-go] a, details[open] [data-step-go] button", title: "กดเริ่มทำข้อนี้", body: "ทำทีละข้อ ออกไปก่อนแล้วกลับมาทำต่อได้", under: true }];

const WORKPLACE: Cue[] = [
  { id: "locate", at: t("workplace-locate"), title: "กดตรงนี้ถ้าคุณอยู่ที่ทำงาน", body: "ไม่ได้อยู่ที่ทำงาน แตะตำแหน่งบนแผนที่แทนได้", has: "input[name='latitude']" },
  { id: "start", at: t("workplace-start"), title: "ใส่เวลาเข้างาน", body: "มีหลายกะ ใส่กะที่คนส่วนใหญ่ทำก่อน", filled: true },
  { id: "end", at: t("workplace-end"), title: "ใส่เวลาเลิกงาน", filled: true },
  { id: "rest", at: t("workplace-rest-same"), title: "ทุกคนหยุดวันเดียวกันไหม", body: "หยุดไม่ตรงกัน เลือกอีกปุ่มที่อยู่ถัดไป", until: `${t("workplace-rest-same")}[aria-pressed='true'],${t("workplace-rest-own")}[aria-pressed='true']` },
  { id: "day", at: "[role='group'][aria-label='หยุดวันไหน'], [role='group'][aria-label='Which day is off']", title: "แตะวันหยุดของบริษัท", body: "เลือกได้มากกว่า 1 วัน", ok: "เลือกครบแล้ว" },
  { id: "me", at: t("workplace-me-yes"), title: "คุณต้องลงเวลาด้วยไหม", body: "ไม่ต้อง เลือกอีกปุ่มที่อยู่ถัดไป", until: `${t("workplace-me-yes")}[aria-pressed='true'],${t("workplace-me-no")}[aria-pressed='true']` },
  { id: "last", at: t("workplace-last-name"), title: "ใส่นามสกุลของคุณ", filled: true },
  { id: "save", at: t("workplace-save"), title: "กดบันทึก", body: "บันทึกแล้วทีมลงเวลาด้วยมือถือได้เลย" },
  { id: "next", at: t("workplace-next"), title: "เสร็จแล้ว ไปชวนทีมต่อ" },
];
const INVITE: Cue[] = [
  { id: "create", at: t("start-link-create"), title: "กดสร้างลิงก์ชวนทีม", body: "ลิงก์เดียวใช้ได้ทั้งทีม" },
  { id: "send", at: t("start-link-box"), title: "ส่งลิงก์ให้ทีม", body: "กดส่งทาง LINE หรือคัดลอกไปวางเองก็ได้", once: true, ok: "ส่งแล้ว" },
  { id: "lead", at: t("start-lead-MANAGER"), title: "มีหัวหน้าทีมไหม", body: "หัวหน้าใช้ลิงก์คนละอัน เพราะเห็นข้อมูลมากกว่า", until: `${t("start-lead-MANAGER")}[aria-pressed='true']`, ok: "ไม่มี ข้ามไป" },
  { id: "lead-create", at: t("start-lead-create"), title: "กดสร้างลิงก์" },
  { id: "lead-send", at: t("start-lead-link-box"), title: "ส่งให้เจ้าตัวในแชทส่วนตัว", body: "ลิงก์นี้ใช้ได้คนเดียว อย่าส่งในกลุ่ม", once: true, ok: "ส่งแล้ว" },
];
const TEAM: Cue[] = [
  { id: "list", at: t("team-list"), title: "ดูชื่อ แผนก และวันเริ่มงาน", body: "คนไหนผิด กดแก้ได้เลย", ok: "ถูกหมดแล้ว" },
  { id: "confirm", at: t("team-confirm"), title: "กดยืนยันรายชื่อ" },
];
const NEW_TASK: Cue[] = [
  { id: "title", at: "input[placeholder='เพิ่มชื่องาน'],textarea[placeholder='เพิ่มชื่องาน'],input[placeholder='Add a task name'],textarea[placeholder='Add a task name']", title: "พิมพ์ชื่องาน", body: "เช่น ส่งใบเสนอราคาให้ลูกค้า", filled: true },
  { id: "who", at: { btn: "เลือกผู้รับผิดชอบ", btnEn: "Pick assignees" }, title: "เลือกคนรับงาน", body: "คนที่เลือกได้แจ้งเตือนทันที" },
  { id: "create", at: { btn: "สร้างงาน", btnEn: "Create task", exact: true }, title: "กดสร้างงาน", body: "กำหนดส่งเป็นวันนี้ เปลี่ยนได้ก่อนกด" },
];
const TASK: Cue[] = [{ id: "status", at: { btn: "รอดำเนินการ", btnEn: "Not started", exact: true }, title: "เริ่มทำแล้วเปลี่ยนตรงนี้", body: "ทำเสร็จเลือก \"เสร็จสิ้น\" แล้วหัวหน้าจะมาตรวจ" }];
const CLOCK: Cue[] = [{ id: "in", at: { btn: "เพื่อเข้างาน", btnEn: "to Clock in" }, title: "กดปุ่มนี้ 2 ครั้ง", body: "ต้องอยู่ในวงบนแผนที่ เลิกงานกลับมากดอีกที" }];
const LEAVE: Cue[] = [{ id: "ok", at: { btn: "อนุมัติ", btnEn: "Approve", exact: true }, title: "ดูวันลา แล้วกดตัดสิน", body: "ไม่ให้ลา กดปุ่มไม่อนุมัติข้าง ๆ", under: true }];
const TRANSFER: Cue[] = [
  { id: "open", at: t("owner-transfer-open"), title: "กดเพื่อโอนบริษัท" },
  { id: "to", at: t("owner-transfer-to"), title: "เลือกคนที่จะรับเป็นเจ้าของ", filled: true },
  { id: "pw", at: t("owner-transfer-password"), title: "ใส่รหัสผ่านของคุณ", body: "ยืนยันว่าเป็นคุณจริง ๆ", filled: true },
  { id: "send", at: t("owner-transfer-submit"), title: "กดส่งคำขอโอน", body: "คุณยังดูแลระบบต่อได้เหมือนเดิม" },
];
const ACCEPT: Cue[] = [{ id: "ok", at: t("owner-accept"), title: "กดรับเป็นเจ้าของบริษัท", body: "รับแล้วจัดการคน สิทธิ์ และค่าบริการได้", under: true }];

const PAY: Cue[] = [
  { id: "qr", at: "div:has(> img[width='260'])", title: "สแกน QR ด้วยแอปธนาคาร", body: "ยอดเงินใส่ให้แล้ว โอนเสร็จให้บันทึกสลิปไว้", ok: "โอนแล้ว" },
  { id: "slip", at: "label:has(input[name='slip'])", title: "แนบรูปสลิปตรงนี้", has: "input[name='slip']" },
  { id: "send", at: "form:has(input[name='slip']) button[type='submit']", title: "กดส่งสลิป", body: "ส่งแล้วเราตรวจและต่ออายุให้" },
];

/** หน้าที่มีตัวนำสอน (ต้องตรงกับ cuesFor) — หน้าอื่นไม่ต้องคอยเช็ก */
export const COACH_PATHS = ["/", "/start", "/start/workplace", "/start/invite", "/start/team", "/report-task/tasks", "/hr/clock", "/hr", "/admin/organization", "/billing", "/account"];

/** หน้าไหนชี้อะไร — step = ข้อที่กำลังทำ (มีเฉพาะบริษัทที่สมัครเอง) หน้าใช้งานปกติจึงไม่ขึ้นถ้าไม่ได้มาจากการ์ด */
export function cuesFor(path: string, step: string | null): Cue[] {
  if (path === "/") return HOME;
  if (path === "/start") return START;
  if (path === "/start/workplace") return WORKPLACE;
  if (path === "/start/invite") return INVITE;
  if (path === "/start/team") return TEAM;
  if (path === "/report-task/tasks") return step === "try" || step === "assign" ? NEW_TASK : step === "task" ? TASK : [];
  if (path === "/hr/clock") return step === "clock" ? CLOCK : [];
  if (path === "/hr") return step === "leave" ? LEAVE : [];
  if (path === "/admin/organization") return step === "owner" ? TRANSFER : [];
  if (path === "/billing") return step === "trial" ? PAY : [];
  if (path === "/account") return step === "own" ? ACCEPT : [];
  return [];
}
