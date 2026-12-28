"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";

import { isStandalone, useIsClient } from "@/lib/app-install";
import { onInstallAvailable, promptInstall } from "@/lib/push-client";

/** ปุ่มติดตั้งในหน้าเข้าสู่ระบบ — เบราว์เซอร์ให้สั่งติดตั้งได้ = ขึ้นหน้าต่างติดตั้งเลย ไม่งั้นพาไปคู่มือ (มีวิธีของแต่ละเครื่อง) */
export function InstallLink({ label }: { label: string }) {
  const isClient = useIsClient();
  const [canPrompt, setCanPrompt] = useState(false);
  useEffect(() => onInstallAvailable(setCanPrompt), []);
  if (isClient && isStandalone()) return null;
  return (
    <a
      href="/guide.html"
      onClick={(e) => {
        if (!canPrompt) return;
        e.preventDefault();
        void promptInstall();
      }}
      className="mt-4 flex h-11 items-center justify-center gap-2 rounded-(--radius) border border-(--line) text-sm font-semibold text-(--ink)"
    >
      <Download className="h-4 w-4" />
      {label}
    </a>
  );
}
