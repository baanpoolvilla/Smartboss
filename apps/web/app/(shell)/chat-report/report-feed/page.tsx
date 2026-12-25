import { cookies } from "next/headers";

import { FirstScreenView } from "@/modules/report_task/components/report-feed/first-screen";
import { ROOM_COOKIE } from "@/modules/report_task/lib/room-view";
import { firstScreenFor } from "@/modules/report_task/lib/server/first-screen";

import ReportFeedPage from "./report-feed-page";

/**
 * หน้ารายงาน — ตัวหน้าจอทั้งหมดอยู่ใน report-feed-page.tsx (วาดฝั่งเครื่องผู้ใช้)
 * FEED_FIRST_SCREEN=1: ลิงก์เข้าห้อง (?topic= อย่างเดียว) หรือลิงก์เปล่า (ห้องล่าสุดจากคุกกี้) ส่งโพสต์ชุดแรกมากับ HTML ระหว่างรอหน้าจอจริง · ปิด = เหมือนเดิม
 */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const screen = await firstScreenFor(await searchParams, (await cookies()).get(ROOM_COOKIE)?.value);
  return <ReportFeedPage firstScreen={screen ? <FirstScreenView screen={screen} /> : undefined} />;
}
