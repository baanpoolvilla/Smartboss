/**
 * รอบส่งรายงานของ "วันนี้" สำหรับคนหนึ่งในห้องหนึ่ง — ลำดับการตัดสินเดียวกับ report-composer.tsx
 * (ไฟล์นั้นมีงานคนอื่นค้างอยู่ จึงยังไม่ดึงออกมาใช้ร่วม) ตัวกติกาเองเรียกฟังก์ชันกลางตัวเดียวกันทุกตัว
 * ⚠ แก้ลำดับการตัดสินในฟอร์มโพสต์บนเว็บ ต้องแก้ที่นี่ด้วย
 */
import { isPastHardCutoff, effectiveHardCutoffTime } from "@/modules/report_task/lib/report-cutoff";
import { isExemptDate, type DateExemptions } from "@/modules/report_task/lib/report-feed-exemptions";
import {
  attributePostToRound,
  attributionRounds,
  earlyPostsForRound,
  effectiveRoundsOf,
  roundsForUserOnDay,
  type EarlySubmitDays,
} from "@/modules/report_task/lib/submission-rounds";
import { localDateStr } from "@/modules/report_task/lib/now";
import type { ReportPost, SubmitterGroup, ReportTopic } from "@/modules/report_task/store/report-feed-store";
import type { ReportSubmissionLockSettings } from "@/modules/report_task/store/reminder-settings-store";

export const minutesOf = (time: string) => {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

export interface DueContext {
  userId: string;
  now: Date;
  posts: ReportPost[];
  submitterGroups: SubmitterGroup[];
  earlySubmitDays: EarlySubmitDays;
  exemptions: DateExemptions;
  lock: ReportSubmissionLockSettings;
}

export function dueRounds(topic: ReportTopic, c: DueContext) {
  const today = localDateStr(c.now);
  const all = attributionRounds(roundsForUserOnDay(topic, c.userId, today, c.submitterGroups), effectiveRoundsOf(topic));
  const myPosts = c.posts.filter(
    (p) => p.topicId === topic.id && p.authorId === c.userId && !p.excludeFromSubmission && localDateStr(new Date(p.createdAt)) === today
  );
  const fulfilled = new Set(myPosts.map((p) => attributePostToRound(p, all, myPosts)?.id).filter(Boolean));
  if (isExemptDate(c.exemptions, c.userId, today)) return { rounds: [], locked: false };
  const rounds = [...roundsForUserOnDay(topic, c.userId, today, c.submitterGroups)]
    .filter((r) => !fulfilled.has(r.id))
    .filter((r) => earlyPostsForRound(c.posts, topic.id, c.userId, r, today, c.earlySubmitDays).length === 0)
    .sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
  const nowMinutes = c.now.getHours() * 60 + c.now.getMinutes();
  return { rounds, locked: isPastHardCutoff(effectiveHardCutoffTime(topic, c.lock), nowMinutes) };
}
