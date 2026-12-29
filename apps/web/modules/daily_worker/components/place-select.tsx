"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { errorText } from "@/lib/error-text";
import { setPlaceMembersAction } from "../place-actions";
import type { Places } from "../lib/places";

/** เปลี่ยนสถานที่ของคนงานคนเดียว จากหน้ารายคน */
export function PlaceSelect({ employmentId, data }: { employmentId: string; data: Places }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const current = data.of[employmentId] ?? "";
  return (
    <label className="flex items-center gap-2 text-sm">
      {tx.raw("k503")}
      <select
        data-testid="place-select"
        value={current}
        disabled={pending}
        onChange={(e) => {
          const placeId = e.target.value || null;
          start(async () => {
            const r = await setPlaceMembersAction({ placeId, add: [employmentId], remove: [] });
            setError(r.error ?? null);
            router.refresh();
          });
        }}
        className="min-h-9 rounded-full border border-(--line) bg-(--bg) px-3"
      >
        <option value="">{tx.raw("k519")}</option>
        {data.places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {error && <span className="text-(--tone-danger)">{errorText(error)}</span>}
    </label>
  );
}
