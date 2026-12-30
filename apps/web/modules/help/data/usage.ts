import "server-only";
import { AI_ORG_MONTHLY, AI_USER_DAILY } from "../config";
import { claim } from "./store";

type Usage = { month: string; total: number; day: string; users: Record<string, number> };

/** จองสิทธิ์ถาม AI 1 ครั้งก่อนเรียกจริง · "user" = คนนี้ครบของวันนี้ · "org" = บริษัทครบของเดือนนี้ */
export async function reserveAsk(orgId: string, userId: string, now = new Date()): Promise<"ok" | "user" | "org"> {
  const day = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  let full: "user" | "org" = "org";
  const ok = await claim<Usage>(orgId, "self-help-usage", (u) => {
    const total = u?.month === month ? u.total : 0;
    const users = u?.day === day ? u.users : {};
    if (total >= AI_ORG_MONTHLY) return (full = "org"), null;
    if ((users[userId] ?? 0) >= AI_USER_DAILY) return (full = "user"), null;
    return { month, day, total: total + 1, users: { ...users, [userId]: (users[userId] ?? 0) + 1 } };
  });
  return ok ? "ok" : full;
}
