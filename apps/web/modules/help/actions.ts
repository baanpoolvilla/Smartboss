"use server";

import { requireOrg } from "@smartboss/auth";
import { isCompanyHelper, selfHelpEnabled } from "./config";
import { askAi, type AskResult } from "./data/ai";

export async function askHelpAi(input: { errorId?: string; question?: string }): Promise<AskResult> {
  const session = await requireOrg();
  if (!selfHelpEnabled()) return { ok: false, reason: "off" };
  return askAi(session.orgId, session.userId, { errorId: String(input.errorId ?? ""), question: String(input.question ?? "") }, isCompanyHelper(session.roles));
}
