/**
 * เข้าสู่ระบบด้วย Google (OAuth 2.0 / OpenID Connect) — TOR แถว 83
 * ปิดจนกว่าจะตั้ง GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET
 * เข้าได้เฉพาะบัญชีที่มีอยู่แล้วและอีเมลตรงกัน ไม่สร้างบัญชีใหม่
 */
export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

export function googleConfig(env: Record<string, string | undefined> = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export const STATE_COOKIE = "sb_oauth_state";

export function googleAuthUrl(config: GoogleConfig, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: config.clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email", state, prompt: "select_account" });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/**
 * อ่านอีเมลจาก id_token ที่ได้ตรงจาก token endpoint ของ Google ผ่าน TLS
 * (กรณีนี้ OIDC Core 3.1.3.7 ยอมให้ใช้ TLS แทนการตรวจลายเซ็น) — ยังต้องตรวจ iss, aud, exp, email_verified
 * ⚠ ห้ามใช้กับ token ที่รับมาจากเบราว์เซอร์
 */
export function emailFromIdToken(idToken: string, clientId: string, nowMs = Date.now()): string | null {
  try {
    const c = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
    if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") return null;
    if (c.aud !== clientId || typeof c.exp !== "number" || c.exp * 1000 < nowMs) return null;
    if (c.email_verified !== true || typeof c.email !== "string") return null;
    return c.email.toLowerCase();
  } catch {
    return null;
  }
}

/** ที่อยู่เว็บที่ผู้ใช้เปิดอยู่ (หลัง Caddy) — Google ตรวจ redirect_uri กับรายการที่ลงทะเบียนไว้อีกชั้น */
export function publicOrigin(headers: { get(n: string): string | null }, fallback: string): string {
  const first = (v: string | null) => v?.split(",")[0]?.trim() || null;
  const host = first(headers.get("x-forwarded-host")) ?? first(headers.get("host"));
  const proto = first(headers.get("x-forwarded-proto")) ?? "https";
  return host ? `${proto}://${host}` : fallback;
}
