import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { Suspense } from "react";

import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { ApprovalsHomeCount } from "./home-count";

/** ทางเข้าหน้ารวมรออนุมัติบนหน้าแรก — เห็นเฉพาะคนที่อนุมัติได้ · โหลดพลาดไม่ทำให้หน้าแรกพัง */
export async function ApprovalsHomeLink() {
  const tx = await getAreaTx("office-ui");
  const entry = await readData("approvals.entry").catch(() => null);
  if (!entry?.show) return null;
  return (
    <Link prefetch={false} href="/approvals" className="mx-auto -mt-4 mb-6 flex min-h-11 w-fit max-w-full items-center gap-2 rounded-full border border-(--line) bg-(--bg) px-4 py-1.5 text-sm font-semibold text-(--brand-navy) hover:bg-(--bg-soft)">
      <ClipboardCheck className="h-4 w-4" />{tx.raw("k584")}
      <Suspense fallback={null}>
        <ApprovalsHomeCount />
      </Suspense>
    </Link>
  );
}
