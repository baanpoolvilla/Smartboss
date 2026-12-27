import { NextResponse, type NextRequest } from "next/server";
import {
  dockOverdueMaintenance,
  remindPoDueSoon,
  generateWorkOrdersForDuePms,
  notifyDuePmSchedules,
  notifyExpenseDeadlines,
  notifyMissingExpenses,
} from "@/modules/maintenance/data/cron";
import { dockAttendance, dockFinishedShifts, refundAttendanceDocks } from "@/lib/attendance-performance";
import { purgeExpiredChatMedia } from "@/modules/chat/data/media-retention";
import { runNotesMaintenance } from "@/modules/report_task/lib/notes/server";
import { runReminderSweep } from "@/modules/report_task/lib/server/reminder-sweep-run";
import { planReminderRound } from "@/modules/report_task/lib/server/reminder-schedule";
import { notifyLateArrivals } from "@/lib/attendance-late-alerts";
import { postAttendanceToChat } from "@/lib/attendance-chat";
import { notifyPendingOvertime } from "@/modules/hr/lib/hr-notify";
import { settleUnapprovedSwaps } from "@/lib/swap-forfeit-run";
import { syncPublicHolidays } from "@/lib/public-holiday-sync";
import { prisma } from "@smartboss/database";
import { claimSweep, releaseSweep } from "@/modules/report_task/lib/server/sweep-throttle";
import { runReportPenaltySweep } from "@/modules/report_task/lib/server/report-penalty-sweep-run";
import { runTaskPenaltySweep } from "@/modules/report_task/lib/server/task-penalty-sweep-run";
import { remindProjectStatusUpdates } from "@/modules/report_task/lib/server/project-reminders";
import { remindRequests } from "@/modules/requests/lib/cron";
import { closeExpiredRequestsAllOrgs, runCutoffReminders } from "@/lib/score-requests";
import { runBossBriefAllOrgs } from "@/modules/report_task/lib/boss-brief/server";
import { runTrialReminders } from "@/lib/billing/trial-remind";
import { forEachOrg } from "@/lib/cron-orgs";

export const runtime = "nodejs";

/**
 * Cron ของโมดูลแจ้งซ่อมบำรุง (แทน DB trigger / RPC เดิมของ ChangYai)
 *   - สร้างใบงานจาก PM ที่ถึงกำหนด
 *   - แจ้งเตือน PM ใกล้ครบกำหนด (?task=pm-notify)
 *   - เตือนใบงานที่ยังไม่บันทึกค่าใช้จ่าย (?task=expense-reminder)
 *   - หักคะแนนงานที่ปล่อยค้าง + ผลลงเวลา (?task=performance) → หน้าสรุปรายคนของผู้บริหาร
 *   - ลบรูป/วิดีโอ/เสียงในแชทที่หมดอายุ ไม่อยู่ในอัลบั้ม (?task=chat-media, &dryRun=1 ดูอย่างเดียว)
 *   - แจ้งเตือนมาสายของวันนี้ ให้ตัวพนักงาน (?task=late-alerts — ต้องมีบรรทัด crontab แยก ทุก 5 นาทีช่วงเช้า ดู docs/deploy.md)
 *   - แจ้งผู้อนุมัติว่ามี OT ค้างรออนุมัติกี่รายการ (?task=ot-pending — วันละครั้ง อยู่ใน all ตอน 08:00)
 *   - เด้งเวลาเข้า/ออกงานเข้าห้องแชท "ระบบลงเวลา" ของแต่ละคน (?task=attendance-chat — crontab ทุกนาที
 *     แยกบรรทัด ดู docs/deploy.md · ไม่อยู่ใน all เพราะ all รันวันละครั้ง)
 *   - ดึงวันหยุดนักขัตฤกษ์จาก Google เข้าปฏิทินวันหยุดบริษัทของทุกบริษัท (?task=holidays — อยู่ใน all, &dryRun=1 ดูอย่างเดียว)
 *   - งานคะแนนรายชั่วโมง (?task=score-hourly — crontab แยกบรรทัด 59 * * * * · ไม่อยู่ใน all):
 *     หักคะแนนลงเวลาเมื่อกะจบ (กะปกติ/ไม่มีกะ ภายใน 23:59 · กะดึกหลังเลิกกะ 2 ชม.)
 *     + รอบหักคะแนนรายงาน/งานเลยกำหนดของทุกบริษัท ไม่ต้องรอให้มีคนเปิดเว็บ
 *   - รอบเก็บตกของวัน (?task=score-final — crontab 5 0 * * * · ไม่อยู่ใน all): เหมือน score-hourly + คืนคะแนนลงเวลา
 *     ที่ไม่ควรหักแล้ว ⇒ ของวันตัดรอบครบก่อนเกรดพร้อมใช้ 00:30 (score-period.ts scorePeriodReadyAt)
 *   - เตือนเจ้าของโปรเจกต์อัปเดตสถานะทุกวันศุกร์ (?task=project-reminders — อยู่ใน all, &force=1 รันวันอื่นได้)
 *   - โน้ตของห้องรายงาน (?task=notes — อยู่ใน all และ score-hourly ที่รันทุกชั่วโมงอยู่แล้ว): บีบชุดแก้ที่ค้าง,
 *     พักประวัติหน้าที่แก้แล้วเงียบไป, ลบถาวรหน้าที่อยู่ในถังขยะเกิน 30 วัน
 *   - แจ้งเตือนใกล้ถึงกำหนด งาน/ประชุม/รีพอต ของทุกบริษัท (?task=reminders · พ่วงไปกับ attendance-chat ที่ crontab
 *     เรียกทุกนาทีอยู่แล้ว ไม่ต้องเพิ่มบรรทัด crontab) — ตัวเดียวกับที่แท็บที่เปิดอยู่เรียก ⇒ เตือนเช้าตรงเวลาแม้ไม่มีใครเปิดเว็บ
 *   - ตัดสินคำขอสลับ Day-Off ที่ไม่ได้รับอนุมัติและวันนั้นจบแล้ว (?task=swap-forfeit — crontab 06:10 · ไม่อยู่ใน all)
 *   - ?task=all รันทั้งหมด
 * เรียกด้วย header `Authorization: Bearer $CRON_SECRET` เท่านั้น (ไม่รับ `?key=` แล้ว — รหัสจะค้างใน log)
 * route นี้อยู่นอก auth ของ proxy จึงกันด้วย CRON_SECRET เท่านั้น →
 * บน production ถ้าไม่ตั้ง secret ต้อง **ปิด** ไม่ใช่เปิดโล่ง (dev ยังเรียกได้เลย)
 */
/** รอบเตือนใกล้ถึงกำหนดของทุกบริษัท — ข้ามบริษัทที่แท็บเพิ่งรันไป (คีย์ throttle เดียวกัน) */
async function runRemindersAllOrgs() {
  const orgs = await prisma.organization.findMany({ where: { isActive: true }, select: { id: true } });
  // ทำเฉพาะบริษัทที่ถึงเวลาเตือนถัดไปแล้ว หรือข้อมูลเปลี่ยน — ที่เหลือไม่มีอะไรให้ส่ง (idle)
  const plan = await planReminderRound(orgs.map((o) => o.id));
  const out = { orgs: orgs.length, idle: orgs.length - plan.urgent.length - plan.due.length, ran: 0, sent: 0, skipped: 0, deferred: 0, errors: [] as string[] };
  // รอบทุกนาที: หมดเวลาแล้วรอบหน้าทำต่อ (การเตือนงานมีเวลาเผื่อ มาช้าไม่กี่นาทียังส่ง) — lib/cron-orgs.ts
  const sweep = async (id: string) => {
    if (!claimSweep("reminders", id)) {
      out.skipped++;
      return;
    }
    try {
      const r = await runReminderSweep(id, null);
      out.ran++;
      out.sent += r.sent;
      plan.record(id, r.nextAt);
    } catch (error) {
      console.error("[cron] reminders", id, error);
      out.errors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      releaseSweep("reminders", id);
    }
  };
  // สองคิว: บริษัทที่มีประชุม/นัดใกล้ถึงก่อน แล้วที่เหลือใช้เวลาที่เหลือของรอบ (อย่างน้อย 5 วิ กันคิวปกติอดตาย)
  // คิวด่วนทำพร้อมกัน 16 บริษัท: ตอนคนใช้หนัก เวลาเกือบทั้งหมดคือรอคิวของโปรเซส (4 บริษัทพร้อมกันเตือนได้แค่ราว 60 บริษัท/นาที · 24/12/2569)
  const startedAt = Date.now();
  const first = await forEachOrg("reminders-urgent", plan.urgent, sweep, { budgetMs: 40_000, concurrency: 16 });
  const run = await forEachOrg("reminders", plan.due, sweep, {
    budgetMs: Math.max(5_000, 25_000 - (Date.now() - startedAt)),
    concurrency: 4,
  });
  out.deferred = first.deferred + run.deferred;
  return out;
}

/** รอบหักคะแนนรายงาน + งานเลยกำหนดของทุกบริษัท (ตัวเดียวกับที่แท็บที่เปิดอยู่เรียก) — ข้ามบริษัทที่เพิ่งรันไป */
async function runScoreSweepsAllOrgs() {
  const orgs = await prisma.organization.findMany({ where: { isActive: true }, select: { id: true } });
  const out = { orgs: orgs.length, reports: 0, tasks: 0, skipped: 0, errors: [] as string[] };
  for (const { id } of orgs) {
    for (const [name, run] of [
      ["reports", () => runReportPenaltySweep(id, null)],
      ["tasks", () => runTaskPenaltySweep(id, null)],
    ] as const) {
      if (!claimSweep(name, id)) {
        out.skipped++;
        continue;
      }
      try {
        await run();
        out[name]++;
      } catch (error) {
        console.error(`[cron] ${name} sweep`, id, error);
        out.errors.push(`${name}:${id}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        releaseSweep(name, id);
      }
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return new NextResponse("CRON_SECRET is not configured", { status: 503 });
    }
  } else {
    // รับรหัสทาง header เท่านั้น — เดิมรับ ?key= ด้วย ซึ่งทำให้รหัสลับไปค้างใน log ของ Caddy ทุกครั้งที่เรียก
    // (deploy/cron-run.sh ส่งทาง header อยู่แล้ว จึงไม่กระทบงานตั้งเวลา)
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      const hint = url.searchParams.has("key") ? " — ?key= เลิกรับแล้ว ส่งทาง header: Authorization: Bearer <CRON_SECRET>" : "";
      return new NextResponse(`Unauthorized${hint}`, { status: 401 });
    }
  }

  const task = url.searchParams.get("task") ?? "work-orders";
  const result: Record<string, unknown> = { ok: true, task };

  if (task === "work-orders" || task === "all") {
    Object.assign(result, await generateWorkOrdersForDuePms());
    try {
      Object.assign(result, await remindPoDueSoon());
    } catch (error) {
      Object.assign(result, { poReminded: { error: error instanceof Error ? error.message : String(error) } });
    }
  }
  if (task === "pm-notify" || task === "all") {
    Object.assign(result, await notifyDuePmSchedules());
    Object.assign(result, await notifyExpenseDeadlines());
  }
  if (task === "expense-reminder" || task === "all") {
    Object.assign(result, await notifyMissingExpenses());
  }
  if (task === "late-alerts" || task === "all") {
    Object.assign(result, { lateAlerts: await notifyLateArrivals() });
  }
  if (task === "trial-remind") {
    Object.assign(result, { trialRemind: await runTrialReminders() });
  }
  if (task === "swap-forfeit") {
    Object.assign(result, { swapForfeit: await settleUnapprovedSwaps() });
  }
  // เตือนประชุม/นัด มาช้าไม่ได้ — เริ่มพร้อมงานอื่นของรอบทุกนาที ไม่ต่อคิวหลังงานเหล่านั้น (รับผลที่บล็อก reminders ข้างล่าง)
  const reminders = task === "reminders" || task === "attendance-chat" ? runRemindersAllOrgs() : null;
  reminders?.catch(() => {}); // งานอื่นล้มก่อนถึงบล็อกนั้น ต้องไม่กลายเป็น error ที่ไม่มีใครรับ
  if (task === "attendance-chat") {
    Object.assign(result, { attendanceChat: await postAttendanceToChat() });
  }
  if (task === "boss-brief" || task === "attendance-chat") {
    // สรุปรายงานให้ Boss (12/11/2569) — พ่วงรอบทุกนาที · ปิดเป็นค่าเริ่มต้น ไม่มีรอบถึงเวลา = จบเร็ว
    // ล้มเองได้ ไม่ทำให้งานอื่นในรอบเดียวกันล้มตาม
    try {
      Object.assign(result, { bossBrief: await runBossBriefAllOrgs() });
    } catch (error) {
      console.error("[cron] boss-brief", error);
      Object.assign(result, { bossBrief: { error: error instanceof Error ? error.message : String(error) } });
    }
  }
  if (reminders) {
    // พ่วงกับรอบทุกนาทีของ attendance-chat — ล้มเองได้ ไม่ทำให้การเด้งเวลาเข้า/ออกงานล้มตาม
    try {
      Object.assign(result, { reminders: await reminders });
    } catch (error) {
      console.error("[cron] reminders", error);
      Object.assign(result, { reminders: { error: error instanceof Error ? error.message : String(error) } });
    }
  }
  if (task === "notes" || task === "all" || task === "score-hourly") {
    Object.assign(result, { notes: await runNotesMaintenance().catch((e) => ({ error: String(e) })) });
  }
  if (task === "chat-media" || task === "all") {
    Object.assign(result, { chatMedia: await purgeExpiredChatMedia({ dryRun: url.searchParams.get("dryRun") === "1" }) });
  }
  if (task === "score-hourly" || task === "attendance-shift-end" || task === "score-final") {
    // ทุกชั่วโมง (:59) — งานคะแนนทั้งหมดที่ต้องเสร็จก่อนรอบเกรดปิด (score-period.ts) โดยไม่รอให้มีคนเปิดเว็บ:
    //   1) หักคะแนนลงเวลาของคนที่กะจบแล้ว (dockFinishedShifts)
    //   2) รอบหักคะแนนรายงาน + งานเลยกำหนดของทุกบริษัท — เดิมรันเฉพาะตอนมีแท็บเปิดอยู่ วันตัดรอบตรงวันหยุด
    //      ไม่มีใครเปิดเว็บ ⇒ "ไม่ส่งรายงาน" ของวันนั้นถูกบันทึกหลังรอบปิด แล้วไม่ถูกนับเลย
    // แต่ละส่วนล้มเองได้ ไม่ลากส่วนอื่นล้มตาม
    try {
      Object.assign(result, { attendanceShiftEnd: await dockFinishedShifts(new Date()) });
    } catch (error) {
      console.error("[cron] attendance shift-end", error);
      Object.assign(result, { attendanceShiftEnd: { error: error instanceof Error ? error.message : String(error) } });
    }
    if (task === "score-final") {
      // 00:05 — วันเมื่อวานจบแล้ว: คืนคะแนนใบลา/แก้เวลาที่อนุมัติทัน (ไม่ต้องรอ 08:00 ซึ่งเลยเวลาพร้อมใช้ของวันตัดรอบ)
      try {
        Object.assign(result, { attendanceRefunded: await refundAttendanceDocks() });
      } catch (error) {
        console.error("[cron] attendance refund", error);
        Object.assign(result, { attendanceRefunded: { error: error instanceof Error ? error.message : String(error) } });
      }
    }
    Object.assign(result, { sweeps: await runScoreSweepsAllOrgs() });
    // วันตัดรอบ 08:59 / 14:59 — เตือนคนที่ยังมีคำขอแก้คะแนนค้าง (แต่ละคนได้เฉพาะใบที่ตัวเองต้องตัดสิน)
    if (task === "score-hourly") {
      try {
        Object.assign(result, { expiredScoreRequests: await closeExpiredRequestsAllOrgs() });
      } catch (error) {
        console.error("[cron] close expired score requests", error);
        Object.assign(result, { expiredScoreRequests: { error: error instanceof Error ? error.message : String(error) } });
      }
      try {
        Object.assign(result, { scoreRequestReminders: await runCutoffReminders({ force: url.searchParams.get("force") === "1" }) });
      } catch (error) {
        console.error("[cron] score request reminders", error);
        Object.assign(result, { scoreRequestReminders: { error: error instanceof Error ? error.message : String(error) } });
      }
    }
  }
  // เฉพาะใบงาน PM ค่าใช้จ่าย — ไม่แตะลงเวลา (ผู้ใช้ 4/11/2569 "ไม่ต้องยุ่งกับอันอื่น")
  if (task === "maintenance-score") {
    Object.assign(result, { performance: { maintenance: await dockOverdueMaintenance() } });
  }
  if (task === "performance" || task === "all") {
    // สองแหล่ง: งานซ่อมบำรุงที่ปล่อยค้าง และผลลงเวลาจาก workforce
    Object.assign(result, {
      performance: {
        maintenance: await dockOverdueMaintenance(),
        attendance: await dockAttendance(),
      },
    });
  }

  // หลัง performance — ผลลงเวลาเพิ่งคำนวณใหม่ OT ของเมื่อวานเย็นจึงนับครบ
  if (task === "holidays" || task === "all") {
    // ล้มเองไม่ให้ลากงานอื่นล้มตาม — ดึงจาก Google ไม่ได้วันนี้ พรุ่งนี้ก็ลองใหม่
    try {
      Object.assign(result, { holidays: await syncPublicHolidays({ dryRun: url.searchParams.get("dryRun") === "1" }) });
    } catch (error) {
      console.error("[cron] holidays", error);
      Object.assign(result, { holidays: { error: error instanceof Error ? error.message : String(error) } });
    }
  }
  if (task === "ot-pending" || task === "all") {
    Object.assign(result, { otPending: await notifyPendingOvertime() });
  }
  // วันศุกร์: เตือนเจ้าของโปรเจกต์ที่ยังไม่อัปเดตสถานะสัปดาห์นี้ (วันอื่นข้ามเอง · &force=1 รันได้ทุกวัน)
  // เบิกจ่าย & OT — เตือนใบรออนุมัติเกิน 24 ชม. + เบิกเงินไปก่อนที่เลยกำหนดเคลียร์ (modules/requests/lib/cron.ts)
  if (task === "requests" || task === "all") {
    Object.assign(result, { requests: await remindRequests().catch((error: unknown) => ({ error: String(error) })) });
  }
  if (task === "project-reminders" || task === "all") {
    try {
      Object.assign(result, { projectReminders: await remindProjectStatusUpdates({ force: url.searchParams.get("force") === "1" }) });
    } catch (error) {
      console.error("[cron] project reminders", error);
      Object.assign(result, { projectReminders: { error: error instanceof Error ? error.message : String(error) } });
    }
  }

  return NextResponse.json(result);
}
