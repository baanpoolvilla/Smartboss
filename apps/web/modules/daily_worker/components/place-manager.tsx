"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { errorText } from "@/lib/error-text";
import { createPlaceAction, deletePlaceAction, renamePlaceAction, setPlaceMembersAction } from "../place-actions";
import type { Places } from "../lib/places";

const pill = "min-h-9 rounded-full border border-(--line) bg-(--bg) px-3 text-sm font-semibold disabled:opacity-50";
const solid = "min-h-10 rounded-full bg-(--brand-navy) px-5 text-sm font-semibold text-white disabled:opacity-50";

export function PlaceManager({ data, workers }: { data: Places; workers: { employmentId: string; name: string }[] }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string>(data.places[0]?.id ?? "");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<null | { id: string; name: string }>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [message, setMessage] = useState<null | { text: string; bad: boolean }>(null);
  const place = data.places.find((p) => p.id === picked) ?? data.places[0];
  const countOf = (id: string) => workers.filter((w) => data.of[w.employmentId] === id).length;

  const run = (task: () => Promise<{ ok?: true; id?: string; error?: string }>, after?: (id?: string) => void) =>
    start(async () => {
      const r = await task().catch(() => ({ error: "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง" }) as { ok?: true; id?: string; error?: string });
      if (r.error) return setMessage({ text: errorText(r.error), bad: true });
      setMessage({ text: tx.raw("k516"), bad: false });
      after?.(r.id);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      {message && (
        <p role="status" data-testid="place-message" className={`m-0 text-sm ${message.bad ? "text-(--tone-danger)" : "text-(--ink)"}`}>
          {message.text}
        </p>
      )}
      <div className="flex flex-col items-start gap-4 lg:flex-row">
        <div className="flex w-full flex-col gap-2 lg:w-96">
          {data.places.length === 0 && <p className="m-0 text-sm text-(--ink-soft)">{tx.raw("k517")}</p>}
          {data.places.map((p) => (
            <div key={p.id} data-testid="place-item" className={`flex flex-wrap items-center gap-2 rounded-2xl border bg-(--bg) p-3 ${place?.id === p.id ? "border-2 border-(--brand-navy)" : "border-(--line)"}`}>
              {editing?.id === p.id ? (
                <form
                  data-save-toast="off"
                  className="flex w-full flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => renamePlaceAction(p.id, editing.name), () => setEditing(null));
                  }}
                >
                  <input autoFocus aria-label={tx.raw("k505")} value={editing.name} maxLength={60} onChange={(e) => setEditing({ id: p.id, name: e.target.value })} className="min-h-10 min-w-0 flex-1 rounded-xl border border-(--line) bg-(--bg) px-3 text-base" />
                  <button type="submit" disabled={pending} className={solid}>{tx.raw("k514")}</button>
                  <button type="button" onClick={() => setEditing(null)} className={pill}>{tx.raw("k515")}</button>
                </form>
              ) : (
                <>
                  <button type="button" aria-pressed={place?.id === p.id} onClick={() => setPicked(p.id)} className="min-w-0 flex-1 text-left">
                    <b className="block truncate">{p.name}</b>
                    <span className="block text-xs text-(--ink-soft)">{tx("k504", { p0: String(countOf(p.id)) })}</span>
                  </button>
                  <button type="button" onClick={() => setEditing({ id: p.id, name: p.name })} className={pill}>{tx.raw("k507")}</button>
                  {deleting === p.id ? (
                    <>
                      <button type="button" disabled={pending} onClick={() => run(() => deletePlaceAction(p.id), () => setDeleting(null))} className={`${pill} text-(--tone-danger)`}>{tx.raw("k509")}</button>
                      <button type="button" onClick={() => setDeleting(null)} className={pill}>{tx.raw("k515")}</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setDeleting(p.id)} className={`${pill} text-(--tone-danger)`}>{tx.raw("k508")}</button>
                  )}
                </>
              )}
            </div>
          ))}
          <form
            data-save-toast="off"
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => createPlaceAction(name), (id) => {
                setName("");
                if (id) setPicked(id);
              });
            }}
          >
            <input data-testid="place-name" aria-label={tx.raw("k505")} placeholder={tx.raw("k505")} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="min-h-10 min-w-0 flex-1 rounded-full border border-(--line) bg-(--bg) px-4 text-base" />
            <button data-testid="place-add" type="submit" disabled={pending || !name.trim()} className={solid}>+ {tx.raw("k506")}</button>
          </form>
          {data.places.length > 0 && <p className="m-0 text-xs text-(--ink-soft)">{tx.raw("k510")}</p>}
        </div>

        {place && (
          // key: เปลี่ยนสถานที่หรือรายชื่อในที่นั้นเปลี่ยน = ตั้งช่องติ๊กใหม่จากข้อมูลล่าสุด
          <Members
            key={`${place.id}:${workers.filter((w) => data.of[w.employmentId] === place.id).map((w) => w.employmentId).join()}`}
            place={place}
            data={data}
            workers={workers}
            pending={pending}
            onSave={(add, remove) => run(() => setPlaceMembersAction({ placeId: place.id, add, remove }))}
          />
        )}
      </div>
    </div>
  );
}

function Members({
  place,
  data,
  workers,
  pending,
  onSave,
}: {
  place: { id: string; name: string };
  data: Places;
  workers: { employmentId: string; name: string }[];
  pending: boolean;
  onSave: (add: string[], remove: string[]) => void;
}) {
  const tx = usePayUiTx();
  const initial = workers.filter((w) => data.of[w.employmentId] === place.id).map((w) => w.employmentId);
  const [on, setOn] = useState<Set<string>>(() => new Set(initial));
  const add = [...on].filter((id) => !initial.includes(id));
  const remove = initial.filter((id) => !on.has(id));
  const nameOf = (id: string | undefined) => data.places.find((p) => p.id === id)?.name;

  return (
    <section className="flex w-full min-w-0 flex-1 flex-col rounded-2xl border border-(--line) bg-(--bg) p-4" data-testid="place-members">
      <h2 className="text-base font-bold">{tx("k511", { p0: place.name })}</h2>
      <p className="m-0 mb-2 text-xs text-(--ink-soft)">{tx.raw("k512")}</p>
      {workers.length === 0 && <p className="text-sm text-(--ink-soft)">{tx.raw("k518")}</p>}
      {workers.map((w) => {
        const at = nameOf(data.of[w.employmentId]);
        return (
          <label key={w.employmentId} className="flex min-h-11 items-center gap-3 border-b border-(--line) text-sm">
            <input
              type="checkbox"
              checked={on.has(w.employmentId)}
              onChange={() => {
                const next = new Set(on);
                if (!next.delete(w.employmentId)) next.add(w.employmentId);
                setOn(next);
              }}
              className="h-5 w-5"
            />
            <span className="min-w-0 flex-1 truncate">{w.name}</span>
            <span className="text-xs text-(--ink-soft)">{data.of[w.employmentId] === place.id ? place.name : at ? tx("k513", { p0: at }) : tx.raw("k519")}</span>
          </label>
        );
      })}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" disabled={pending || (!add.length && !remove.length)} onClick={() => setOn(new Set(initial))} className={pill}>{tx.raw("k515")}</button>
        <button type="button" data-testid="place-save" disabled={pending || (!add.length && !remove.length)} onClick={() => onSave(add, remove)} className={solid}>{tx.raw("k514")}</button>
      </div>
    </section>
  );
}
