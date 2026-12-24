import { NextResponse } from "next/server";
import { getSession, hasPermission, type OrgSession } from "@smartboss/auth";
import { logErrorRef } from "@/lib/error-ref";
import { thaiHolidayEvents } from "@/modules/report_task/data/thai-holidays";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { readStorePayload } from "@/modules/report_task/lib/db/store-read";
import { canManage, withDirectory } from "@/modules/report_task/lib/directory";
import { photoCount } from "@/modules/report_task/lib/report-attachment-kind";
import { buildDateExemptions } from "@/modules/report_task/lib/report-feed-exemptions";
import { bulletsFromText } from "@/modules/report_task/lib/report-feed-rich-text";
import { diffSlice } from "@/modules/report_task/lib/store-delta";
import { checkReportFormat, formatProblem, formatTemplate } from "@/modules/report_task/lib/report-format";
import { canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import { normalizeEarlySubmitDays } from "@/modules/report_task/lib/submission-rounds";
import { uuid } from "@/modules/report_task/lib/uuid";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { useAttachmentSettingsStore } from "@/modules/report_task/store/attachment-settings-store";
import { defaultReminderSettings, type ReminderSettings } from "@/modules/report_task/store/reminder-settings-store";
import { normalizeReportFeedSlice, useReportFeedStore } from "@/modules/report_task/store/report-feed-store";
import { useReportPenaltySettingsStore } from "@/modules/report_task/store/report-penalty-settings-store";
import { useRoutineDayOffStore } from "@/modules/report_task/store/routine-dayoff-store";
import type { CalendarEvent } from "@/modules/report_task/types";
import { loadDirectory, runInStores, saveSideEffects, saveStore, saveStorePatch } from "../_lib/stores";
import { dueRounds, minutesOf, type DueContext } from "./round";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface MiniReportRound {
  topicId: string;
  roundId: string;
  room: string;
  round: string;
  time: string;
  late: boolean;
  /** เลยเวลาปิดรับแล้ว ส่งไม่ได้ */
  locked: boolean;
  minImages: number;
  maxImages: number;
  /** ข้อความตั้งต้นตามหัวข้อที่รอบนี้บังคับ ("" = ไม่บังคับ) */
  template: string;
  needsColor: boolean;
  link: string;
}

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** ข้อมูลชุดเดียวกับที่ฟอร์มโพสต์บนเว็บใช้ตัดสินรอบ/วันหยุด/เวลาปิดรับ */
async function load(session: OrgSession) {
  const { orgId, userId } = session;
  const payload = async <T>(key: string) => (await readStorePayload(orgId, userId, key)).payload as T;
  const [dir, feed, leaves, holidaySlice, overtime, routine, reminder, early, attachments] = await Promise.all([
    loadDirectory(session),
    readStore<Record<string, unknown>>(orgId, "report-feed"),
    payload<CalendarEvent[]>("leaves"),
    payload<{ holidays: CalendarEvent[]; holidaysAreLeaveCredit?: boolean; outings?: never[] }>("holidays"),
    payload<CalendarEvent[]>("overtime"),
    readStore<object>(orgId, "routine-dayoff"),
    readStore<Partial<ReminderSettings>>(orgId, "reminder-settings"),
    readStore<number>(orgId, "report-early-submit-days"),
    readStore<{ maxImagesPerReportPost?: number }>(orgId, "attachment-settings"),
  ]);
  const slice = normalizeReportFeedSlice(feed.data ?? {});
  const known = new Set(holidaySlice.holidays.map((h) => h.id));
  const dayOff = { ...useRoutineDayOffStore.getState(), ...routine.data };
  const exemptions = buildDateExemptions(
    leaves,
    [...holidaySlice.holidays, ...thaiHolidayEvents.filter((h) => !known.has(h.id))],
    { pickedDates: dayOff.pickedDates, rules: dayOff.rules, ruleExceptions: dayOff.ruleExceptions },
    undefined,
    holidaySlice.holidaysAreLeaveCredit === true,
    overtime,
    holidaySlice.outings ?? []
  );
  const context: DueContext = {
    userId,
    now: new Date(),
    posts: slice.posts,
    submitterGroups: slice.submitterGroups,
    earlySubmitDays: early.data == null ? useReportPenaltySettingsStore.getState().earlySubmitDays : normalizeEarlySubmitDays(early.data),
    exemptions,
    lock: { ...defaultReminderSettings.submissionLock, ...reminder.data?.submissionLock },
  };
  const maxImages = attachments.data?.maxImagesPerReportPost ?? useAttachmentSettingsStore.getState().settings.maxImagesPerReportPost;
  return { dir, feed, slice, context, maxImages };
}

/** ต้องเรียกใน withDirectory (สิทธิ์ห้องอ่านรายชื่อ/แผนก) */
function myRounds(data: Awaited<ReturnType<typeof load>>) {
  const { slice, context, maxImages } = data;
  const nowMinutes = context.now.getHours() * 60 + context.now.getMinutes();
  return slice.topics
    .filter((t) => !t.archived && !t.isCategory && canSeeReportTopic(t.visibility, context.userId))
    .filter((t) => t.postPermission !== "managersOnly" || canManage(context.userId))
    .flatMap((topic) => {
      const { rounds, locked } = dueRounds(topic, context);
      return rounds.map((r) => {
        const needsColor = r.requireStatusColor !== false;
        const item: MiniReportRound = {
          topicId: topic.id,
          roundId: r.id,
          room: topic.name,
          round: r.label,
          time: r.time,
          late: nowMinutes > minutesOf(r.time),
          locked,
          minImages: r.minImages ?? 0,
          maxImages,
          template: formatTemplate(r.requiredTopics ?? [], needsColor),
          needsColor,
          link: `/chat-report/report-feed?topic=${encodeURIComponent(topic.id)}`,
        };
        return { item, topic, round: r };
      });
    });
}

/** รายงานที่ฉันต้องส่งวันนี้และยังไม่ได้ส่ง */
export async function GET() {
  const session = await getSession();
  if (!session?.orgId) return fail("ไม่ได้เข้าสู่ระบบ", 401);
  if (!hasPermission(session, REPORT_TASK_PERMS.reportView)) return NextResponse.json({ canView: false, items: [] });
  try {
    const data = await load(session as OrgSession);
    const items = withDirectory(data.dir, () => myRounds(data))
      .map((r) => r.item)
      .sort((a, b) => a.time.localeCompare(b.time));
    return NextResponse.json({ canView: true, items });
  } catch (error) {
    return fail(`โหลดรายงานไม่สำเร็จ (รหัส ${logErrorRef("m/reports GET", error)})`, 500);
  }
}

interface Body {
  topicId?: unknown;
  roundId?: unknown;
  title?: unknown;
  text?: unknown;
  images?: unknown;
}

/**
 * ส่งรายงานของรอบวันนี้ — สร้างโพสต์ด้วย addPost ของ report-feed-store (แจ้งเตือน/แท็กเดียวกับเว็บ)
 * บันทึกผ่าน PUT /api/report-task/store/report-feed (ตรวจหัวข้อ/สีซ้ำ คะแนน AI ฯลฯ)
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return fail("ไม่ได้เข้าสู่ระบบ", 401);
  if (!hasPermission(session, REPORT_TASK_PERMS.reportView)) return fail("บัญชีนี้ยังไม่มีสิทธิ์ส่งรายงาน", 403);
  const body = ((await request.json().catch(() => null)) ?? {}) as Body;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 300) : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 20_000) : "";
  if (!title) return fail("ใส่หัวข้อรายงาน", 400);
  const { orgId, userId } = session;
  // รับเฉพาะไฟล์ที่อัปโหลดเข้าโฟลเดอร์รายงานของบริษัทตัวเอง
  const prefix = `/api/files/${orgId}/report-task/`;
  const sent = Array.isArray(body.images) ? (body.images as { url?: unknown; name?: unknown; size?: unknown }[]) : [];
  const images = sent
    .filter((i) => typeof i?.url === "string" && i.url.startsWith(prefix) && !i.url.includes(".."))
    .map((i) => ({ id: `img-${uuid()}`, url: i.url as string, name: String(i.name ?? "").slice(0, 120), mime: "image/jpeg", size: Number(i.size) || 0 }));
  // ไม่ทิ้งรูปเงียบ ๆ แล้วบอกว่าส่งสำเร็จ
  if (images.length !== sent.length) return fail("แนบรูปไม่สำเร็จ ลองเลือกรูปใหม่อีกครั้ง", 422);

  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const data = await load(session as OrgSession);
      const found = withDirectory(data.dir, () => myRounds(data)).find(
        (r) => r.item.topicId === body.topicId && r.item.roundId === body.roundId
      );
      if (!found) return fail("ไม่มีรอบรายงานนี้ที่คุณต้องส่ง (อาจส่งไปแล้ว)", 409);
      const { item, topic, round } = found;
      if (item.locked) return fail("เลยเวลาปิดรับรายงานแล้ว", 422);
      if (images.length > item.maxImages) return fail(`แนบได้สูงสุด ${item.maxImages} รูปต่อโพสต์`, 422);
      if (photoCount(images) < item.minImages) return fail(`รอบนี้ต้องแนบรูปอย่างน้อย ${item.minImages} รูป`, 422);
      const topics = round.requiredTopics ?? [];
      const check = checkReportFormat([title, "", text].join("\n"), topics, item.needsColor);
      if (topics.length > 0 && !check.ok) return fail(formatProblem(check) ?? "ยังไม่ครบตามรูปแบบของรอบ", 422);
      const sections = [{ id: `sec-${uuid()}`, heading: "", bullets: bulletsFromText(text) }].filter((s) => s.bullets.length > 0);

      const out = runInStores(
        data.dir,
        userId,
        [[useReportFeedStore, { topics: data.slice.topics, posts: data.slice.posts, submitterGroups: data.slice.submitterGroups }]],
        () => {
          useReportFeedStore.getState().addPost(topic.id, userId, {
            title,
            sections,
            images,
            tagIds: [],
            roundId: round.id,
            roundTimeAtSubmission: round.time,
            excludeFromSubmission: false,
          });
          return useReportFeedStore.getState().posts.at(-1)!;
        }
      );
      const current = data.feed.data ?? {};
      const next = { ...current, posts: [...((current.posts as unknown[] | undefined) ?? []), out.result] };
      // ส่งเฉพาะโพสต์ใหม่เหมือนเว็บ — ฟีดทั้งก้อนใหญ่เกินเพดานของ route ได้ · ส่งเต็มเมื่อคำนวณส่วนต่างไม่ได้
      const patch = data.feed.version ? diffSlice(current, next) : null;
      const saved = patch
        ? await saveStorePatch("report-feed", patch, data.feed.version)
        : await saveStore("report-feed", next, data.feed.version || null);
      if (saved.status === 409) continue;
      if (!saved.ok) {
        const reason = (await saved.json().catch(() => ({}))) as { error?: string };
        return fail(reason.error ?? "ส่งรายงานไม่สำเร็จ ลองใหม่อีกครั้ง", saved.status);
      }
      await saveSideEffects(orgId, out.notifications, out.activity);
      return NextResponse.json({ ok: true, late: item.late });
    }
    return fail("มีคนโพสต์พร้อมกัน ลองกดส่งอีกครั้ง", 409);
  } catch (error) {
    return fail(`ส่งรายงานไม่สำเร็จ (รหัส ${logErrorRef("m/reports POST", error)})`, 500);
  }
}
