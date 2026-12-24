import { readData } from "@/lib/data-api/read";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { ChatApp } from "@/modules/chat/components/chat-app";

export const dynamic = "force-dynamic";

/** แชทองค์กรแบบ LINE — อยู่ในโมดูล "Chat & Report" (ตัวโค้ด/API เป็นของ modules/chat) */
export default async function ChatPage() {
  const _data = await readData("account.chat", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { me } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;
  // ไม่รอ — รายการห้องชุดแรกไหลตามมา พลาดก็แสดงแถบรอแบบเดิม แล้วหน้าจอโหลดเอง
  const first = readData("account.chatFirst").catch(() => null);

  return (
    // เต็มความสูงที่ AppScaffold (fill) จองไว้ — รายการห้อง/ข้อความเลื่อนในกรอบของตัวเอง
    // ไม่ใช่ทั้งหน้า (ดู selfScrolling ใน report-task-scaffold.tsx)
    <div className="flex h-full min-h-0 flex-col">
      <Suspense>
        <ChatApp currentUser={me} first={first} />
      </Suspense>
    </div>
  );
}
