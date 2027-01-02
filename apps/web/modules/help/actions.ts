"use server";

import { requireOrg } from "@smartboss/auth";
import { isCompanyHelper, selfHelpEnabled } from "./config";
import { askAi, type AskResult, type FollowUp } from "./data/ai";

export async function askHelpAi(input: { errorId?: string; question?: string; followUp?: FollowUp[] }): Promise<AskResult> {
  const session = await requireOrg();
  if (!selfHelpEnabled()) return { ok: false, reason: "off" };
  return askAi(session.orgId, session.userId, { errorId: String(input.errorId ?? ""), question: String(input.question ?? ""), followUp: Array.isArray(input.followUp) ? input.followUp : [] }, isCompanyHelper(session.roles));
}
