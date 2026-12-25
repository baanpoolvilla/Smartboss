"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { linkPersonAction } from "../actions";
import { PersonPicker, type PickItem } from "./person-picker";
import { Notice } from "./ui";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

/**
 * ใบเบิกที่พิมพ์ชื่อไว้ก่อน (ยังไม่มีในระบบ) — เลือกคนจริงเพื่อผูก (ผู้ใช้ 22/11/2569 ทาง ข)
 * ผูกได้ทุกสถานะ · จ่ายแล้ว = ลงบัญชีค่าแรง/รอหักเงินเดือนให้เอง
 */
export function LinkPersonPanel({ id, typedName, typedKind, people, paid }: { id: string; typedName: string; typedKind: "worker" | "staff"; people: PickItem[]; paid: boolean }) {
  const tx = useTranslations("req");
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <section className="flex flex-col gap-3 rounded-(--radius-lg) border-2 border-amber-300 bg-amber-50 p-4">
      <div>
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k404")}</h2>
        <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k405")}<b>&ldquo;{typedName}&rdquo;</b> ({typedKind === "worker" ? tx.raw("k406") : tx.raw("k407")}{tx.raw("k408")}{paid ? tx.raw("k409") : ""}
        </p>
      </div>
      <PersonPicker label={tx.raw("k410")} placeholder={tx.raw("k411")} emptyText={tx.raw("k412")} items={people} value={userId} onChange={setUserId} />
      {error && <Notice tone="danger">{errorText(error)}</Notice>}
      <button
        type="button"
        disabled={!userId || busy}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await linkPersonAction({ id, userId });
            if (!res.ok) {
              setError(res.error);
              return;
            }
            router.refresh();
          })
        }
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{tx.raw("k413")}</button>
    </section>
  );
}
