"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ExternalLink,
  Paperclip,
  Lock,
  Users,
  CheckCircle2,
  XCircle,
  Info,
} from "lucide-react";
import { Button } from "@/modules/report_task/components/ui/button";
import { Badge } from "@/modules/report_task/components/ui/badge";
import { Textarea } from "@/modules/report_task/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/modules/report_task/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/modules/report_task/components/ui/select";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/modules/report_task/components/ui/tooltip";
import { AttachmentPicker } from "@/modules/report_task/components/issue-report/attachment-picker";
import { DocAttachmentCard } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import { docThumbSrc, fileUrlWithName } from "@/lib/doc-thumb";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useIssueReportStore } from "@/modules/report_task/store/issue-report-store";
import { useIssueDeskConfigStore } from "@/modules/report_task/store/issue-desk-config-store";
import { useSettingsAccessStore } from "@/modules/report_task/store/settings-access-store";
import {
  canConfirmResolution,
  canEscalateIssue,
  canManageIssue,
  canReporterCloseOwnIssue,
  canSeeIssue,
  canSeeIssueMessage,
  canViewCompanyIssues,
  isIssueAgent,
} from "@/modules/report_task/lib/permissions";
import {
  formatWaitDuration,
  issueCategoryMeta,
  issueImpactMeta,
  issuePriorityMeta,
  issueStatusMeta,
  nextStatusOptions,
  reporterStatusGroup,
  reporterStatusGroupMeta,
  ticketAcceptance,
} from "@/modules/report_task/lib/issue-meta";
import { selfHelpEnabled } from "@/modules/help/config";
import { StatusStrip } from "@/modules/help/status-strip";
import { POST_TRIAGE_STATUSES, type IssueAttachment, type IssueAudience, type IssueMessage, type IssuePriority, type IssueStatus, type IssueTicket } from "@/modules/report_task/types/issue";
import { getUser, users } from "@/modules/report_task/lib/directory";
import { relativeTime, formatDate } from "@/modules/report_task/lib/format";
import { cn } from "@/modules/report_task/lib/utils";
import { markMyIssueTicketRead, notifyIssueReplyFromReporter } from "@/modules/report_task/lib/issue-notify";
import { useMaintenanceNotifStore } from "@/modules/notifications/use-maintenance-notifications";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import type { AreaTx } from "@/lib/area-tx/core";

export default function IssueTicketDetailPage() {
  const tx = useHrUiTx();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const tickets = useIssueReportStore((s) => s.tickets);
  const config = useIssueDeskConfigStore((s) => s.config);
  const grants = useSettingsAccessStore((s) => s.grants);
  const markRead = useIssueReportStore((s) => s.markRead);
  const markReferenceRead = useMaintenanceNotifStore((s) => s.markReadByReference);

  const ticket = tickets.find((t) => t.id === params.id);

  // Read-only company-wide oversight (CEO/owner or whoever they delegated
  // it to, typically IT) — sees the ticket + its "all"-audience thread, same
  // as canSeeIssue/canSeeIssueMessage below already fold in.
  const canOversee = canViewCompanyIssues(viewingAsUserId, grants);
  const canSee = ticket ? canSeeIssue(ticket, config, viewingAsUserId, canOversee) : false;
  // Retired for every company, owner included — claim/assign/priority/staff
  // notes now live only in SmartBoss's own admin console. See the matching
  // comment on isIssueAgent in lib/permissions.ts.
  const isDeskView = false;
  const [tab, setTab] = useState<IssueAudience>("all");

  // เปิดดูตั๋วนี้แล้ว — แจ้งเตือนของตั๋วนี้ที่ยังไม่อ่านถือว่าอ่านแล้ว (ตัวเลขแดงลดลงเอง)
  // — markMyIssueTicketRead มาร์คใน DB ตรงๆ (server action) ส่วน
  // markReferenceRead อัปเดต store ฝั่ง client ด้วย ให้เลขที่ tile/เมนูอื่นๆ
  // ลดลงทันทีในแท็บนี้เลยโดยไม่ต้องรอรีเฟรชหน้า (เดิมมีแต่ตัวแรก ทำให้ DB
  // ถูกมาร์คอ่านจริง แต่ badge ที่ยังจำค่าเก่าจาก store ไว้ไม่รู้เรื่องด้วย)
  const ticketId = ticket?.id;
  useEffect(() => {
    if (!ticketId) return;
    void markMyIssueTicketRead(ticketId);
    void markReferenceRead(ticketId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId]);

  const visibleMessages = useMemo(
    () => (ticket ? ticket.messages.filter((m) => m.audience === tab && canSeeIssueMessage(m, ticket, config, viewingAsUserId, canOversee)) : []),
    [ticket, tab, config, viewingAsUserId, canOversee]
  );

  useEffect(() => {
    if (!ticket) return;
    const unreadIds = visibleMessages.filter((m) => !m.readBy.includes(viewingAsUserId)).map((m) => m.id);
    if (unreadIds.length > 0) markRead(ticket.id, unreadIds, viewingAsUserId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket?.id, tab, visibleMessages.length]);

  if (!ticket) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
        <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k223")}</p>
        <Button variant="outline" onClick={() => router.push("/issue-reports")}>
          <ArrowLeft className="h-4 w-4" />{tx.raw("k224")}</Button>
      </div>
    );
  }

  if (!canSee) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
        <p className="text-sm text-[var(--ink-soft)]">{tx.raw("k225")}</p>
        <Button variant="outline" onClick={() => router.push("/issue-reports")}>
          <ArrowLeft className="h-4 w-4" />{tx.raw("k224")}</Button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-4">
      {/* ปุ่มย้อนกลับอยู่ที่มุมซ้ายของแถบบนแล้ว (ดู report-task-scaffold.tsx) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
        <div className="order-2 lg:order-1 flex h-[calc(100dvh-13rem)] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-white lg:h-[calc(100dvh-9rem)]">
          <TicketThreadHeader ticket={ticket} isDeskView={isDeskView} tab={tab} setTab={setTab} />
          <TicketTimeline messages={visibleMessages} tab={tab} viewingAsUserId={viewingAsUserId} />
          {ticket.status === "pending_verify" && canConfirmResolution(ticket, config, viewingAsUserId) && (
            <ResolutionConfirmBar ticket={ticket} viewingAsUserId={viewingAsUserId} />
          )}
          {/* Read-only for a company overseer (CEO/IT) — they can see the
              thread and status, never post as if they were the reporter or
              staff. Posting a reply is reporter-only now that there's no
              more in-company agent to reply as staff either. */}
          {ticket.reporterId === viewingAsUserId ? (
            <TicketComposer ticket={ticket} tab={tab} viewingAsUserId={viewingAsUserId} isDeskView={isDeskView} />
          ) : (
            canOversee && (
              <p className="border-t border-[var(--line)] px-4 py-3 text-xs text-[var(--ink-soft)]">{tx.raw("k226")}</p>
            )
          )}
        </div>

        <div className="order-1 lg:order-2 min-w-0">
          <TicketSidePanel ticket={ticket} viewingAsUserId={viewingAsUserId} config={config} isDeskView={isDeskView} allTickets={tickets} />
        </div>
      </div>
    </div>
  );
}

function TicketThreadHeader({
  ticket,
  isDeskView,
  tab,
  setTab,
}: {
  ticket: IssueTicket;
  isDeskView: boolean;
  tab: IssueAudience;
  setTab: (t: IssueAudience) => void;
}) {
  const tx = useHrUiTx();
  const reporter = getUser(ticket.reporterId);
  return (
    <div className="p-4 border-b border-[var(--line)] flex flex-col gap-2">
      <div>
        <p className="text-xs font-mono text-[var(--ink-soft)]">{ticket.code}</p>
        <h1 className="text-lg font-semibold">{ticket.title}</h1>
        <p className="text-xs text-[var(--ink-soft)] mt-0.5">{tx.raw("k227")}{reporter?.name} · {relativeTime(ticket.createdAt, tx.en)}
        </p>
      </div>
      {isDeskView && (
        <div className="flex items-center gap-1.5">
          <TabButton active={tab === "all"} onClick={() => setTab("all")} icon={<Users className="h-3.5 w-3.5" />} label={tx.raw("k228")} />
          <TabButton active={tab === "staff"} onClick={() => setTab("staff")} icon={<Lock className="h-3.5 w-3.5" />} label={tx.raw("k229")} />
        </div>
      )}
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active ? "border-[var(--brand-green)] bg-[var(--accent)] text-[var(--brand-green-dark)]" : "border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]"
      )}
    >
      {icon} {label}
    </button>
  );
}

/** วันที่แบบไทยสั้น ๆ ไว้คั่นวันในแชท เหมือน LINE */
function dayKey(tx: AreaTx, iso: string): string {
  return new Date(iso).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { day: "numeric", month: "long", year: "numeric" });
}

function clock(tx: AreaTx, iso: string): string {
  return new Date(iso).toLocaleTimeString(tx.en ? "en-GB" : "th-TH", { hour: "2-digit", minute: "2-digit" });
}

/** แชทสไตล์ LINE — ข้อความของคนอื่นชิดซ้าย (มีรูป+ชื่อ) ของเรา (สีเขียว) ชิดขวา
 * เหตุการณ์ระบบ (รับเรื่อง/เปลี่ยนสถานะ) เป็นป้ายเทาตรงกลาง คั่นวันด้วยป้ายวันที่ และ
 * เลื่อนลงล่างสุดเองเมื่อมีข้อความใหม่ */
function TicketTimeline({ messages, tab, viewingAsUserId }: { messages: IssueMessage[]; tab: IssueAudience; viewingAsUserId: string }) {
  const tx = useHrUiTx();
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[var(--bg-soft)] px-3 py-4 sm:px-5 flex flex-col gap-2.5">
      {messages.length === 0 && (
        <p className="text-xs text-[var(--ink-soft)] text-center py-8">
          {tab === "staff" ? tx.raw("k230") : tx.raw("k231")}
        </p>
      )}
      {messages.map((m, i) => {
        const day = dayKey(tx, m.createdAt);
        const showDay = i === 0 || day !== dayKey(tx, messages[i - 1]!.createdAt);
        return (
          <div key={m.id} className="flex flex-col gap-2.5">
            {showDay && (
              <div className="self-center rounded-full bg-black/10 px-3 py-0.5 text-[11px] text-[var(--ink-soft)]">{day}</div>
            )}
            {m.kind === "event" ? (
              <div className="self-center max-w-[90%] rounded-full bg-black/5 px-3 py-1 text-center text-[11px] text-[var(--ink-soft)]">
                {m.body} · {clock(tx, m.createdAt)}
              </div>
            ) : (
              <MessageBubble message={m} mine={m.authorId === viewingAsUserId} />
            )}
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

function MessageBubble({ message, mine }: { message: IssueMessage; mine: boolean }) {
  const tx = useHrUiTx();
  const author = getUser(message.authorId);
  const bubble = (
    <div
      className={cn(
        "min-w-0 rounded-2xl px-3 py-2 text-sm shadow-sm",
        mine ? "rounded-br-md bg-emerald-200 text-[var(--ink)]" : "rounded-bl-md border border-[var(--line)] bg-white",
        message.audience === "staff" && "bg-amber-50"
      )}
    >
      {message.body && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
      {message.attachments.length > 0 && (
        <div className={cn("flex flex-wrap gap-2", message.body && "mt-2")}>
          {message.attachments.map((a: IssueAttachment) =>
            a.isPreviewable ? (
              <img key={a.id} src={a.url} alt={a.name} className="h-28 w-28 rounded-lg object-cover border border-[var(--line)]" />
            ) : docThumbSrc({ url: a.url }) ? (
              <a key={a.id} href={fileUrlWithName(a.url, a.name)} target="_blank" rel="noreferrer" className="block">
                <DocAttachmentCard media={{ url: a.url, name: a.name, mime: a.mime, size: a.size }} />
              </a>
            ) : (
              <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-md border border-[var(--line)] bg-white px-2 py-1 text-xs">
                <Paperclip className="h-3 w-3" /> {a.name}
              </a>
            )
          )}
        </div>
      )}
    </div>
  );
  const time = <span className="shrink-0 self-end pb-0.5 text-[10px] text-[var(--ink-soft)]">{clock(tx, message.createdAt)}</span>;

  if (mine) {
    return (
      <div className="flex items-end justify-end gap-1.5">
        {time}
        <div className="max-w-[80%] sm:max-w-[70%]">{bubble}</div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <Avatar className="h-8 w-8 shrink-0"><AvatarFallback className="text-[10px] bg-[var(--accent)]">{author?.avatar}</AvatarFallback></Avatar>
      <div className="flex min-w-0 max-w-[80%] flex-col gap-0.5 sm:max-w-[70%]">
        <span className="text-[11px] text-[var(--ink-soft)]">{author?.name}</span>
        <div className="flex items-end gap-1.5">
          {bubble}
          {time}
        </div>
      </div>
    </div>
  );
}

function ResolutionConfirmBar({ ticket, viewingAsUserId }: { ticket: IssueTicket; viewingAsUserId: string }) {
  const tx = useHrUiTx();
  const confirmResolution = useIssueReportStore((s) => s.confirmResolution);
  const isReporter = ticket.reporterId === viewingAsUserId;
  const [reasonOpen, setReasonOpen] = useState<"worked" | "not_worked" | null>(null);
  const [reason, setReason] = useState("");

  function act(worked: boolean) {
    if (!isReporter && !reason.trim()) {
      setReasonOpen(worked ? "worked" : "not_worked");
      return;
    }
    confirmResolution(ticket.id, viewingAsUserId, worked, !isReporter ? reason.trim() : undefined);
    setReasonOpen(null);
    setReason("");
  }

  return (
    <div className="border-t border-[var(--line)] p-4 bg-blue-50/50 flex flex-col gap-2">
      <p className="text-sm font-medium">{tx.raw("k232")}</p>
      {reasonOpen && (
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={tx.raw("k233")}
          rows={2}
          autoFocus
        />
      )}
      <div className="flex gap-2">
        <Button className="bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white" onClick={() => act(true)}>
          <CheckCircle2 className="h-4 w-4" />{tx.raw("k234")}</Button>
        <Button variant="outline" onClick={() => act(false)}>
          <XCircle className="h-4 w-4" />{tx.raw("k235")}</Button>
        {reasonOpen && (
          <Button variant="ghost" onClick={() => { setReasonOpen(null); setReason(""); }}>{tx.raw("k8")}</Button>
        )}
      </div>
    </div>
  );
}

function TicketComposer({
  ticket,
  tab,
  viewingAsUserId,
  isDeskView,
}: {
  ticket: IssueTicket;
  tab: IssueAudience;
  viewingAsUserId: string;
  isDeskView: boolean;
}) {
  const tx = useHrUiTx();
  const addMessage = useIssueReportStore((s) => s.addMessage);
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<IssueAttachment[]>([]);

  function send() {
    if (!body.trim() && attachments.length === 0) return;
    addMessage(ticket.id, viewingAsUserId, body.trim(), tab, attachments);
    // เขียนจริงผ่าน ServerStoreSync ของ store นี้เองอยู่แล้ว (debounce 500ms)
    // — fire-and-forget แค่ไปเรียกทีมที่รับผิดชอบตั๋วนี้มาดู ไม่ผูกกับผลลัพธ์
    // ของการส่งข้อความจริงเลย
    void notifyIssueReplyFromReporter(ticket.id, ticket.title, ticket.assigneeId);
    setBody("");
    setAttachments([]);
  }

  return (
    <div className="border-t border-[var(--line)] p-4 flex flex-col gap-2">
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={tab === "staff" ? tx.raw("k236") : tx.raw("k237")}
        rows={2}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") send();
        }}
      />
      <AttachmentPicker attachments={attachments} onChange={setAttachments} uploadedBy={viewingAsUserId} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--ink-soft)]">
          {tab === "staff" ? tx.raw("k238") : tx.raw("k239")}
        </p>
        <Button size="sm" className="bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white" onClick={send}>{tx.raw("k240")}</Button>
      </div>
    </div>
  );
}

function TicketSidePanel({
  ticket,
  viewingAsUserId,
  config,
  isDeskView,
  allTickets,
}: {
  ticket: IssueTicket;
  viewingAsUserId: string;
  config: { recipientDepartmentIds: string[]; extraAgentUserIds: string[] };
  isDeskView: boolean;
  allTickets: IssueTicket[];
}) {
  const tx = useHrUiTx();
  const setStatus = useIssueReportStore((s) => s.setStatus);
  const setPriority = useIssueReportStore((s) => s.setPriority);
  const setAssignee = useIssueReportStore((s) => s.setAssignee);

  const canManage = canManageIssue(config, viewingAsUserId);
  const canCloseOwn = canReporterCloseOwnIssue(ticket, viewingAsUserId);
  const canEscalate = canEscalateIssue(ticket, config, viewingAsUserId, POST_TRIAGE_STATUSES);

  const [escalatePromptOpen, setEscalatePromptOpen] = useState(false);
  const [whatWasChecked, setWhatWasChecked] = useState("");
  const [rejectPromptOpen, setRejectPromptOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [duplicatePromptOpen, setDuplicatePromptOpen] = useState(false);
  const [duplicateCode, setDuplicateCode] = useState("");

  const agentCandidates = users.filter((u) => isIssueAgent(config, u.id));
  const reporter = getUser(ticket.reporterId);
  const groupMeta = reporterStatusGroupMeta[reporterStatusGroup(ticket.status)];
  const acceptance = ticketAcceptance(ticket);

  function handleStatusChange(status: IssueStatus) {
    if (status === "escalated" && !ticket.escalatedAt) {
      setEscalatePromptOpen(true);
      return;
    }
    if (status === "rejected") {
      setRejectPromptOpen(true);
      return;
    }
    if (status === "duplicate") {
      setDuplicatePromptOpen(true);
      return;
    }
    setStatus(ticket.id, status, viewingAsUserId);
  }

  function confirmEscalate() {
    if (!whatWasChecked.trim()) {
      toast.error(tx.raw("k241"));
      return;
    }
    setStatus(ticket.id, "escalated", viewingAsUserId, { whatWasChecked: whatWasChecked.trim() });
    setEscalatePromptOpen(false);
    setWhatWasChecked("");
  }

  function confirmReject() {
    if (!rejectReason.trim()) {
      toast.error(tx.raw("k242"));
      return;
    }
    setStatus(ticket.id, "rejected", viewingAsUserId, { rejectReason: rejectReason.trim() });
    setRejectPromptOpen(false);
    setRejectReason("");
  }

  function confirmDuplicate() {
    const target = allTickets.find((t) => t.code.toLowerCase() === duplicateCode.trim().toLowerCase());
    if (!target) {
      toast.error(tx.raw("k243"));
      return;
    }
    setStatus(ticket.id, "duplicate", viewingAsUserId, { duplicateOfId: target.id });
    setDuplicatePromptOpen(false);
    setDuplicateCode("");
  }

  const [confirmingSelfClose, setConfirmingSelfClose] = useState(false);

  function claim() {
    setStatus(ticket.id, "triaged", viewingAsUserId);
    setAssignee(ticket.id, viewingAsUserId, viewingAsUserId);
  }

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-white p-4 flex flex-col gap-4 lg:sticky lg:top-20">
      <div>
        <p className="text-xs text-[var(--ink-soft)] mb-1">{tx.raw("k244")}</p>
        {!isDeskView && selfHelpEnabled() && <StatusStrip status={ticket.status} en={tx.en} />}
        {isDeskView && canManage && ticket.status === "new" ? (
          // One big, single action instead of "open the status dropdown, pick
          // รับเรื่องแล้ว, then separately assign yourself" — see
          // ISSUE_DESK_AUDIT_2026-08-08.md §C2.
          <Button
            className="w-full bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white"
            onClick={claim}
          >{tx.raw("k245")}</Button>
        ) : isDeskView && canManage ? (
          <Select value={ticket.status} onValueChange={(v) => v && handleStatusChange(v as IssueStatus)}>
            <SelectTrigger className="w-full"><SelectValue>{tx.label(issueStatusMeta[ticket.status].label)}</SelectValue></SelectTrigger>
            <SelectContent>
              {nextStatusOptions(ticket.status).map((s) => (
                <SelectItem key={s} value={s}>{tx.label(issueStatusMeta[s].label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="outline" className={cn("gap-1.5", groupMeta.className)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", groupMeta.dot)} /> {tx.label(groupMeta.label)}
          </Badge>
        )}
        {isDeskView && <p className="text-[11px] text-[var(--ink-soft)] mt-1.5">{tx.raw("k246")}{formatWaitDuration(ticket.createdAt, tx.en)}</p>}
        {!isDeskView && (
          <p className={cn("mt-2 flex items-center gap-1.5 text-xs font-medium", acceptance.accepted ? "text-teal-700" : "text-amber-700")}>
            <span className={cn("h-1.5 w-1.5 rounded-full", acceptance.accepted ? "bg-teal-500" : "bg-amber-500")} />
            {tx.label(acceptance.label)}
            {acceptance.accepted && acceptance.at && (
              <span className="font-normal text-[var(--ink-soft)]">· {relativeTime(acceptance.at, tx.en)}</span>
            )}
          </p>
        )}
        {canCloseOwn && !isDeskView && ticket.status !== "resolved" && (
          confirmingSelfClose ? (
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="text-[var(--ink-soft)]">{tx.raw("k247")}</span>
              <button
                className="font-medium text-[var(--brand-green-dark)] hover:underline"
                onClick={() => setStatus(ticket.id, "resolved", viewingAsUserId)}
              >{tx.raw("k248")}</button>
              <button className="text-[var(--ink-soft)] hover:underline" onClick={() => setConfirmingSelfClose(false)}>{tx.raw("k8")}</button>
            </div>
          ) : (
            <button
              className="mt-2 text-xs text-[var(--ink-soft)] hover:text-[var(--ink)] hover:underline"
              onClick={() => setConfirmingSelfClose(true)}
            >{tx.raw("k249")}</button>
          )
        )}
      </div>

      {escalatePromptOpen && (
        <PromptBlock
          label={tx.raw("k250")}
          value={whatWasChecked}
          onChange={setWhatWasChecked}
          onConfirm={confirmEscalate}
          onCancel={() => setEscalatePromptOpen(false)}
        />
      )}
      {rejectPromptOpen && (
        <PromptBlock label={tx.raw("k251")} value={rejectReason} onChange={setRejectReason} onConfirm={confirmReject} onCancel={() => setRejectPromptOpen(false)} />
      )}
      {duplicatePromptOpen && (
        <PromptBlock label={tx.raw("k252")} value={duplicateCode} onChange={setDuplicateCode} onConfirm={confirmDuplicate} onCancel={() => setDuplicatePromptOpen(false)} />
      )}

      {isDeskView && canManage && (
        <div>
          <p className="text-xs text-[var(--ink-soft)] mb-1">{tx.raw("k253")}</p>
          <Select value={ticket.priority} onValueChange={(v) => v && setPriority(ticket.id, v as IssuePriority, viewingAsUserId)}>
            <SelectTrigger className="w-full"><SelectValue>{tx.label(issuePriorityMeta[ticket.priority].label)}</SelectValue></SelectTrigger>
            <SelectContent>
              {(Object.keys(issuePriorityMeta) as IssuePriority[]).map((p) => (
                <SelectItem key={p} value={p}>{tx.label(issuePriorityMeta[p].label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {isDeskView && canManage && (
        <div>
          <p className="text-xs text-[var(--ink-soft)] mb-1">{tx.raw("k254")}</p>
          <Select value={ticket.assigneeId ?? "__none"} onValueChange={(v) => setAssignee(ticket.id, v === "__none" ? null : v, viewingAsUserId)}>
            <SelectTrigger className="w-full"><SelectValue>{ticket.assigneeId ? getUser(ticket.assigneeId)?.name : tx.raw("k255")}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">{tx.raw("k255")}</SelectItem>
              {agentCandidates.map((u) => (
                <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="border-t border-[var(--line)] pt-3 flex flex-col gap-1.5 text-xs">
        <Row label={tx.raw("k256")} value={issueCategoryMeta[ticket.category].label} />
        <Row label={tx.raw("k257")} value={issueImpactMeta[ticket.impact].label} />
        {isDeskView && (
          <>
            {/* Debug context — meaningful to whoever's diagnosing the ticket,
             * meaningless (and a little "why is the system watching me?"
             * unsettling) to the reporter. See ISSUE_DESK_AUDIT_2026-08-08.md §C1. */}
            <Row
              label={tx.raw("k258")}
              value={ticket.context.pageUrl}
              info={tx.raw("k259")}
            />
            {ticket.context.viewport && (
              <Row
                label={tx.raw("k260")}
                value={ticket.context.viewport}
                info={tx.raw("k261")}
              />
            )}
          </>
        )}
        {ticket.whatWasChecked && <Row label={tx.raw("k262")} value={ticket.whatWasChecked} />}
        {ticket.rejectReason && <Row label={tx.raw("k251")} value={ticket.rejectReason} />}
        {ticket.duplicateOfId && (
          <div className="flex items-center gap-1 text-[var(--brand-green-dark)]">
            <ExternalLink className="h-3 w-3" />
            <a href={`/issue-reports/${ticket.duplicateOfId}`} className="hover:underline">{tx.raw("k263")}{allTickets.find((t) => t.id === ticket.duplicateOfId)?.code ?? "-"}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, info }: { label: string; value: string; info?: string }) {
  const tx = useHrUiTx();
  return (
    <div className="flex justify-between gap-3">
      <span className="text-[var(--ink-soft)] shrink-0 inline-flex items-center gap-1">
        {label}
        {info && (
          <Tooltip>
            <TooltipTrigger render={<button type="button" aria-label={tx("k264", { p0: String(label) })} className="text-[var(--ink-soft)]/70 hover:text-[var(--ink)]" />}>
              <Info className="h-3 w-3" />
            </TooltipTrigger>
            <TooltipContent className="max-w-[220px] text-left">{info}</TooltipContent>
          </Tooltip>
        )}
      </span>
      <span className="text-right break-all">{value}</span>
    </div>
  );
}

function PromptBlock({
  label,
  value,
  onChange,
  onConfirm,
  onCancel,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const tx = useHrUiTx();
  return (
    <div className="rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] p-2.5 flex flex-col gap-2">
      <p className="text-xs font-medium">{label}</p>
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} rows={2} autoFocus />
      <div className="flex gap-2">
        <Button size="sm" onClick={onConfirm}>{tx.raw("k248")}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>{tx.raw("k8")}</Button>
      </div>
    </div>
  );
}
