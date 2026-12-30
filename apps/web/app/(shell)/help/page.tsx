import { redirect } from "next/navigation";

import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import type { HelpProblem } from "@/modules/help/data/page-loaders";
import { HelpView } from "@/modules/help/help-view";

export const dynamic = "force-dynamic";

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ from?: string; scope?: string }> }) {
  const tx = await getAreaTx("office-page");
  const { from, scope } = await searchParams;
  const data = await readData("help.mine", { scope });
  if ("redirect" in data) redirect(data.redirect as string);
  const { problems, ai, userId, helper, company } = data as unknown as { problems: HelpProblem[]; ai: boolean; userId: string; helper: boolean; company: boolean };

  return (
    <HelpView key={company ? "company" : "mine"} helper={helper} company={company} problems={problems} ai={ai} userId={userId} from={from?.startsWith("/") && !from.startsWith("//") ? from : ""} en={tx.en} />
  );
}
