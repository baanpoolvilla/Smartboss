import { redirect } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { Chip, Panel, type Tone } from "@/modules/provider/ui";

export const dynamic = "force-dynamic";

export default async function ProviderUsagePage() {
  const tx = await getAreaTx("office-page");
  const L = (th: string, en: string) => (tx.en ? en : th);
  const data = await readData("provider.usage");
  if ("redirect" in data) redirect(data.redirect as string);
  const { rows } = data as Exclude<typeof data, { redirect: unknown }>;

  const view = rows.map((c) => {
    const quiet = !c.ours && (c.idleDays === null || c.idleDays > 7);
    const b = c.billing;
    let tag: { tone: Tone; text: string } = { tone: "muted", text: L("ทีมเราเปิดให้ (ไม่มีรอบบิล)", "No billing cycle") };
    let rank = 4;
    let todo = "";
    if (c.ours) [tag, rank] = [{ tone: "muted", text: L("บริษัทของเรา", "Our company") }, 5];
    else if (!c.isActive) [tag, rank] = [{ tone: "muted", text: L("ปิดใช้งาน", "Disabled") }, 6];
    else if (b?.pending) [tag, rank, todo] = [{ tone: "warn", text: L("มีสลิปรอตรวจ", "Slip waiting") }, 0, L("ตรวจสลิป", "Review the slip")];
    else if (b?.state === "expired") [tag, rank, todo] = [{ tone: "danger", text: L("หมดอายุ", "Expired") }, 1, L("ติดต่อเรื่องต่ออายุ", "Follow up on renewal")];
    else if (b && b.daysLeft !== null && b.daysLeft <= 7) [tag, rank, todo] = [{ tone: "warn", text: L(`เหลือ ${b.daysLeft} วัน`, `${b.daysLeft} days left`) }, 2, L("ตามเรื่องสมัคร", "Follow up before it ends")];
    else if (b) tag = { tone: "info", text: b.state === "trial" ? L("ทดลองใช้", "Trial") : L("ใช้งานอยู่", "Active") };
    if (quiet && c.isActive && !todo) [rank, todo] = [3, L("โทรถามว่าติดอะไร", "Call and ask what is blocking them")];
    const seen = c.idleDays === null ? L("ยังไม่เคยเข้า", "Never") : c.idleDays === 0 ? L("วันนี้", "Today") : L(`${c.idleDays} วันก่อน`, `${c.idleDays} days ago`);
    return { ...c, tag, rank, todo, seen, quiet };
  }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "th"));

  return (
    <AppScaffold title={L("การใช้งานรายบริษัท", "Usage by company")} backHref="/provider" width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <p className="text-sm text-(--ink-soft)">{L("บริษัทที่ควรติดตามอยู่บนสุด · เข้าล่าสุด = มีคนในบริษัทเปิดใช้งาน", "Companies to follow up come first · Last seen = anyone in the company used the system")}</p>
        <Panel>
          {view.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-bold text-(--ink)">{c.name}</p>
                <p className="text-xs text-(--ink-soft)">{c.code} · {L(`ผู้ใช้ ${c.userCount} คน`, `${c.userCount} users`)}</p>
              </div>
              <div className="w-28 text-sm">
                <p className="text-xs text-(--ink-soft)">{L("เข้าล่าสุด", "Last seen")}</p>
                <p className={c.quiet ? "font-semibold text-(--tone-warn)" : "text-(--ink)"}>{c.seen}</p>
              </div>
              <div className="sm:w-44"><Chip tone={c.tag.tone}>{c.tag.text}</Chip></div>
              {c.todo && <p className="w-full text-sm text-(--ink) sm:w-48">→ {c.todo}</p>}
              {!c.todo && <p className="hidden w-48 sm:block" />}
            </li>
          ))}
        </Panel>
      </div>
    </AppScaffold>
  );
}
