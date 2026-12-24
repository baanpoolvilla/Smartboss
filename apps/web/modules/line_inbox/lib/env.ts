import "server-only";
import { prisma } from "@smartboss/database";

import { LINE_INBOX_CODE } from "../constants";

type Env = Record<string, string | undefined>;

export const lineSecret = (env: Env = process.env) => env.LINE_CHANNEL_SECRET?.trim() ?? "";
export const lineToken = (env: Env = process.env) => env.LINE_CHANNEL_ACCESS_TOKEN?.trim() ?? "";
/** ต้องมีทั้งสองค่า ไม่งั้นถือว่าปิด */
export const lineInboxConfigured = () => lineSecret() !== "" && lineToken() !== "";

/** สวิตช์ของบริษัท (โมดูล line_inbox ที่ /admin/modules) + env */
export async function lineInboxEnabled(orgId: string): Promise<boolean> {
  if (!lineInboxConfigured()) return false;
  const row = await prisma.orgModule.findFirst({ where: { orgId, isEnabled: true, module: { code: LINE_INBOX_CODE } }, select: { orgId: true } });
  return row !== null;
}
