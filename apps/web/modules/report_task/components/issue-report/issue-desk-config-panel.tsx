"use client";

import { useState } from "react";
import { Checkbox } from "@/modules/report_task/components/ui/checkbox";
import { Switch } from "@/modules/report_task/components/ui/switch";
import { Textarea } from "@/modules/report_task/components/ui/textarea";
import { Button } from "@/modules/report_task/components/ui/button";
import { useIssueDeskConfigStore } from "@/modules/report_task/store/issue-desk-config-store";
import { isKnownIssuesBannerActive, issueCategoryMeta } from "@/modules/report_task/lib/issue-meta";
import { ALL_ISSUE_CATEGORIES } from "@/modules/report_task/types/issue";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";

/**
 * Owner-facing config for the "แจ้งปัญหาระบบ" intake form — which categories
 * show up, plus the pinned "known issues" banner. Lives here (not inline in
 * a page) so both /issue-reports and /settings render the same panel.
 *
 * Used to also configure "who receives tickets" (recipient departments,
 * per-person Agent grants) — that whole in-company desk concept is retired
 * now that every ticket goes straight to SmartBoss's own platform Super
 * Admin console (/admin/issue-reports) instead, so there's no more "who's
 * an agent" to assign here. `config.recipientDepartmentIds`/
 * `extraAgentUserIds` stay on `IssueDeskConfig` for now (no schema change
 * needed for a JSON blob), just unused by this panel and by
 * `isIssueAgent` (see lib/permissions.ts).
 */
export function IssueDeskConfigPanel({
  config,
  setConfig,
}: {
  config: ReturnType<typeof useIssueDeskConfigStore.getState>["config"];
  setConfig: (patch: Partial<ReturnType<typeof useIssueDeskConfigStore.getState>["config"]>) => void;
}) {
  const tx = useReportSharedTx();
  const [bannerText, setBannerText] = useState(config.knownIssuesBanner?.text ?? "");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">{tx.raw("k97")}</p>
          <Switch
            checked={isKnownIssuesBannerActive(config.knownIssuesBanner)}
            onCheckedChange={(v) =>
              setConfig({ knownIssuesBanner: { active: v, text: bannerText, updatedAt: new Date().toISOString() } })
            }
          />
        </div>
        <p className="text-xs text-[var(--ink-soft)] mt-0.5 mb-2">{tx.raw("k98")}</p>
        <div className="flex gap-2">
          <Textarea value={bannerText} onChange={(e) => setBannerText(e.target.value)} rows={2} placeholder={tx.raw("k99")} />
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => setConfig({ knownIssuesBanner: { active: true, text: bannerText, updatedAt: new Date().toISOString() } })}
          >{tx.raw("k30")}</Button>
        </div>
      </div>

      <div className="border-t border-[var(--line)] pt-3">
        <p className="text-sm font-medium">{tx.raw("k100")}</p>
        <p className="text-xs text-[var(--ink-soft)] mt-0.5 mb-2">{tx.raw("k101")}</p>
        <div className="flex flex-wrap gap-3">
          {ALL_ISSUE_CATEGORIES.map((c) => {
            const checked = config.enabledCategories.includes(c);
            return (
              <label key={c} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(v) =>
                    setConfig({
                      enabledCategories: v === true
                        ? [...config.enabledCategories, c]
                        : config.enabledCategories.filter((x) => x !== c),
                    })
                  }
                />
                {tx.label(issueCategoryMeta[c].label)}
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}
