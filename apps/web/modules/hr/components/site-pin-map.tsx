"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import L from "leaflet";

/**
 * แผนที่ปักหมุดสถานที่ทำงาน — ผูกกับช่อง latitude / longitude / radius_m ของฟอร์มที่ครอบอยู่
 * แตะหรือลากหมุด = เติมสองช่องให้ · พิมพ์เอง/กดใช้ตำแหน่งปัจจุบัน = หมุดขยับตาม
 *
 * ⚠ ต้องโหลดผ่าน next/dynamic แบบ ssr: false เท่านั้น — leaflet อ่าน `window` ตอนโหลดโมดูล
 */

const COLOR = "#16a34a";
const BANGKOK: [number, number] = [13.7563, 100.5018];

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<svg viewBox="0 0 24 24" width="38" height="38" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))">
      <path fill="${COLOR}" stroke="white" stroke-width="1.5"
        d="M12 2c-4.4 0-8 3.5-8 8 0 5.8 8 12 8 12s8-6.2 8-12c0-4.5-3.6-8-8-8z"/>
      <circle cx="12" cy="10" r="3" fill="white"/>
    </svg>`,
    iconSize: [38, 38],
    iconAnchor: [19, 35],
  });
}

function field(form: HTMLFormElement, name: string): HTMLInputElement | null {
  const el = form.elements.namedItem(name);
  return el instanceof HTMLInputElement ? el : null;
}

function readNumber(form: HTMLFormElement, name: string): number | null {
  const raw = field(form, name)?.value.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function readPoint(form: HTMLFormElement): [number, number] | null {
  const lat = readNumber(form, "latitude");
  const lng = readNumber(form, "longitude");
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lat, lng];
}

export function SitePinMap({
  formRef,
  onFarPin,
}: {
  formRef: React.RefObject<HTMLFormElement | null>;
  /** ใส่ = แตะปักหมุดตอนแผนที่ยังซูมไกล ระบบซูมเข้าไปให้แล้วบอกกลับมา (ปักจากไกลคลาดได้เป็นกิโล) · ต้องเป็นฟังก์ชันตัวเดิมทุกครั้งที่วาด */
  onFarPin?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const form = formRef.current;
    if (!ref.current || !form) return;

    const start = readPoint(form);
    // center+zoom ตั้งแต่ตอนสร้าง — สร้างเปล่าแล้ว getBounds() จะพัง (ดู app/m/checkin-map.tsx)
    const map = L.map(ref.current, { center: start ?? BANGKOK, zoom: start ? 17 : 11 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    let marker: L.Marker | null = null;
    let circle: L.Circle | null = null;

    const write = (at: L.LatLng) => {
      const p = at.wrap();
      for (const [name, value] of [["latitude", p.lat], ["longitude", p.lng]] as const) {
        const input = field(form, name);
        if (input) input.value = value.toFixed(6);
      }
      sync(false);
    };

    const sync = (follow: boolean) => {
      const point = readPoint(form);
      if (!point) {
        marker?.remove();
        circle?.remove();
        marker = null;
        circle = null;
        return;
      }
      if (!marker) {
        marker = L.marker(point, { icon: pinIcon(), draggable: true, autoPan: true }).addTo(map);
        marker.on("dragend", () => write(marker!.getLatLng()));
      } else marker.setLatLng(point);

      const radius = readNumber(form, "radius_m");
      circle?.remove();
      circle = radius && radius > 0
        ? L.circle(point, { radius, color: COLOR, weight: 2, fillOpacity: 0.1, interactive: false }).addTo(map)
        : null;
      if (follow) map.setView(point, Math.max(map.getZoom(), 16));
    };

    map.on("click", (e: L.LeafletMouseEvent) => {
      write(e.latlng);
      if (onFarPin && map.getZoom() < 16) {
        map.setView(e.latlng, 17);
        onFarPin();
      }
    });
    sync(false);

    const onInput = (e: Event) => {
      const name = (e.target as HTMLInputElement | null)?.name;
      if (name === "latitude" || name === "longitude") sync(true);
      else if (name === "radius_m") sync(false);
    };
    // ฟอร์ม action ของ React ล้างช่องหลังบันทึกสำเร็จ — ค่าเปลี่ยนหลัง event นี้จบ
    let timer = 0;
    const onReset = () => {
      timer = window.setTimeout(() => sync(false));
    };
    form.addEventListener("input", onInput);
    form.addEventListener("reset", onReset);
    return () => {
      window.clearTimeout(timer);
      form.removeEventListener("input", onInput);
      form.removeEventListener("reset", onReset);
      map.remove();
    };
  }, [formRef, onFarPin]);

  // isolate = เก็บ z-index ของ Leaflet ไว้ในกล่อง ไม่ให้ลอยทับเมนูล่าง/Modal
  return <div ref={ref} data-testid="site-pin-map" className="isolate h-72 w-full overflow-hidden rounded-(--radius) border border-(--line)" />;
}
