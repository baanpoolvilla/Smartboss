"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useRef, useState, useTransition } from "react";
import { Check, Crosshair } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { saveWorkplaceAction } from "../setup-actions";

const SitePinMap = dynamic(() => import("@/modules/hr/components/site-pin-map").then((m) => m.SitePinMap), {
  ssr: false,
  loading: () => <div className="h-72 w-full rounded-(--radius) bg-(--bg-soft)" />,
});

const input = "h-11 w-full min-w-0 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";
const card = "rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-6";
const DAYS = [
  [1, "จันทร์"],
  [2, "อังคาร"],
  [3, "พุธ"],
  [4, "พฤหัสบดี"],
  [5, "ศุกร์"],
  [6, "เสาร์"],
  [0, "อาทิตย์"],
] as const;
const offscreen = { type: "text", readOnly: true, tabIndex: -1, "aria-hidden": true, className: "sr-only" } as const;
const RADII = [50, 100, 200, 300, 500];

export interface WorkplaceData {
  orgName: string;
  done: boolean;
  site: { name: string; latitude: string | null; longitude: string | null; radius: number } | null;
  start: string;
  end: string;
  daysOff: number[] | null;
  meClock: boolean | null;
  needLastName: boolean;
}

/** ปุ่มตัวเลือก (เลือกอยู่ = กรมท่า) */
function Choice({ on, onClick, children, testid }: { on: boolean; onClick: () => void; children: React.ReactNode; testid?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testid}
      className={`min-h-11 cursor-pointer rounded-(--radius) border px-4 py-2 text-left text-sm font-medium ${on ? "border-(--brand-navy) bg-(--brand-navy) text-white" : "border-(--line) bg-(--bg) text-(--ink) hover:bg-(--bg-soft)"}`}
    >
      {children}
    </button>
  );
}

export function WorkplaceForm({ data }: { data: WorkplaceData }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [locating, setLocating] = useState(false);
  const [place, setPlace] = useState<{ text: string; warn: boolean } | null>(null);
  const [rest, setRest] = useState<"same" | "own" | null>(data.daysOff === null ? null : data.daysOff.length > 0 ? "same" : "own");
  const [daysOff, setDaysOff] = useState<number[]>(data.daysOff ?? []);
  const [meClock, setMeClock] = useState<boolean | null>(data.meClock);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ failed: number } | null>(null);
  const [busy, start] = useTransition();
  const radii = data.site && !RADII.includes(data.site.radius) ? [...RADII, data.site.radius].sort((a, b) => a - b) : RADII;

  const setField = (name: string, value: string) => {
    const el = formRef.current?.elements.namedItem(name);
    if (!(el instanceof HTMLInputElement)) return;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const locate = () => {
    if (!navigator.geolocation) return setPlace({ text: "เครื่องนี้หาตำแหน่งไม่ได้ แตะแผนที่ตรงที่ทำงานแทนได้", warn: true });
    setLocating(true);
    setPlace(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setField("latitude", p.coords.latitude.toFixed(6));
        setField("longitude", p.coords.longitude.toFixed(6));
        const off = Math.round(p.coords.accuracy);
        setPlace(
          off > 100
            ? { text: `ตำแหน่งนี้อาจคลาดได้ถึง ${off.toLocaleString("th-TH")} เมตร ลากหมุดไปให้ตรงที่ทำงานก่อนบันทึก`, warn: true }
            : { text: "ปักหมุดให้แล้ว ถ้าไม่ตรงลากหมุดได้", warn: false },
        );
      },
      (e) => {
        setLocating(false);
        setPlace({
          text: e.code === e.PERMISSION_DENIED ? "เครื่องไม่ได้อนุญาตให้ใช้ตำแหน่ง เลื่อนแผนที่ไปที่ทำงานแล้วแตะเพื่อปักหมุดแทนได้" : "หาตำแหน่งไม่ได้ เลื่อนแผนที่ไปที่ทำงานแล้วแตะเพื่อปักหมุดแทนได้",
          warn: true,
        });
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const farPin = useCallback(() => setPlace({ text: "ปักหมุดแล้ว ดูแผนที่ใกล้ ๆ อีกครั้ง ถ้าหมุดไม่อยู่ตรงที่ทำงาน ลากหมุดไปให้ตรง", warn: true }), []);

  const fail = (text: string) => {
    setError(text);
    return undefined;
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    if (!text("latitude") || !text("longitude")) return fail("ยังไม่ได้ปักหมุดที่ทำงาน กด \"ใช้ตำแหน่งที่ฉันอยู่ตอนนี้\" หรือแตะบนแผนที่");
    if (rest === null) return fail("เลือกวันหยุดประจำสัปดาห์");
    if (rest === "same" && daysOff.length === 0) return fail("เลือกว่าหยุดวันไหน");
    if (meClock === null) return fail("ตอบข้อสุดท้าย คุณลงเวลาด้วยไหม");
    start(async () => {
      try {
        const res = await saveWorkplaceAction({
          name: text("name"),
          latitude: Number(text("latitude")),
          longitude: Number(text("longitude")),
          radius: Number(text("radius_m")),
          start: text("start"),
          end: text("end"),
          daysOff: rest === "same" ? daysOff : null,
          meClock,
          myLastName: text("my_last_name"),
        });
        if (!res.ok) return void setError(res.error);
        setSaved(res);
        window.scrollTo({ top: 0 });
      } catch {
        setError("บันทึกไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดบันทึกใหม่อีกครั้ง ที่กรอกไว้ยังอยู่");
      }
    });
  };

  if (saved) {
    return (
      <section className={card} data-testid="workplace-saved">
        <p className="m-0 flex items-center gap-2 text-lg font-semibold text-(--ink)">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Check className="h-5 w-5" strokeWidth={3} aria-hidden />
          </span>
          บันทึกแล้ว ทีมลงเวลาด้วยมือถือได้เลย
        </p>
        <p className="m-0 mt-2 text-sm text-(--ink-soft)">
          {meClock ? "คุณลงเวลาได้ที่เมนูบุคคล หัวข้อลงเวลา " : ""}
          คนที่เข้าร่วมทีมหลังจากนี้ได้เวลาทำงานนี้ให้เอง
        </p>
        {saved.failed > 0 && <p className="m-0 mt-2 text-sm text-red-600">มี {saved.failed} คนที่ยังตั้งเวลาทำงานให้ไม่ได้ เปิดหน้าตรวจรายชื่อเพื่อลองอีกครั้ง</p>}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <Link href="/start/invite" data-step-go="team-invite|/start/invite" data-testid="workplace-next" className="inline-flex min-h-11 items-center justify-center rounded-(--radius) bg-(--brand-navy) px-5 text-sm font-semibold text-white hover:brightness-110">
            ทำต่อ: ชวนทีมเข้ามาใช้
          </Link>
          <Link href="/start" className="inline-flex min-h-11 items-center justify-center rounded-(--radius) px-5 text-sm font-medium text-(--ink-soft) hover:bg-(--bg-soft)">
            กลับไปดูรายการ
          </Link>
        </div>
        <p className="m-0 mt-4 text-sm text-(--ink-soft)">
          วันหยุดนักขัตฤกษ์ยังไม่ได้ใส่{" "}
          <Link href="/hr/settings/holidays" className="font-medium text-(--brand-navy) underline">
            ใส่วันหยุดของบริษัท
          </Link>{" "}
          เพื่อไม่ให้วันนั้นนับเป็นขาดงาน
        </p>
      </section>
    );
  }

  return (
    <form ref={formRef} onSubmit={submit} data-save-toast="off" className="flex flex-col gap-4" data-testid="workplace-form">
      <section className={card}>
        <h2 className="m-0 text-base font-semibold text-(--ink)">ที่ทำงานอยู่ตรงไหน</h2>
        <p className="m-0 mt-1 text-sm text-(--ink-soft)">พนักงานลงเวลาได้เฉพาะตอนอยู่ใกล้หมุดนี้ ถ้าตอนนี้ไม่ได้อยู่ที่ทำงาน เลื่อนแผนที่แล้วแตะตรงที่ทำงานได้</p>
        <Button type="button" onClick={locate} disabled={locating} className="mt-3 h-11 w-full sm:w-auto" data-testid="workplace-locate">
          <Crosshair className="mr-1.5 h-4 w-4" aria-hidden />
          {locating ? "กำลังหาตำแหน่ง…" : "ใช้ตำแหน่งที่ฉันอยู่ตอนนี้"}
        </Button>
        {place && (
          <p role="status" className={`m-0 mt-2 text-sm ${place.warn ? "text-(--tone-warn)" : "text-(--ink-soft)"}`} data-testid="workplace-place">
            {place.text}
          </p>
        )}
        <div className="mt-3">
          <SitePinMap formRef={formRef} onFarPin={farPin} />
        </div>
        {/* ช่องข้อความที่ซ่อนไว้ ไม่ใช้ type=hidden: React เขียนค่าเริ่มต้นทับเมื่อหน้าจอวาดใหม่ หมุดที่ปักไว้จะหาย */}
        <input {...offscreen} name="latitude" defaultValue={data.site?.latitude ?? ""} />
        <input {...offscreen} name="longitude" defaultValue={data.site?.longitude ?? ""} />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            ชื่อที่ทำงาน
            <input name="name" required maxLength={120} defaultValue={data.site?.name ?? data.orgName} className={input} data-testid="workplace-name" />
          </label>
          <RadiusField radii={radii} initial={data.site?.radius ?? 100} />
        </div>
      </section>

      <section className={card}>
        <h2 className="m-0 text-base font-semibold text-(--ink)">ทำงานกี่โมงถึงกี่โมง</h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            เวลาเข้างาน
            <input type="time" name="start" required defaultValue={data.start} className={input} data-testid="workplace-start" />
          </label>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            เวลาเลิกงาน
            <input type="time" name="end" required defaultValue={data.end} className={input} data-testid="workplace-end" />
          </label>
        </div>
        <p className="m-0 mt-2 text-sm text-(--ink-soft)">มาช้าเกิน 5 นาทีนับว่าสาย ถ้ามีหลายกะ ใส่กะที่คนส่วนใหญ่ทำก่อน แล้วเพิ่มกะอื่นทีหลังที่ตั้งค่าบุคคล</p>
        <h3 className="m-0 mt-5 text-sm font-semibold text-(--ink)">วันหยุดประจำสัปดาห์</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Choice on={rest === "same"} onClick={() => setRest("same")} testid="workplace-rest-same">
            ทุกคนหยุดวันเดียวกัน
          </Choice>
          <Choice on={rest === "own"} onClick={() => setRest("own")} testid="workplace-rest-own">
            แต่ละคนหยุดไม่ตรงกัน
          </Choice>
        </div>
        {rest === "same" && (
          <div className="mt-3" role="group" aria-label="หยุดวันไหน">
            <p className="m-0 mb-2 text-sm text-(--ink-soft)">หยุดวันไหน เลือกได้มากกว่า 1 วัน</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map(([d, name]) => (
                <Choice key={d} on={daysOff.includes(d)} onClick={() => setDaysOff((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]))} testid={`workplace-day-${d}`}>
                  {name}
                </Choice>
              ))}
            </div>
          </div>
        )}
        {rest === "own" && <p className="m-0 mt-2 text-sm text-(--ink-soft)">แต่ละคนเลือกวันหยุดของตัวเองในปฏิทินทีมได้เดือนละ 6 วัน เปลี่ยนจำนวนวันได้ที่ตั้งค่าประเภทการลา</p>}
      </section>

      <section className={card}>
        <h2 className="m-0 text-base font-semibold text-(--ink)">ตัวคุณเองลงเวลาด้วยไหม</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Choice on={meClock === true} onClick={() => setMeClock(true)} testid="workplace-me-yes">
            ลงเวลาเหมือนทุกคน
          </Choice>
          <Choice on={meClock === false} onClick={() => setMeClock(false)} testid="workplace-me-no">
            ไม่ต้องลงเวลา
          </Choice>
        </div>
        {meClock && data.needLastName && (
          <label className="mt-3 grid gap-1 text-sm text-(--ink-soft)">
            นามสกุลของคุณ (ใช้ในทะเบียนพนักงาน)
            <input name="my_last_name" required maxLength={100} autoComplete="family-name" className={input} data-testid="workplace-last-name" />
          </label>
        )}
      </section>

      {error && (
        <p role="alert" className="m-0 text-sm text-red-600" data-testid="workplace-error">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-12 w-full text-base sm:w-auto sm:self-start sm:px-8" data-testid="workplace-save">
        {busy ? "กำลังบันทึก…" : "บันทึก"}
      </Button>
    </form>
  );
}

/** แผนที่อ่านรัศมีจากช่อง input ชื่อ radius_m — ปุ่มเลือกเขียนค่าลงช่องนั้น วงบนแผนที่เปลี่ยนตาม */
function RadiusField({ radii, initial }: { radii: number[]; initial: number }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className="grid gap-1 text-sm text-(--ink-soft)">
      ลงเวลาได้ในระยะ
      <input ref={ref} {...offscreen} name="radius_m" defaultValue={initial} />
      <select
        defaultValue={initial}
        className={input}
        data-testid="workplace-radius"
        onChange={(e) => {
          ref.current!.value = e.target.value;
          ref.current!.dispatchEvent(new Event("input", { bubbles: true }));
        }}
      >
        {radii.map((r) => (
          <option key={r} value={r}>
            {r} เมตรจากหมุด
          </option>
        ))}
      </select>
    </label>
  );
}
