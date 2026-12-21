import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ShoppingCart,
  CalendarDays,
  CalendarClock,
  ReceiptText,
  FileText,
  Loader,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { ExpenseDonut } from "@/modules/maintenance/components/expense-donut";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { ScoreWatchSection } from "@/modules/maintenance/components/score-watch-section";

const STATUS_META: Record<
  string,
  { color: string; Icon: typeof FileText }
> = {
  open: { color: "#2563EB", Icon: FileText },
  in_progress: { color: "#EA580C", Icon: Loader },
  completed: { color: "#16A34A", Icon: CheckCircle2 },
  cancelled: { color: "#6B7280", Icon: XCircle },
};

const PRIORITY_COLOR: Record<string, string> = {
  urgent: "#DC2626",
  high: "#EA580C",
  medium: "#2563EB",
  low: "#6B7280",
};

function SummaryCard({
  title,
  value,
  color,
  href,
  Icon,
}: {
  title: string;
  value: number;
  color: string;
  href: string;
  Icon: typeof FileText;
}) {
  return (
    <Link href={href}>
      <Card className="p-4 transition-colors hover:bg-(--bg-soft)">
        <span
          className="flex h-9 w-9 items-center justify-center rounded-(--radius)"
          style={{ backgroundColor: `${color}1a` }}
        >
          <Icon className="h-5 w-5" style={{ color }} />
        </span>
        <p className="mt-2 text-2xl font-bold" style={{ color }}>
          {value}
        </p>
        <p className="mt-0.5 text-xs text-(--ink-soft)">{title}</p>
      </Card>
    </Link>
  );
}

function SectionHeader({ title, href }: { title: string; href: string }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between">
      <h2 className="text-base font-bold text-(--ink)">{title}</h2>
      <Link href={href} className="text-sm text-[#0F766E] hover:underline">
        ดูทั้งหมด
      </Link>
    </div>
  );
}

/** แดชบอร์ด — port จาก dashboard_screen.dart */
/** งานล่าสุด: เริ่ม 5 ใบ กด "ดูเพิ่ม" ทีละ 5 (จำนวนอยู่ใน ?recent= — ไม่ต้องมีโค้ดฝั่ง client) */
const RECENT_STEP = 5;
const RECENT_MAX = 100;

export default async function MaintenanceDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ recent?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const recentLimit = Math.min(RECENT_MAX, Math.max(RECENT_STEP, Number.parseInt(sp.recent ?? "", 10) || RECENT_STEP));
  const ceo = await ceoTitle();
  const _data = await readData("maintenance.dashboard", { recent: sp.recent });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { stats, noExpense, scoreWatch, pileups, recent, recentHasMore, propNames, categories } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title="แดชบอร์ด">
      {pileups > 0 && (
        <Link
          href="/maintenance/pm/rounds"
          className="flex items-center gap-3 rounded-(--radius) border border-red-200 bg-red-50 px-4 py-3 text-sm text-(--ink) hover:bg-red-100"
        >
          <span aria-hidden="true">⚠</span>
          <span className="flex-1">
            <b className="text-red-700">PM ค้างหลายรอบ {pileups} แผน</b> รอ {ceo} ตัดสิน: รอบไหนไม่ต้องทำ, หักคะแนนหรือไม่ หรือรวบเป็นใบเดียว
          </span>
          <span className="font-semibold text-red-700">ดูและตัดสิน →</span>
        </Link>
      )}
      {/* ─── การ์ดสรุป 4 ช่อง ─── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard
          title={`PR รอ ${ceo} อนุมัติ`}
          value={stats.pendingPr}
          color="#EA580C"
          href="/maintenance/purchase-orders"
          Icon={ShoppingCart}
        />
        <SummaryCard
          title="งานใหม่วันนี้"
          value={stats.todayCount}
          color="#0D9488"
          href="/maintenance/work-orders?filter=today"
          Icon={CalendarDays}
        />
        <SummaryCard
          title="PM ใกล้ครบกำหนด"
          value={stats.pmDueSoon}
          color="#E65100"
          href="/maintenance/pm"
          Icon={CalendarClock}
        />
        <SummaryCard
          title="ยังไม่บันทึกค่าใช้จ่าย"
          value={noExpense}
          color="#DC2626"
          href="/maintenance/work-orders?filter=no-expense"
          Icon={ReceiptText}
        />
      </div>

      {/* ─── ค่าใช้จ่ายเดือนนี้ ─── */}
      <SectionHeader title="ค่าใช้จ่ายเดือนนี้" href="/maintenance/expenses" />
      <Card className="p-4">
        {categories.length === 0 ? (
          <p className="py-6 text-center text-sm text-(--ink-soft)">
            ยังไม่มีค่าใช้จ่ายในเดือนนี้
          </p>
        ) : (
          <ExpenseDonut categories={categories} />
        )}
      </Card>

      {/* ─── ใบงานที่มีผลกับคะแนน ─── */}
      <ScoreWatchSection data={scoreWatch} />

      {/* ─── งานล่าสุด ─── */}
      <SectionHeader title="งานล่าสุด" href="/maintenance/work-orders" />
      {recent.length === 0 ? (
        <Card className="p-6 text-center text-sm text-(--ink-soft)">
          ยังไม่มีใบงาน
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {recent.map((wo) => {
            const meta = STATUS_META[wo.status] ?? STATUS_META.open!;
            const isNew = wo.status === "open";
            return (
              <Link key={wo.id} href={`/maintenance/work-orders/${wo.id}`}>
                <Card
                  className="flex items-center gap-3 p-3 hover:bg-(--bg-soft)"
                  style={isNew ? { backgroundColor: "#FEF2F2" } : undefined}
                >
                  <meta.Icon
                    className="h-5 w-5 shrink-0"
                    style={{ color: meta.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-sm"
                      style={
                        isNew
                          ? { color: "#991B1B", fontWeight: 700 }
                          : { color: "var(--ink)" }
                      }
                    >
                      {wo.title}
                    </p>
                    <p className="truncate text-xs text-(--ink-soft)">
                      {propNames[wo.propertyId] ?? ""}
                    </p>
                  </div>
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isNew
                        ? "#DC2626"
                        : (PRIORITY_COLOR[wo.priority] ?? "#6B7280"),
                    }}
                  />
                </Card>
              </Link>
            );
          })}
          {(recentHasMore || recentLimit > RECENT_STEP) && (
            <div className="flex justify-center gap-4 pt-1 text-sm">
              {recentHasMore && (
                <Link
                  href={`/maintenance?recent=${recentLimit + RECENT_STEP}`}
                  scroll={false}
                  className="rounded-full border border-(--line) px-4 py-1.5 text-(--ink) hover:bg-(--bg-soft)"
                  data-testid="recent-more"
                >
                  ดูเพิ่ม
                </Link>
              )}
              {recentLimit > RECENT_STEP && (
                <Link href="/maintenance" scroll={false} className="px-2 py-1.5 text-(--ink-soft) hover:text-(--ink)">
                  ย่อกลับ
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </AppScaffold>
  );
}
