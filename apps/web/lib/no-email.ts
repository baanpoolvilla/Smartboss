/**
 * คนงานที่ไม่มีอีเมล (23/12/2569) — ระบบต้องมีอีเมลประจำบัญชีเสมอ จึงใส่ที่อยู่ที่ส่งถึงใครไม่ได้แทน
 * (.invalid ถูกสงวนไว้ไม่ให้มีเจ้าของ) · หน้าจอต้องไม่แสดงที่อยู่นี้ และห้ามใช้เข้าระบบ/ส่งเมล
 */
const DOMAIN = "@worker.invalid";

export const placeholderEmail = (userId: string) => `w-${userId}${DOMAIN}`;
export const hasNoEmail = (email: string | null | undefined): boolean => !!email && email.toLowerCase().endsWith(DOMAIN);
/** ข้อความที่แสดงแทนอีเมล */
export const emailLabel = (email: string): string => (hasNoEmail(email) ? "ไม่มีอีเมล" : email);
