"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { setAppBadgePart } from "@/lib/app-badge";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlarmClock, Bell, Settings } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { useBackToClose, whenHistorySettled } from "@/lib/back-to-close";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { isOwner, canManage } from "@/modules/report_task/lib/directory";
import { relativeTime } from "@/modules/report_task/lib/format";
import { metaForCategory, stripeColorFor, stripeLabelFor } from "@/modules/notifications/derive";
import { useUnifiedNotifications } from "@/modules/notifications/use-unified-notifications";
import type { UnifiedNotification } from "@/modules/notifications/types";
import { TooManyNotificationsBanner } from "@/modules/notifications/too-many-banner";

/** Same key notifications-page-client.tsx's own "เฉพาะฉัน/ภาพรวมทั้งหมด"
 * toggle uses — deliberately shared, so switching it here or on the full
 * page stays in sync either way instead of the two drifting independently. */
const SHOW_ALL_KEY = "sb.notif.showAll";

/**
 * กระดิ่งแจ้งเตือนบน AppBar — กดแล้วเด้ง dropdown สรุปแจ้งเตือนล่าสุด (สไตล์
 * Facebook) แทนการพาไปหน้าเต็มทันที มีปุ่ม "ดูทั้งหมด" ไปหน้า /notifications
 *
 * รวม 2 แหล่ง (report_task + maintenance) ผ่าน useUnifiedNotifications —
 * ปกติทุกคนเห็นแค่แจ้งเตือนของตัวเอง (mention/reply/task/ตั๋ว) owner/หัวหน้า
 * แผนก (canManage) สลับดู "โพสต์ใหม่ในห้อง" (room_post) เพิ่มได้ด้วยสวิตช์
 * เล็กบนหัว dropdown — owner เห็นทุกห้องทั้งบริษัท หัวหน้าแผนกเห็นเฉพาะห้อง
 * ในแผนกตัวเอง (ขอบเขตจริงตัดสินตอนสร้าง notification เอง ดู
 * report-feed-store.ts's addPost, ไม่ใช่ที่นี่) เอาล่าสุดสุด ~10 อัน เรียง
 * ยังไม่อ่านขึ้นก่อนเสมอ ตัวเลขบนกระดิ่งจึงรวมทุก module จริง ไม่ต้องรับเลข
 * จากที่อื่นมาบวกเองอีก
 */
const MAX_ITEMS = 10;

export function NotificationBellPopover() {
  const [open, setOpen] = useState(false);
  useBackToClose(open, () => setOpen(false));
  const router = useRouter();
  const employees = useEmployeeStore((s) => s.employees);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const owner = isOwner(viewingAsUserId);
  const manager = canManage(viewingAsUserId);

  // Same "read once after mount" reasoning as the full page's own copy of
  // this toggle — server has no localStorage, so starting at false avoids a
  // hydration mismatch, then the real saved value lands right after.
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    if (!manager) return;
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShowAll(localStorage.getItem(SHOW_ALL_KEY) === "1");
    } catch {
      /* private mode ฯลฯ — คงค่าเริ่มต้น เฉพาะฉัน */
    }
  }, [manager]);
  function toggleShowAll(next: boolean) {
    setShowAll(next);
    try {
      localStorage.setItem(SHOW_ALL_KEY, next ? "1" : "0");
    } catch {
      /* best-effort */
    }
  }

  // "ทั้งบริษัท" ของ owner ไม่ได้แปลว่าแค่ room_post กว้างขึ้นอย่างเดียวอีกต่อไป
  // — ดึงภาพรวมกิจกรรม PM/ใบงานช่าง/HR ของทุกคนมาด้วย (อ่านอย่างเดียว, ดู
  // UnifiedNotification.scope's doc comment) เฉพาะ owner เท่านั้น หัวหน้า
  // แผนกสลับ "แผนกที่ดูแล" ยังได้แค่ room_post กว้างขึ้นเหมือนเดิม
  const includeOrgActivity = owner && showAll;
  const { items, unreadCount, maintenanceLoaded, markRead, markAllRead, refresh } = useUnifiedNotifications({
    includeRoomPosts: manager && showAll,
    includeOrgActivity,
  });

  // ตัวเลขบนไอคอนแอป (แถบงาน Windows / Dock Mac / หน้าจอโฮม iPhone) = ตัวเลขบนกระดิ่ง
  // ("มีแจ้งเตือนก็ได้ยินเสียงแล้ว แต่ไอคอนไม่ขึ้น") — Badging API ใช้ได้กับแอปที่ติดตั้ง
  // บน Chrome/Edge (คอม) และ iPhone/iPad 16.4+ ที่อนุญาตแจ้งเตือนแล้ว; Android ไม่มี API นี้
  // แต่ตัวเครื่องขึ้นจุดบนไอคอนเองจากแจ้งเตือนที่ค้างอยู่ · เครื่องที่ไม่รองรับข้ามเงียบ ๆ
  // (รวมกับแชทที่ยังไม่อ่านใน lib/app-badge.ts — กระดิ่งรายงานแค่ส่วนของตัวเอง)
  useEffect(() => {
    setAppBadgePart("bell", unreadCount);
  }, [unreadCount]);

  // โหลดแจ้งเตือนซ่อมบำรุงรอบแรกตอน mount แล้วรีเฟรชอีกทีทุกครั้งที่เปิด
  // dropdown — ของ report_task server-synced อยู่แล้วผ่าน ServerStoreSync
  // ที่อื่น ไม่ต้อง refresh เอง
  useEffect(() => {
    if (!maintenanceLoaded) void refresh();
  }, [maintenanceLoaded, refresh]);
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  // Toggling "ทั้งบริษัท" on doesn't reopen the dropdown or flip
  // maintenanceLoaded — refetch on the toggle itself too, or an owner who
  // switches modes on an already-open popover would see an empty org-activity
  // list until they close and reopen it.
  useEffect(() => {
    if (open) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeOrgActivity]);

  const recent = items.slice(0, MAX_ITEMS);
  const empById = new Map(employees.map((e) => [e.id, e] as const));

  // กดแจ้งเตือนแล้วกำลังพาไปหน้าอื่น — กล่องปิดแล้วไม่ต้องคืนโฟกัสให้ปุ่มกระดิ่ง (โฟกัสที่คืนมาช้า
  // จะดึงออกจากหน้าต่างงานที่เพิ่งเปิด แล้วหน้าต่างนั้นปิดตัวเองทันที)
  const pickedRef = useRef(false);
  // ปิดกล่องก่อน แล้วรอประวัติของกล่องถอยเสร็จค่อยเปลี่ยนหน้า (เหตุผลเดียวกับ NotificationRow)
  function goToSettings() {
    pickedRef.current = true;
    setOpen(false);
    setTimeout(() => whenHistorySettled(() => router.push("/notifications/settings")), NAVIGATE_AFTER_CLOSE_MS);
  }
  function onPick(id: string) {
    pickedRef.current = true;
    markRead(id);
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // มือถือ: กระดิ่งบนกับแท็บ "แจ้งเตือน" ด้านล่างต้องเป็นหน้าเดียวกัน — ไปหน้าเต็มเลย ไม่เด้งกล่องเล็กอีกแบบ
        if (next && window.matchMedia("(max-width: 639px)").matches) {
          router.push("/notifications");
          return;
        }
        if (next) pickedRef.current = false;
        setOpen(next);
      }}
    >
      <PopoverTrigger
        aria-label="การแจ้งเตือน"
        className="relative rounded-full p-2 text-(--app-strong) transition-colors hover:bg-(--bg-soft)"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-(--danger) px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={8} className="w-[22rem] gap-0 p-0" finalFocus={() => !pickedRef.current}>
        <div className="border-b border-(--line) px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-base font-semibold text-(--ink)">การแจ้งเตือน</span>
            <span className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button type="button" onClick={markAllRead} className="text-xs font-medium text-(--brand-green-dark) hover:underline">
                  อ่านทั้งหมด
                </button>
              )}
              {/* หน้าตั้งค่าแจ้งเตือน — เลือกระดับ / เปิด-ปิดรายโมดูลและหัวข้อ + เสียง (เดิมปุ่มนี้ตั้งได้แค่เสียง) */}
              <button
                type="button"
                onClick={goToSettings}
                className="rounded-full p-1 text-(--ink-soft) hover:bg-(--bg-soft) hover:text-(--ink)"
                aria-label="ตั้งค่าการแจ้งเตือน"
                title="ตั้งค่าการแจ้งเตือน"
              >
                <Settings className="h-4 w-4" />
              </button>
            </span>
          </div>
          {/* เฉพาะ owner/หัวหน้าแผนก — พนักงานทั่วไปไม่มีอะไรให้สลับ (ไม่มีทาง
              เห็น room_post อยู่แล้วไม่ว่าจะตั้งค่านี้เป็นอะไร) */}
          {manager && (
            <div className="mt-2 inline-flex rounded-full border border-(--line) bg-(--bg-soft) p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => toggleShowAll(false)}
                className="rounded-full px-2.5 py-1 font-medium transition-colors"
                style={!showAll ? { backgroundColor: "var(--brand-green-dark)", color: "#fff" } : { color: "var(--ink-soft)" }}
              >
                เฉพาะฉัน
              </button>
              <button
                type="button"
                onClick={() => toggleShowAll(true)}
                className="rounded-full px-2.5 py-1 font-medium transition-colors"
                style={showAll ? { backgroundColor: "var(--brand-green-dark)", color: "#fff" } : { color: "var(--ink-soft)" }}
              >
                {owner ? "ทั้งบริษัท" : "แผนกที่ดูแล"}
              </button>
            </div>
          )}
        </div>

        <TooManyNotificationsBanner items={items} onGoToSettings={goToSettings} />

        {recent.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-(--ink-soft)">ยังไม่มีการแจ้งเตือน</p>
        ) : (
          <div className="max-h-[24rem] overflow-y-auto py-1">
            {recent.map((n) => {
              const actor = n.byUserId ? empById.get(n.byUserId) : undefined;
              // ระบบเตือนเอง (ไม่มีคนทำ) → นาฬิกาปลุกสีส้ม ไม่ใช้ไอคอนหัวข้อ (ติ๊กถูกดูเหมือนงานผ่านแล้ว — ผู้ใช้ 27/11/2569)
    const { Icon, color } = n.module === "report" && !actor ? { Icon: AlarmClock, color: "#F59E0B" } : metaForCategory(n.category);
              const row = (
                <div
                  className="relative flex items-start gap-3 py-2.5 pr-3 pl-4 transition-colors hover:bg-(--bg-soft)"
                  style={!n.read ? { backgroundColor: "color-mix(in srgb, var(--brand-green) 7%, transparent)" } : undefined}
                >
                  {/* แถบสีประจำโมดูล — บอก "มาจากระบบไหน" ในแวบเดียวโดยไม่ต้อง
                      อ่านข้อความ (ไอคอน/สีข้าง avatar บอก "เรื่องอะไร" ในระบบ
                      นั้นอีกที คนละชั้นกัน) */}
                  <span
                    className="absolute top-2 bottom-2 left-1 w-1 rounded-full"
                    style={{ backgroundColor: stripeColorFor(n.category, n.module) }}
                    title={stripeLabelFor(n.category, n.module)}
                    aria-hidden
                  />
                  <div className="relative shrink-0">
                    {/* report items แนบคนที่ทำมาด้วยเสมอ → โชว์ avatar จริง +
                        แบดจ์ไอคอนมุมล่าง maintenance ไม่มีคนแนบ → ใช้วงกลม
                        ไอคอนสีตาม category แทนทั้งดวง */}
                    {/* ไม่มีคนทำ (ระบบเตือนเอง เช่น ใกล้ครบกำหนด) → ใช้วงไอคอน ไม่ใช่ avatar "?" (ผู้ใช้ 27/11/2569) */}
                    {n.module === "report" && actor ? (
                      <>
                        <Avatar>
                          <AvatarImage src={actor?.avatarUrl ?? undefined} alt={actor?.name ?? ""} />
                          <AvatarFallback className="bg-(--bg-soft) text-[11px] text-(--ink)">
                            {actor?.avatar ?? "?"}
                          </AvatarFallback>
                        </Avatar>
                        <span
                          className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-(--bg)"
                          style={{ backgroundColor: color }}
                        >
                          <Icon className="h-2.5 w-2.5 text-white" strokeWidth={2.5} />
                        </span>
                      </>
                    ) : (
                      <span className="flex h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: `${color}22` }}>
                        <Icon className="h-[18px] w-[18px]" style={{ color }} strokeWidth={2.2} />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[13px] leading-snug text-(--ink)" style={!n.read ? { fontWeight: 600 } : undefined}>
                      {n.message}
                    </p>
                    <div className="mt-0.5 flex items-center gap-2">
                      {/* อ่านอย่างเดียว เป็นของคนอื่น ไม่ใช่ของเจ้าของบริษัท
                          เอง — ป้ายนี้กันสับสนว่าทำไมกด "อ่านทั้งหมด" ไม่ทำให้
                          แถวนี้จางลง (ดู UnifiedNotification.scope's doc) */}
                      {n.scope === "org" && (
                        <span className="max-w-[8rem] truncate rounded-full bg-(--bg-soft) px-1.5 py-0.5 text-[10px] font-medium text-(--ink-soft)">
                          ทั้งบริษัท
                        </span>
                      )}
                      {n.roomName && (
                        <span className="max-w-[8rem] truncate rounded-full bg-(--bg-soft) px-1.5 py-0.5 text-[10px] font-medium text-(--ink-soft)">
                          {n.roomName}
                        </span>
                      )}
                      <span
                        className="text-[11px]"
                        style={!n.read ? { color: "var(--brand-green-dark)", fontWeight: 600 } : { color: "var(--ink-soft)" }}
                      >
                        {relativeTime(n.createdAt)}
                      </span>
                    </div>
                  </div>
                  {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-(--brand-green-dark)" />}
                </div>
              );
              return (
                <NotificationRow key={n.id} n={n} onPick={onPick}>
                  {row}
                </NotificationRow>
              );
            })}
          </div>
        )}

        <Link
          href="/notifications"
          onClick={() => setOpen(false)}
          className="block border-t border-(--line) px-4 py-3 text-center text-sm font-medium text-(--brand-green-dark) hover:bg-(--bg-soft)"
        >
          ดูทั้งหมด
        </Link>
      </PopoverContent>
    </Popover>
  );
}

/** กล่องแจ้งเตือนปิดจบ (แอนิเมชัน 100ms + คืนโฟกัสให้ปุ่มกระดิ่ง) ก่อนค่อยเปลี่ยนหน้า */
const NAVIGATE_AFTER_CLOSE_MS = 160;

function NotificationRow({ n, onPick, children }: { n: UnifiedNotification; onPick: (id: string) => void; children: ReactNode }) {
  const router = useRouter();
  const link = n.link;
  return link ? (
    <Link
      href={link}
      onClick={(e) => {
        onPick(n.id);
        // เปิดแท็บใหม่ (Ctrl/Cmd/Shift/คลิกกลาง) ปล่อยให้เบราว์เซอร์ทำเอง
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        // ไม่เปลี่ยนหน้าทันที — ถ้าเปิดหน้าต่างงาน (?task=) ตอนกล่องแจ้งเตือนยังปิดไม่จบ
        // กล่องจะคืนโฟกัสให้ปุ่มกระดิ่งซึ่งอยู่นอกหน้าต่างงาน หน้าต่างงานถือว่ากดข้างนอก
        // แล้วปิดตัวเองทันที ("เด้งแล้วหายเลย ต้องกดแจ้งเตือนซ้ำอีกที")
        e.preventDefault();
        // แล้วรอให้ประวัติของกล่องที่ปิดถอยเสร็จจริงก่อน (whenHistorySettled) — ไม่งั้นการถอยที่มาช้า
        // จะทับการไปหน้างานนี้ ต้องกดแจ้งเตือนซ้ำอีกที
        setTimeout(() => whenHistorySettled(() => router.push(link)), NAVIGATE_AFTER_CLOSE_MS);
      }}
      className="block"
    >
      {children}
    </Link>
  ) : (
    <button type="button" onClick={() => onPick(n.id)} className="block w-full text-left">
      {children}
    </button>
  );
}
