"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Modal } from "@/components/module/dialog";
import { Icon } from "@/components/icon";
import { checkinFlagLabel } from "../lib/checkin-flags";
import { eventIntentLabel, eventSourceIcon, eventSourceLabel, formatTime } from "../lib/labels";
import type { TimeEvent, TimeEventOrigin } from "../lib/api";
import { labelNow } from "@/lib/area-tx/core";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import type { AreaTx } from "@/lib/area-tx/core";
import { errorText } from "@/lib/error-text";

// ssr: false เท่านั้น — leaflet อ่าน window ตอนโหลดโมดูล (ดู app/m/today.tsx)
const OriginMap = dynamic(() => import("./origin-map").then((m) => m.OriginMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-56 w-full items-center justify-center rounded-(--radius) border border-(--line) bg-(--bg-soft) text-sm text-(--ink-soft)">
      {labelNow("กำลังโหลดแผนที่…")}
    </div>
  ),
});

export type LoadOrigin = (eventId: string) => Promise<{ origin?: TimeEventOrigin; error?: string }>;

function metersLabel(tx: AreaTx, m: number): string {
  return m >= 1000 ? tx("k299", { p0: String((m / 1000).toFixed(1)) }) : tx("k300", { p0: String(Math.round(m)) });
}

/**
 * "สแกนจากไหน" — กดไอคอนช่องทางท้ายแถวรายชื่อวันนี้แล้วเปิดกล่องนี้
 *
 * แสดงทุกครั้งที่คนนี้ลงเวลาในวันนั้น (คนหนึ่งตอกหลายครั้ง แต่ละครั้งอาจคนละที่/คนละช่องทาง)
 * เปิดมาเลือกครั้งล่าสุดไว้ให้ = ครั้งเดียวกับไอคอนที่กด · รายละเอียดดึงทีละครั้งเมื่อเลือก
 * เพราะทุกครั้งที่ดึงถูกบันทึก audit ฝั่ง workforce — ไม่ควรดึงล่วงหน้าทั้งหมดโดยที่ไม่มีใครดู
 */
export function TimeEventOriginDialog({
  name,
  events,
  loadOrigin,
  onClose,
}: {
  name: string;
  events: TimeEvent[];
  loadOrigin: LoadOrigin;
  onClose: () => void;
}) {
  const tx = useHrUiTx();
  const sorted = useMemo(
    () => [...events].sort((a, b) => a.captured_at.localeCompare(b.captured_at)),
    [events],
  );
  const [selectedId, setSelectedId] = useState<string | null>(sorted.at(-1)?.id ?? null);
  const [cache, setCache] = useState<Record<string, { origin?: TimeEventOrigin; error?: string }>>({});

  useEffect(() => {
    if (selectedId === null || cache[selectedId]) return;
    let cancelled = false;
    loadOrigin(selectedId)
      .catch(() => ({ error: tx.raw("k301") }))
      .then((res) => {
        if (!cancelled) setCache((prev) => ({ ...prev, [selectedId]: res }));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, cache, loadOrigin]);

  const current = selectedId === null ? undefined : cache[selectedId];

  return (
    <Modal title={tx("k302", { p0: String(name) })} onClose={onClose} wide>
      {sorted.length === 0 ? (
        <p className="py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k303")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {sorted.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {sorted.map((ev) => {
                const on = ev.id === selectedId;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedId(ev.id)}
                    aria-pressed={on}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                      on
                        ? "border-(--app) bg-(--app)/10 font-medium text-(--ink)"
                        : "border-(--line) text-(--ink-soft) hover:bg-(--bg-soft)"
                    }`}
                  >
                    <Icon name={eventSourceIcon(ev.source_type)} className="h-3.5 w-3.5" />
                    <span className="font-mono tabular-nums">{formatTime(ev.captured_at)}</span>
                    <span>{tx.label(eventIntentLabel(ev.event_intent))}</span>
                  </button>
                );
              })}
            </div>
          )}

          {current === undefined ? (
            <p className="py-6 text-center text-sm text-(--ink-soft)">{tx.raw("k304")}</p>
          ) : current.error || !current.origin ? (
            <p className="rounded-(--radius) bg-(--bg-soft) p-4 text-center text-sm text-(--ink-soft)">
              {errorText(current.error) ?? tx.raw("k305")}
            </p>
          ) : (
            <OriginDetail origin={current.origin} />
          )}
        </div>
      )}
    </Modal>
  );
}

/*
 * ไม่มีปุ่มดูรูปถ่าย — รูปต้องผ่าน evidence.read ที่บังคับ MFA ซึ่ง Smartboss ยังไม่มี
 * (เจ้าของงานตัดสิน 2026-10-13 เปิดเฉพาะพิกัด/เครื่อง) ทำ MFA เมื่อไหร่ค่อยเพิ่มกลับ
 */
function OriginDetail({ origin }: { origin: TimeEventOrigin }) {
  const tx = useHrUiTx();
  // อ้างอิงคงที่ต่อ origin หนึ่งตัว — OriginMap วาดแผนที่ใหม่ทุกครั้งที่ prop เปลี่ยนอ้างอิง
  const scan = useMemo(
    () =>
      origin.location === null
        ? null
        : {
            latitude: origin.location.latitude,
            longitude: origin.location.longitude,
            accuracyM: origin.location.accuracy_m,
          },
    [origin],
  );
  const site = useMemo(
    () =>
      origin.site === null || origin.site.latitude === null || origin.site.longitude === null
        ? null
        : {
            name: origin.site.name,
            latitude: origin.site.latitude,
            longitude: origin.site.longitude,
            radiusM: origin.site.radius_m,
          },
    [origin],
  );

  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: tx.raw("k306"),
      value: (
        <span className="inline-flex items-center gap-1.5">
          <Icon name={eventSourceIcon(origin.source_type)} className="h-4 w-4" />
          {tx.label(eventSourceLabel(origin.source_type))}
        </span>
      ),
    },
    { label: tx.raw("k307"), value: `${formatTime(origin.captured_at)} · ${tx.label(eventIntentLabel(origin.event_intent))}` },
  ];
  if (origin.device) {
    rows.push({ label: tx.raw("k308"), value: `${origin.device.name || tx.raw("k309")} (${origin.device.device_code})` });
  }
  if (origin.site) {
    rows.push({
      label: origin.source_type === "FINGERPRINT_DEVICE" ? tx.raw("k310") : tx.raw("k311"),
      value: origin.site.name,
    });
  } else if (origin.source_type === "MOBILE_APP") {
    rows.push({ label: tx.raw("k311"), value: tx.raw("k312") });
  }
  if (origin.distance_from_site_m !== null) {
    rows.push({ label: tx.raw("k313"), value: metersLabel(tx, origin.distance_from_site_m) });
  }
  if (origin.location) {
    rows.push({
      label: tx.raw("k314"),
      value: (
        <a
          href={`https://www.google.com/maps?q=${origin.location.latitude},${origin.location.longitude}`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-(--app-strong,var(--ink)) hover:underline"
        >
          {origin.location.latitude.toFixed(6)}, {origin.location.longitude.toFixed(6)} ↗
        </a>
      ),
    });
    if (origin.location.accuracy_m !== null) {
      rows.push({ label: tx.raw("k315"), value: tx("k316", { p0: String(Math.round(origin.location.accuracy_m)) }) });
    }
  }
  if (origin.platform || origin.app_version) {
    rows.push({ label: tx.raw("k317"), value: [origin.platform, origin.app_version].filter(Boolean).join(" · ") });
  }

  const noLocationNote =
    origin.source_type === "MOBILE_APP" && origin.location === null
      ? tx.raw("k318")
      : origin.source_type === "MANUAL" || origin.source_type === "IMPORT"
        ? tx.raw("k319")
        : origin.source_type === "FINGERPRINT_DEVICE" && site === null
          ? tx.raw("k320")
          : null;

  return (
    <div className="flex flex-col gap-4">
      {(scan || site) && <OriginMap scan={scan} site={site} />}
      {noLocationNote && (
        <p className="rounded-(--radius) bg-(--bg-soft) p-3 text-xs text-(--ink-soft)">{noLocationNote}</p>
      )}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-(--ink-soft)">{r.label}</dt>
            <dd className="min-w-0 break-words text-(--ink)">{r.value}</dd>
          </div>
        ))}
      </dl>

      {origin.risk_flags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {origin.risk_flags.map((f) => (
            <span
              key={f}
              className="rounded-full px-2 py-px text-[11px] font-medium"
              style={{
                color: "var(--tone-warn)",
                backgroundColor: "color-mix(in srgb, var(--tone-warn) 14%, transparent)",
              }}
            >
              {tx.label(checkinFlagLabel(f))}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
