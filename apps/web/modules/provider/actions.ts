"use server";

import { requireOrg } from "@smartboss/auth";
import { getIssueConsoleAccess } from "@/modules/admin/data/issue-console-access";
import { canActOnTickets } from "@/modules/admin/support-org";
import { analyzeError, type AnalyzeResult } from "./data/analyze";

export async function analyzeErrorAction(orgId: string, errorId: string): Promise<AnalyzeResult> {
  const session = await requireOrg();
  const access = await getIssueConsoleAccess(session);
  if (!access || !canActOnTickets(access)) return { ok: false, reason: "off" };
  return analyzeError(session.orgId, String(orgId), String(errorId));
}
