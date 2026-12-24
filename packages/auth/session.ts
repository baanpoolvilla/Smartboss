import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadAuthUser, type AuthUser } from "./user";
import { COOKIE_ACCESS } from "./env";
import { verifyAccessToken, type AccessTokenClaims } from "./jwt";
import { mustSetupTwoFactor } from "./two-factor-gate";
import { TWO_FACTOR_MODE_HEADER, TWO_FACTOR_SETUP_URL } from "./two-factor-policy";

export interface Session {
  userId: string;
  orgId: string | null;
  roles: string[];
  permissions: string[];
}

/**
 * อ่าน session จาก access-token cookie (สำหรับ Server Component / Route Handler)
 *
 * คนที่ถูกบังคับยืนยันตัวตน 2 ชั้นแต่ยังไม่เปิด ใช้ session ไม่ได้ (TOR แถว 136) — หน้าเว็บ/ปุ่มถูกพาไปหน้าตั้งค่า /api ได้ 403
 * twoFactorSetup: true = ใช้ได้แม้ยังไม่เปิด — เฉพาะปุ่มตั้งค่า 2 ชั้น และหน้า/เส้นที่บอกแค่ "ใครเข้าอยู่"
 */
export async function getSession(opts?: { twoFactorSetup?: boolean }): Promise<Session | null> {
  const store = await cookies();
  const token = store.get(COOKIE_ACCESS)?.value;
  if (!token) return null;

  const claims = await verifyAccessToken(token);
  if (!claims) return null;

  const live = await liveSession(claims);
  if (!live) return null;
  const { twoFactorOn, ...session } = live;
  if (!opts?.twoFactorSetup && (await mustSetupTwoFactor({ ...session, enabled: twoFactorOn }))) await denyWithoutTwoFactor();
  return session;
}

/** คืนค่ากลับมา = คำขอนี้ผ่านได้ (เปิดหน้าตั้งค่า 2 ชั้นอยู่) · ปกติ proxy.ts ตอบ 403 พร้อมข้อความไปก่อนแล้ว ตรงนี้เป็นด่านสุดท้าย */
async function denyWithoutTwoFactor(): Promise<void> {
  const mode = (await headers()).get(TWO_FACTOR_MODE_HEADER);
  if (mode === "allow") return;
  // รูปแบบเดียวกับ forbidden() ของ Next — route handler ตอบ 403
  if (mode === "api") throw Object.assign(new Error("ต้องเปิดยืนยันตัวตน 2 ชั้นก่อน"), { digest: "NEXT_HTTP_ERROR_FALLBACK;403" });
  redirect(TWO_FACTOR_SETUP_URL);
}

/**
 * บทบาท/สิทธิ์อ่านจาก DB ทุก request ไม่ใช่จาก claim ใน token
 *
 * token เก็บสิทธิ์ ณ ตอนที่ออก (อายุ 15 นาที) — แอดมินติ๊กสิทธิ์เพิ่มที่ /admin/roles
 * หรือย้ายบทบาทให้ใคร แล้วบอกให้ "ลองใหม่" คนนั้นยังโดนเด้งออกจากหน้าอยู่จนกว่า
 * token จะหมุน ทั้งที่เมนู (lib/nav.ts อ่านจาก DB อยู่แล้ว) ขึ้นให้กดแล้ว ⇒ ดูเหมือน
 * "เปิดสิทธิ์แล้วแต่ยังเข้าไม่ได้" · ขากลับก็เหมือนกัน: ถอดสิทธิ์/ปิดบัญชีแล้วต้องมีผลทันที
 *
 * token ยังเป็นตัวยืนยันว่า "ใคร" — ที่นี่แค่ไม่เชื่อว่าเขา "ทำอะไรได้" จากของที่แช่ไว้
 * จำผลไว้ 2 วินาทีต่อคน — หน้าเดียวเรียก getSession หลายที่ (layout + page) แล้วยิง
 * /api ตามอีกเป็นชุด จะได้ไม่ query ซ้ำทุกครั้ง · ช้าสุด 2 วินาทีหลังแก้สิทธิ์
 */
const LIVE_TTL_MS = 2000;
/** done = ผลที่อ่านเสร็จแล้ว · ไม่เก็บ Promise ต่อ เพราะ Node ผูกข้อมูลทั้งคำขอไว้กับ Promise ที่สร้างในคำขอนั้น */
type LiveUser = { at: number; user: Promise<AuthUser | null> | null; done?: AuthUser | null };
// ใช้ร่วมกันทั้งโปรเซส — Next แยกชุดโค้ดของหน้าเว็บกับ API กลาง ตัวแปรในไฟล์จะมีหลายชุด แล้วต่างคนต่างอ่านผู้ใช้คนเดียวกันซ้ำ
const shared = globalThis as unknown as { __sbLiveUsers?: Map<string, LiveUser> };
const liveUsers = (shared.__sbLiveUsers ??= new Map());

function loadLiveUser(userId: string): Promise<AuthUser | null> {
  const now = Date.now();
  const hit = liveUsers.get(userId);
  if (hit && now - hit.at < LIVE_TTL_MS) return hit.user ?? Promise.resolve(hit.done ?? null);

  for (const [id, entry] of liveUsers) {
    if (now - entry.at >= LIVE_TTL_MS) liveUsers.delete(id);
  }
  const user = loadAuthUser(userId);
  const entry: LiveUser = { at: now, user };
  liveUsers.set(userId, entry);
  user.then(
    (done) => {
      entry.done = done;
      entry.user = null;
    },
    // query ที่พังห้ามค้างอยู่ใน cache — request ถัดไปต้องได้ลองใหม่
    () => {
      if (liveUsers.get(userId) === entry) liveUsers.delete(userId);
    },
  );
  return user;
}

async function liveSession(claims: AccessTokenClaims): Promise<(Session & { twoFactorOn?: boolean }) | null> {
  let user;
  try {
    user = await loadLiveUser(claims.sub);
  } catch (err) {
    // DB ล่มชั่วคราว — ใช้ claim ใน token ต่อ ดีกว่าเตะทุกคนออกจากระบบ
    console.error("[auth] live permission lookup failed, using token claims:", err);
    return toSession(claims);
  }
  // บัญชีถูกลบ/ปิดไปแล้ว ⇒ ไม่มี session แม้ token ยังไม่หมดอายุ
  if (!user) return null;
  if (user.sessionsFrom && (claims.iat ?? 0) < Math.floor(user.sessionsFrom.getTime() / 1000)) return null;
  return {
    userId: user.id,
    orgId: user.orgId,
    roles: user.roles,
    permissions: user.permissions,
    twoFactorOn: user.twoFactorOn,
  };
}

function toSession(claims: AccessTokenClaims): Session {
  return {
    userId: claims.sub,
    orgId: claims.orgId,
    roles: claims.roles,
    permissions: claims.permissions,
  };
}
