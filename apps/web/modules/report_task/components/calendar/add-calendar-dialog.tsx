"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/modules/report_task/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/modules/report_task/components/ui/alert-dialog";
import { Input } from "@/modules/report_task/components/ui/input";
import { Button } from "@/modules/report_task/components/ui/button";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useGoogleCalendarStore, type ExternalCalendarLink, type IcsLinkTarget } from "@/modules/report_task/store/google-calendar-store";
import { PeopleCalendarList } from "./people-calendar-list";
import { cn } from "@/modules/report_task/lib/utils";
import {
  Globe,
  Loader2,
  Search,
  CalendarCheck2,
  Check,
  Unlink,
  HelpCircle,
  Settings,
  MousePointerClick,
  Copy,
  ClipboardPaste,
  Eye,
  ToggleRight,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { useCalendarTx } from "@/lib/area-tx/calendar";

/** dd/mm/yyyy, local calendar day — `connectedAt` is a real timestamp (not a
 * date-only UTC-midnight field), so this reads local getters like the rest
 * of the app's real-timestamp formatting (dayLabelFor/groupByDay in
 * lib/format.ts), not lib/format.ts's UTC-forced `formatDate`. */
function formatLocalDMY(d: Date) {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// "แนะนำ" (recommended) tab used to sit here alongside "คนในองค์กร" — it was
// never anything but a static landing pane pointing you at either the people
// list or /settings, and both real entry points into this dialog already
// jumped straight past it to the people list anyway (see calendar-view.tsx).
// Removed outright per explicit ask ("ให้แสดงแค่คนในองค์กรพอ แนะนำเอาออก
// เลย") — this dialog now shows only the "คนในองค์กร" list, no tab/section
// navigation needed for a single pane. "ปฏิทินภายนอก" already lives at
// /settings (โปรไฟล์ของฉัน) — GoogleCalendarPane stays in this file
// (exported) and is reused there.
export function AddCalendarDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const tx = useCalendarTx();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg p-0 max-h-[85dvh] sm:max-h-[600px] overflow-hidden flex flex-col" showCloseButton>
        <DialogHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-0">
          <DialogTitle>{tx.raw("k1")}</DialogTitle>
        </DialogHeader>
        {/* alwaysExpanded — this box already has its own fixed max-height +
            overflow-y-auto (above), so the "ดูเพิ่มเติม (N คน)" collapse-at-8
            button had nothing real to save; it just made a mobile user tap
            once before scrolling was even possible ("ให้สกอขึ้นลงเอา ไม่
            ต้องกดเพิ่มเติม"). Same reasoning CalendarRail's own box already
            uses — show the full list, let the container's scroll do the
            rest. */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pt-3">
          <PeopleCalendarList alwaysExpanded />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function GoogleCalendarPane() {
  const tx = useCalendarTx();
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const linksByUser = useGoogleCalendarStore((s) => s.linksByUser);
  const lastSyncedAt = useGoogleCalendarStore((s) => s.lastSyncedAt);
  const setLinks = useGoogleCalendarStore((s) => s.setLinks);
  const removeLink = useGoogleCalendarStore((s) => s.removeLink);
  const setLinkVisible = useGoogleCalendarStore((s) => s.setLinkVisible);
  const requestResync = useGoogleCalendarStore((s) => s.requestResync);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [icsUrl, setIcsUrl] = useState("");
  const [newShared, setNewShared] = useState(true);
  const [saving, setSaving] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<ExternalCalendarLink | null>(null);

  const links = linksByUser[viewingAsUserId] ?? [];

  // The store's link list is a local echo — confirm against the server
  // (which holds the actual saved links, per user) so a link removed
  // out-of-band, or added from a different browser, doesn't leave this tab
  // out of sync. Re-checks whenever the "viewing as" identity switches,
  // since that's a different person's connections.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/report-task/google-calendar/status?userId=${viewingAsUserId}`)
      .then((r) => r.json())
      .then((data: { links: ExternalCalendarLink[] }) => {
        // Guards against a fast identity switch where an older request for
        // a previous viewer resolves after a newer one and overwrites it
        // with stale data.
        if (!cancelled) setLinks(viewingAsUserId, data.links ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [viewingAsUserId, setLinks]);

  async function handleRemove(linkId: string) {
    setRemovingId(linkId);
    try {
      await fetch(`/api/report-task/google-calendar/link?userId=${viewingAsUserId}&linkId=${linkId}`, { method: "DELETE" });
      removeLink(viewingAsUserId, linkId);
      requestResync();
      toast.success(tx.raw("k2"));
    } catch {
      toast.error(tx.raw("k3"));
    } finally {
      setRemovingId(null);
    }
  }

  async function handleSaveLink() {
    if (!icsUrl.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/report-task/google-calendar/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Only "work" is offered anymore — syncing an outside calendar into
        // the วันลา/วันหยุด tab was removed (auto-detecting routine days off
        // from it caused more confusion than it saved).
        body: JSON.stringify({ userId: viewingAsUserId, url: icsUrl.trim(), target: "work" satisfies IcsLinkTarget, shared: newShared }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error ?? tx.raw("k4"));
        return;
      }
      setLinks(viewingAsUserId, [...links, data.link]);
      setIcsUrl("");
      requestResync();
      toast.success(tx("k5", { p0: String(data.link.label) }));
    } catch {
      toast.error(tx.raw("k6"));
    } finally {
      setSaving(false);
    }
  }

  async function handleChangeVisible(linkId: string, visible: boolean) {
    const previous = links.find((l) => l.id === linkId)?.visible;
    setLinkVisible(viewingAsUserId, linkId, visible);
    try {
      const res = await fetch("/api/report-task/google-calendar/link", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: viewingAsUserId, linkId, visible }),
      });
      if (!res.ok) throw new Error();
      requestResync();
    } catch {
      // Roll the optimistic flip back — otherwise the toggle stays on the
      // new value locally while the server still has the old one.
      if (previous !== undefined) setLinkVisible(viewingAsUserId, linkId, previous);
      toast.error(tx.raw("k7"));
    }
  }

  return (
    <div className="max-w-md">
      <h3 className="text-base font-semibold">{tx.raw("k8")}</h3>
      <p className="text-xs text-[var(--ink-soft)] mt-1 mb-4">{tx.raw("k9")}<strong>{tx.raw("k10")}</strong>{tx.raw("k11")}{" "}
        <strong>{tx.raw("k12")}</strong>{tx.raw("k13")}<strong>{tx.raw("k14")}</strong>{tx.raw("k15")}{" "}
        <strong>{tx.raw("k16")}</strong>{tx.raw("k17")}</p>

      {links.length > 0 && (
        <div className="space-y-2 mb-4">
          {links.map((link) => {
            return (
              <div key={link.id} className="rounded-xl border border-[var(--line)] p-3 flex flex-col gap-2.5">
                <div className="flex items-center gap-3">
                  <span className="h-8 w-8 rounded-lg bg-blue-50 flex items-center justify-center text-[#4285F4] shrink-0">
                    <Check className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{link.label}</p>
                    <p className="text-[11px] text-[var(--ink-soft)]">{tx.raw("k18")}{formatLocalDMY(new Date(link.connectedAt))}
                      {lastSyncedAt && tx("k19", { p0: String(new Date(lastSyncedAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })) })}
                    </p>
                  </div>
                  <button
                    onClick={() => setRemoveTarget(link)}
                    disabled={removingId === link.id}
                    title={tx.raw("k20")}
                    className="text-[var(--chart-red)] hover:opacity-70 disabled:opacity-40 shrink-0"
                  >
                    {removingId === link.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlink className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-11">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[var(--ink-soft)]">{tx.raw("k21")}</span>
                    <ShareToggle value={link.visible} onChange={(v) => handleChangeVisible(link.id, v)} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AlertDialog open={!!removeTarget} onOpenChange={(v) => !v && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx.raw("k22")}{removeTarget?.label}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>{tx.raw("k23")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx.raw("k24")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={() => {
                if (removeTarget) handleRemove(removeTarget.id);
                setRemoveTarget(null);
              }}
            >{tx.raw("k20")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="rounded-xl border border-dashed border-[var(--line)] p-5 flex flex-col items-start gap-3">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Plus className="h-4 w-4 text-[var(--brand-green-dark)]" />
          {links.length > 0 ? tx.raw("k25") : tx.raw("k26")}
        </p>
        <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k27")}<strong>&quot;Secret address in iCal format&quot;</strong>{tx.raw("k28")}</p>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="flex items-center gap-1.5 text-xs font-medium text-[var(--brand-green-dark)] hover:underline"
        >
          <HelpCircle className="h-3.5 w-3.5" />{tx.raw("k29")}</button>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-[var(--ink-soft)]">{tx.raw("k21")}</span>
            <ShareToggle value={newShared} onChange={setNewShared} />
          </div>
        </div>
        <div className="flex items-center gap-2 w-full">
          <Input
            value={icsUrl}
            onChange={(e) => setIcsUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveLink()}
            placeholder={tx.raw("k30")}
            className="text-xs"
          />
          <Button
            onClick={handleSaveLink}
            disabled={saving || !icsUrl.trim()}
            className="bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white shrink-0"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarCheck2 className="h-4 w-4" />}{tx.raw("k31")}</Button>
        </div>
      </div>

      <ProviderGuideDialog open={guideOpen} onOpenChange={setGuideOpen} />
    </div>
  );
}

function ShareToggle({ value, onChange }: { value: boolean; onChange: (shared: boolean) => void }) {
  const tx = useCalendarTx();
  const options: { key: string; shared: boolean; label: string }[] = [
    { key: "private", shared: false, label: tx.raw("k32") },
    { key: "team", shared: true, label: tx.raw("k33") },
  ];
  return (
    <div className="inline-flex rounded-md bg-[var(--bg-soft)] p-0.5 text-[11px]">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.shared)}
          className={cn(
            "rounded px-2 py-1 font-medium transition-colors",
            value === o.shared ? "bg-white shadow-sm text-[var(--ink)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
          )}
        >
          {tx.label(o.label)}
        </button>
      ))}
    </div>
  );
}

type GuideProvider = "google" | "outlook" | "other";

const guideProviders: { key: GuideProvider; label: string }[] = [
  { key: "google", label: "Google" },
  { key: "outlook", label: "Outlook" },
  { key: "other", label: "Other (Paste iCal URL)" },
];

function ProviderGuideDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const tx = useCalendarTx();
  const [provider, setProvider] = useState<GuideProvider>("google");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{tx.raw("k34")}</DialogTitle>
        </DialogHeader>
        <div className="flex gap-1.5 rounded-lg bg-[var(--bg-soft)] p-1">
          {guideProviders.map((p) => (
            <button
              key={p.key}
              onClick={() => setProvider(p.key)}
              className={cn(
                "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                provider === p.key ? "bg-white shadow-sm text-[var(--ink)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
              )}
            >
              {tx.label(p.label)}
            </button>
          ))}
        </div>
        {provider === "google" && <GoogleGuideSteps />}
        {provider === "outlook" && <OutlookGuideSteps />}
        {provider === "other" && <OtherGuideSteps />}
        <Button onClick={() => onOpenChange(false)} className="w-full bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white">{tx.raw("k35")}</Button>
      </DialogContent>
    </Dialog>
  );
}

function GoogleGuideSteps() {
  const tx = useCalendarTx();
  return (
    <ol className="space-y-4">
      <GuideStep icon={Globe} n={1} title={tx.raw("k36")}>{tx.raw("k37")}{" "}
        <a href="https://calendar.google.com" target="_blank" rel="noreferrer" className="text-[var(--brand-green-dark)] hover:underline font-medium">
          calendar.google.com
        </a>{" "}{tx.raw("k38")}</GuideStep>
      <GuideStep icon={Settings} n={2} title={tx.raw("k39")}>{tx.raw("k40")}<strong>⚙️</strong>{tx.raw("k41")}<strong>&quot;Settings&quot;</strong>
        <GuideShot>
          <div className="flex items-center justify-end gap-3 pb-1.5 border-b border-white/10">
            <Search className="h-3 w-3 text-white/30" />
            <span className="relative flex items-center justify-center h-4 w-4 rounded-full ring-2 ring-[var(--brand-green)]">
              <Settings className="h-3 w-3 text-white" />
            </span>
          </div>
          <div className="mt-1.5 ml-auto w-28 rounded-md bg-[#2d2e30] p-1 space-y-0.5">
            <div className="rounded px-1.5 py-1 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25">Settings</div>
            <div className="px-1.5 py-1 text-white/40">Trash</div>
            <div className="px-1.5 py-1 text-white/40">Appearance</div>
            <div className="px-1.5 py-1 text-white/40">Print</div>
          </div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={MousePointerClick} n={3} title={tx.raw("k42")}>{tx.raw("k43")}<strong>&quot;Settings for my calendars&quot;</strong>{tx.raw("k44")}<strong>{tx.raw("k45")}</strong>{tx.raw("k46")}<GuideShot>
          <div className="text-white/40 mb-1">Settings for my calendars</div>
          <div className="rounded px-1.5 py-1 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25 w-fit">{tx.raw("k47")}</div>
          <div className="px-1.5 py-1 text-white/40">Birthdays</div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={Copy} n={4} title={tx.raw("k48")}>{tx.raw("k49")}<strong>&quot;Integrate calendar&quot;</strong>{tx.raw("k50")}{" "}
        <strong>&quot;Secret address in iCal format&quot;</strong>{tx.raw("k51")}<p className="text-[11px] text-[var(--ink-soft)] mt-1">{tx.raw("k52")}<strong>&quot;Secret&quot;</strong>{tx.raw("k53")}</p>
        <GuideShot>
          <div className="pl-2 border-l border-white/10 space-y-0.5 mb-1.5">
            <div className="text-white/40 px-1 py-0.5">Calendar settings</div>
            <div className="text-white/40 px-1 py-0.5">Shared with</div>
            <div className="rounded px-1 py-0.5 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25 w-fit">Integrate calendar</div>
          </div>
          <div className="rounded bg-[#2d2e30] p-1.5 space-y-1">
            <div className="text-white/30 text-[9px]">Public address in iCal format</div>
            <div className="rounded bg-white/5 ring-1 ring-[var(--brand-green)] p-1">
              <div className="text-white/30 text-[9px]">Secret address in iCal format</div>
              <div className="flex items-center justify-between mt-0.5">
                <span className="text-white/70 tracking-widest">••••••••••</span>
                <span className="flex items-center gap-1 text-[var(--brand-green)]">
                  <Eye className="h-3 w-3" />
                  <Copy className="h-3 w-3" />
                </span>
              </div>
            </div>
          </div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={ClipboardPaste} n={5} title={tx.raw("k54")}>{tx.raw("k55")}<strong>{tx.raw("k56")}</strong>{tx.raw("k57")}</GuideStep>
    </ol>
  );
}

function OutlookGuideSteps() {
  const tx = useCalendarTx();
  return (
    <ol className="space-y-4">
      <GuideStep icon={Globe} n={1} title={tx.raw("k58")}>{tx.raw("k37")}{" "}
        <a href="https://outlook.office.com/calendar" target="_blank" rel="noreferrer" className="text-[var(--brand-green-dark)] hover:underline font-medium">
          outlook.office.com/calendar
        </a>{" "}{tx.raw("k59")}{" "}
        <a href="https://outlook.live.com/calendar" target="_blank" rel="noreferrer" className="text-[var(--brand-green-dark)] hover:underline font-medium">
          outlook.live.com/calendar
        </a>{" "}{tx.raw("k60")}</GuideStep>
      <GuideStep icon={Settings} n={2} title={tx.raw("k61")}>{tx.raw("k62")}<strong>⚙️</strong>{tx.raw("k63")}<strong>&quot;Settings&quot;</strong>{tx.raw("k64")}<GuideShot>
          <div className="flex items-center justify-end gap-2 pb-1">
            <span className="h-3.5 w-3.5 rounded-full bg-white/10" />
            <span className="relative flex items-center justify-center h-4 w-4 rounded-full ring-2 ring-[var(--brand-green)]">
              <Settings className="h-3 w-3 text-white" />
            </span>
            <span className="h-4 w-4 rounded-full bg-white/20" />
          </div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={MousePointerClick} n={3} title={tx.raw("k65")}>{tx.raw("k66")}<strong>&quot;Calendar&quot;</strong>{tx.raw("k67")}<strong>&quot;Shared calendars&quot;</strong>
        <GuideShot>
          <div className="flex gap-2">
            <div className="space-y-0.5 shrink-0">
              <div className="text-white/40 px-1 py-0.5">Account</div>
              <div className="text-white/40 px-1 py-0.5">General</div>
              <div className="text-white/40 px-1 py-0.5">Mail</div>
              <div className="rounded px-1 py-0.5 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25">Calendar</div>
              <div className="text-white/40 px-1 py-0.5">People</div>
            </div>
            <div className="pl-2 border-l border-white/10 space-y-0.5">
              <div className="text-white/40 px-1 py-0.5">View</div>
              <div className="text-white/40 px-1 py-0.5">Events and invitations</div>
              <div className="rounded px-1 py-0.5 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25 w-fit">Shared calendars</div>
              <div className="text-white/40 px-1 py-0.5">Customize actions</div>
            </div>
          </div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={ToggleRight} n={4} title={tx.raw("k68")}>{tx.raw("k69")}<strong>&quot;Publish a calendar&quot;</strong>{tx.raw("k70")}{" "}
        <strong>&quot;Select a calendar&quot;</strong>{tx.raw("k71")}<strong>&quot;Can view all details&quot;</strong>{tx.raw("k72")}{" "}
        <strong>&quot;Select permissions&quot;</strong>{tx.raw("k73")}<strong>&quot;Publish&quot;</strong>
        <GuideShot>
          <div className="rounded bg-[#2d2e30] p-1.5 space-y-1">
            <div className="text-white/30 text-[9px]">Publish a calendar</div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-white/70 text-[9px]">Select a calendar ▾</span>
              <span className="text-white/70 text-[9px]">Can view all details ▾</span>
            </div>
            <div className="rounded px-1.5 py-0.5 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25 w-fit text-[9px]">Publish</div>
          </div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={Copy} n={5} title={tx.raw("k74")}>{tx.raw("k75")}<strong>&quot;HTML:&quot;</strong>{tx.raw("k76")}<strong>&quot;ICS:&quot;</strong>{tx.raw("k77")}{" "}
        <strong>&quot;ICS&quot;</strong>{tx.raw("k78")}<strong>{tx.raw("k56")}</strong>
        <GuideShot>
          <div className="rounded bg-[#2d2e30] p-1.5 space-y-1 text-[9px]">
            <div className="text-white/50">HTML: https://outlook.office365.com/owa/calendar/.../calendar.html</div>
            <div className="rounded px-1 py-0.5 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25">
              ICS: https://outlook.office365.com/owa/calendar/.../calendar.ics
            </div>
          </div>
        </GuideShot>
      </GuideStep>
    </ol>
  );
}

function OtherGuideSteps() {
  const tx = useCalendarTx();
  return (
    <ol className="space-y-4">
      <GuideStep icon={Search} n={1} title={tx.raw("k79")}>{tx.raw("k80")}<strong>&quot;Public Calendar&quot;</strong>, <strong>&quot;Share Calendar&quot;</strong>,{" "}
        <strong>&quot;Publish Calendar&quot;</strong>{tx.raw("k81")}<strong>&quot;Subscribe / iCal / ICS link&quot;</strong>
      </GuideStep>
      <GuideStep icon={MousePointerClick} n={2} title={tx.raw("k82")}>{tx.raw("k37")}{" "}
        <a href="https://www.icloud.com/calendar" target="_blank" rel="noreferrer" className="text-[var(--brand-green-dark)] hover:underline font-medium">
          icloud.com/calendar
        </a>{" "}{tx.raw("k83")}<strong>&quot;Public Calendar&quot;</strong>{tx.raw("k84")}<GuideShot>
          <div className="space-y-0.5">
            <div className="flex items-center justify-between rounded px-1.5 py-1 text-white ring-1 ring-[var(--brand-green)] bg-[var(--brand-green)]/25">
              <span>parguy2544</span>
              <span className="text-white/70">•••</span>
            </div>
            <div className="px-1.5 py-1 text-white/40">Work</div>
          </div>
        </GuideShot>
      </GuideStep>
      <GuideStep icon={Copy} n={3} title={tx.raw("k85")}>{tx.raw("k86")}<p className="text-[11px] text-[var(--ink-soft)] mt-1">{tx.raw("k87")}<code className="text-[10px]">webcal://p01-calendars.icloud.com/...</code> →{" "}
          <code className="text-[10px]">https://p01-calendars.icloud.com/...</code>
        </p>
      </GuideStep>
      <GuideStep icon={ClipboardPaste} n={4} title={tx.raw("k54")}>{tx.raw("k88")}<strong>{tx.raw("k56")}</strong>{tx.raw("k89")}</GuideStep>
    </ol>
  );
}

// A tiny self-contained mockup of the relevant slice of Google Calendar's
// UI (no external screenshot asset) — just enough visual layout to confirm
// "yes, this is the button" without relying on text description alone.
function GuideShot({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-2 rounded-lg border border-[var(--line)] bg-[#202124] p-2 text-[10px] font-sans leading-tight overflow-hidden">
      {children}
    </div>
  );
}

function GuideStep({
  icon: Icon,
  n,
  title,
  children,
}: {
  icon: React.ElementType;
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="h-7 w-7 rounded-full bg-[var(--accent)] text-[var(--brand-green-dark)] flex items-center justify-center text-xs font-bold shrink-0">
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-sm font-medium flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-[var(--ink-soft)]" /> {title}
        </p>
        <div className="text-xs text-[var(--ink-soft)] mt-0.5 leading-relaxed">{children}</div>
      </div>
    </li>
  );
}
