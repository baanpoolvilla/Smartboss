"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Crown, Laptop } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { PasswordInput } from "@/components/password-input";
import { BUSINESS_TYPES, TRIAL_DAYS_LABEL } from "@/lib/onboarding/business-types";
import { readTour, startGuidedTour, writeTour } from "@/components/tour/tour-client";
import { TeachButton } from "@/components/tour/teach-button";

const input = "flex h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";
const STEPS = ["สร้างบัญชี", "ยืนยันอีเมล", "สร้างบริษัท"];
const BOSS_TITLES = ["Boss", "CEO", "เจ้าของ", "ผู้จัดการ"];

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string; devCode?: string; ticket?: string; next?: string };
  return { ok: res.ok, ...data };
}

/**
 * สมัครใช้งาน 3 ขั้น (13/12/2569) — ภาษาง่าย ทีละขั้น บอกเสมอว่าอยู่ขั้นไหน
 * ขั้นสุดท้ายบอกว่าได้อะไร (4 โมดูล ทดลองฟรี) และอธิบายทางเลือก "ฉันเป็น IT" (โอนเจ้าของให้หัวหน้าทีหลังได้)
 */
export function SignupWizard({ minPassword }: { minPassword: number }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accept, setAccept] = useState(false);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [ticket, setTicket] = useState("");
  const [company, setCompany] = useState("");
  const [biz, setBiz] = useState("");
  const [signer, setSigner] = useState<"boss" | "it">("boss");
  const [bossTitle, setBossTitle] = useState("Boss");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // ทัวร์ชี้ทีละช่อง: ขึ้นเองครั้งแรกของแต่ละขั้น (ต่อเครื่อง) · กด "สอนฉัน" ดูซ้ำได้
  useEffect(() => {
    // ทัวร์ของขั้นก่อนยังเปิดอยู่ → ปิด (ช่องของขั้นนั้นไม่อยู่บนจอแล้ว)
    const open = readTour();
    if (open?.id.startsWith("signup-") && open.id !== `signup-${step + 1}`) writeTour(null);
    const key = `sb-tour-seen:signup-${step + 1}`;
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      return;
    }
    const t = setTimeout(() => {
      try {
        localStorage.setItem(key, "1");
      } catch {
        /* ไม่เป็นไร */
      }
      startGuidedTour(`signup-${step + 1}`);
    }, 500);
    return () => clearTimeout(t);
  }, [step]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendCode() {
    setError(null);
    setBusy(true);
    const r = await post({ step: "start", name, email, password, accept });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "ส่งรหัสไม่สำเร็จ");
    setDevCode(r.devCode ?? null);
    setCooldown(45);
    setStep(1);
  }

  async function verify() {
    setError(null);
    setBusy(true);
    const r = await post({ step: "verify", email, code });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "รหัสไม่ถูกต้อง");
    setTicket(r.ticket ?? "");
    setStep(2);
  }

  async function complete() {
    setError(null);
    setBusy(true);
    const r = await post({ step: "complete", email, ticket, companyName: company, businessType: biz, signerRole: signer, bossTitle });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error ?? "สร้างบริษัทไม่สำเร็จ");
    }
    writeTour(null);
    window.location.href = r.next ?? "/start";
  }

  return (
    <div className="flex flex-col gap-5" data-testid="signup-wizard">
      {/* บอกว่าอยู่ขั้นไหน */}
      <ol className="m-0 flex list-none items-center gap-2 p-0" aria-label="ขั้นตอนสมัคร">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i < step ? "bg-(--brand-navy) text-white" : i === step ? "border-2 border-(--brand-navy) text-(--brand-navy)" : "border border-(--line) text-(--ink-soft)"}`}
            >
              {i < step ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={`truncate text-xs ${i === step ? "font-semibold text-(--ink)" : "text-(--ink-soft)"}`}>{s}</span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void sendCode();
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h1 className="m-0 text-lg font-semibold text-(--ink)">สมัครใช้งาน SmartBoss</h1>
              <TeachButton tour="signup-1" testid="signup-teach" />
            </div>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">ทดลองใช้ฟรี {TRIAL_DAYS_LABEL} วัน ไม่ต้องใช้บัตรเครดิต</p>
          </div>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            ชื่อ-นามสกุลของคุณ
            <input value={name} onChange={(e) => setName(e.target.value)} required className={input} autoComplete="name" data-testid="signup-name" />
          </label>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            อีเมล (ใช้เข้าสู่ระบบ)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={input} autoComplete="email" data-testid="signup-email" />
          </label>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            ตั้งรหัสผ่าน (อย่างน้อย {minPassword} ตัว)
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required minLength={minPassword} className={input} autoComplete="new-password" data-testid="signup-password" />
          </label>
          <label className="flex items-start gap-2 text-sm text-(--ink)">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-1 h-4 w-4" data-testid="signup-accept" />
            <span>ยอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวของ SmartBoss</span>
          </label>
          {error && <p className="m-0 text-sm text-red-600" data-testid="signup-error">{error}</p>}
          <Button type="submit" disabled={busy || !accept} className="h-11" data-testid="signup-next">
            {busy ? "กำลังส่งรหัส…" : "ถัดไป: ยืนยันอีเมล"}
          </Button>
          <p className="m-0 text-center text-xs text-(--ink-soft)">
            มีบัญชีแล้ว?{" "}
            <Link href="/login" className="font-semibold text-(--brand-navy) underline">
              เข้าสู่ระบบ
            </Link>
          </p>
        </form>
      )}

      {step === 1 && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h1 className="m-0 text-lg font-semibold text-(--ink)">ยืนยันอีเมล</h1>
              <TeachButton tour="signup-2" testid="signup-teach" />
            </div>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">
              เราส่งรหัส 6 หลักไปที่ <b className="text-(--ink)">{email}</b> แล้ว เปิดอีเมลแล้วใส่รหัสด้านล่าง (ถ้าไม่เห็น ลองดูในโฟลเดอร์จดหมายขยะ)
            </p>
          </div>
          {devCode && (
            <p className="m-0 rounded-(--radius) bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="signup-dev-code">
              เครื่องทดสอบยังไม่ได้ตั้งระบบส่งอีเมล — รหัสคือ <b>{devCode}</b>
            </p>
          )}
          <input
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className={`${input} text-center text-2xl tracking-[0.5em]`}
            placeholder="000000"
            autoComplete="one-time-code"
            data-testid="signup-code"
          />
          {error && <p className="m-0 text-sm text-red-600" data-testid="signup-error">{error}</p>}
          <Button type="submit" disabled={busy || code.length !== 6} className="h-11" data-testid="signup-verify">
            {busy ? "กำลังตรวจ…" : "ยืนยัน"}
          </Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-(--ink-soft) underline" onClick={() => setStep(0)}>
              แก้อีเมล
            </button>
            <button type="button" disabled={cooldown > 0 || busy} className="font-semibold text-(--brand-navy) underline disabled:text-(--ink-soft) disabled:no-underline" onClick={() => void sendCode()}>
              {cooldown > 0 ? `ส่งรหัสอีกครั้งได้ใน ${cooldown} วินาที` : "ส่งรหัสอีกครั้ง"}
            </button>
          </div>
        </form>
      )}

      {step === 2 && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void complete();
          }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h1 className="m-0 text-lg font-semibold text-(--ink)">สร้างบริษัท</h1>
              <TeachButton tour="signup-3" testid="signup-teach" />
            </div>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">ขั้นสุดท้าย บัญชีของคุณพร้อมแล้ว ใส่ข้อมูลบริษัทเพื่อสร้างบริษัท แก้ไขทีหลังได้ทุกข้อ</p>
          </div>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            ชื่อบริษัท / ร้าน
            <input value={company} onChange={(e) => setCompany(e.target.value)} required className={input} data-testid="signup-company" />
          </label>

          <div className="grid gap-2" data-testid="signup-biz">
            <span className="text-sm text-(--ink-soft)">ประเภทธุรกิจ (ใช้ตั้งแผนกเริ่มต้นให้)</span>
            <div className="grid grid-cols-2 gap-2">
              {BUSINESS_TYPES.map((b) => (
                <button
                  key={b.code}
                  type="button"
                  data-testid={`signup-biz-${b.code}`}
                  onClick={() => setBiz(b.code)}
                  className={`rounded-(--radius) border px-3 py-2 text-left text-sm ${biz === b.code ? "border-(--brand-navy) font-semibold text-(--ink) ring-1 ring-(--brand-navy)" : "border-(--line) text-(--ink)"}`}
                >
                  {b.label}
                </button>
              ))}
            </div>
            {biz && <p className="m-0 text-xs text-(--ink-soft)">แผนกเริ่มต้น: {BUSINESS_TYPES.find((b) => b.code === biz)?.departments.join(", ")}</p>}
          </div>

          <div className="grid gap-2" data-testid="signup-roles">
            <span className="text-sm text-(--ink-soft)">คุณเป็นใครในบริษัท</span>
            {(
              [
                { v: "boss", Icon: Crown, t: "เจ้าของกิจการ / ผู้บริหาร", d: "คุณเป็นเจ้าของบริษัท เห็นทุกอย่าง อนุมัติได้ทุกเรื่อง" },
                { v: "it", Icon: Laptop, t: "IT / ผู้ดูแลระบบที่มาตั้งระบบให้", d: "คุณตั้งค่าและเชิญทีมก่อน แล้วโอนความเป็นเจ้าของให้หัวหน้าทีหลังได้ คุณไม่เห็นเงินเดือนรายคน" },
              ] as const
            ).map(({ v, Icon, t, d }) => (
              <button
                key={v}
                type="button"
                data-testid={`signup-role-${v}`}
                onClick={() => setSigner(v)}
                className={`flex items-start gap-3 rounded-(--radius) border p-3 text-left ${signer === v ? "border-(--brand-navy) ring-1 ring-(--brand-navy)" : "border-(--line)"}`}
              >
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-(--brand-navy)" />
                <span>
                  <span className="block text-sm font-semibold text-(--ink)">{t}</span>
                  <span className="block text-xs text-(--ink-soft)">{d}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-2" data-testid="signup-boss-title">
            <span className="text-sm text-(--ink-soft)">เรียกหัวหน้าสูงสุดว่าอะไร (ใช้แสดงทั้งระบบ เช่น “รอ Boss อนุมัติ”)</span>
            <div className="flex flex-wrap gap-2">
              {BOSS_TITLES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setBossTitle(t)}
                  className={`rounded-full px-3 py-1 text-sm ${bossTitle === t ? "bg-(--brand-navy) text-white" : "bg-(--bg-soft) text-(--ink)"}`}
                >
                  {t}
                </button>
              ))}
              <input value={bossTitle} onChange={(e) => setBossTitle(e.target.value)} maxLength={30} className={`${input} h-8 w-32`} aria-label="ชื่อเรียกอื่น" />
            </div>
          </div>

          <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
            <b>คุณจะได้ใช้:</b> งานและรายงาน · ระบบบุคคล (ลงเวลา ลา เงินเดือน เบิกจ่าย) · แจ้งซ่อมบำรุง · แชท · ไฟล์บริษัท — ทดลองฟรี {TRIAL_DAYS_LABEL} วัน
          </div>

          {error && <p className="m-0 text-sm text-red-600" data-testid="signup-error">{error}</p>}
          <Button type="submit" disabled={busy || company.trim().length < 2 || !biz} className="h-11" data-testid="signup-complete">
            {busy ? "กำลังสร้างบริษัท…" : "สร้างบริษัทและเริ่มใช้งาน"}
          </Button>
        </form>
      )}
    </div>
  );
}
