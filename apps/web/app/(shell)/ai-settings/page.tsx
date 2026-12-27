import { redirect } from "next/navigation";
import { requireOrg, isSuperAdmin } from "@smartboss/auth";
import { LauncherPage } from "@/components/shell/launcher-page";
import { AiSettingsPage } from "@/modules/report_task/components/ai-settings/ai-settings-page";
import { getAreaTx } from "@/lib/area-tx/server";

/** ตั้งค่า AI (15/11/2569) — Boss เท่านั้น (ผู้ดูแลระบบสูงสุดเห็นด้วย + ตั้งคีย์ OpenAI ของบริษัท) */
export const dynamic = "force-dynamic";

export default async function Page() {
  const tx = await getAreaTx("more-ui");
  const session = await requireOrg();
  if (!session.roles.includes("CEO") && !isSuperAdmin(session)) redirect("/");
  return (
    <LauncherPage title={tx.raw("k25")} width="max-w-3xl" backHref="/chat-report/report-feed" backLabel="รายงาน">
      <AiSettingsPage />
    </LauncherPage>
  );
}
