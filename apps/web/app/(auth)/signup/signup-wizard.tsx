"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Check, Crown, Laptop } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { PasswordInput } from "@/components/password-input";
import { BUSINESS_TYPES, TRIAL_DAYS_LABEL } from "@/lib/onboarding/business-types";
import { readTour, writeTour } from "@/components/tour/tour-client";
import { TeachButton } from "@/components/tour/teach-button";

const input = "flex h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";
const STEPS = ["step1", "step2", "step3"] as const;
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
  const t = useTranslations("signup");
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

  // ไม่เด้งทัวร์เองแล้ว — กล่องบังปุ่ม "ยืนยัน" ตอนใส่รหัส (ผู้ใช้ 15/12/2569) · กด "ดูวิธีทำ" ค่อยขึ้น
  useEffect(() => {
    // ทัวร์ของขั้นก่อนยังเปิดอยู่ → ปิด (ช่องของขั้นนั้นไม่อยู่บนจอแล้ว)
    const open = readTour();
    if (open?.id.startsWith("signup-") && open.id !== `signup-${step + 1}`) writeTour(null);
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
    if (!r.ok) return setError(r.error ?? t("sendFailed"));
    setDevCode(r.devCode ?? null);
    setCooldown(45);
    setStep(1);
  }

  async function verify() {
    setError(null);
    setBusy(true);
    const r = await post({ step: "verify", email, code });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? t("badCode"));
    setTicket(r.ticket ?? "");
    setStep(2);
  }

  async function complete() {
    setError(null);
    setBusy(true);
    const r = await post({ step: "complete", email, ticket, companyName: company, businessType: biz, signerRole: signer, bossTitle });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error ?? t("createFailed"));
    }
    writeTour(null);
    window.location.href = r.next ?? "/start";
  }

  return (
    <div className="flex flex-col gap-5" data-testid="signup-wizard">
      {/* บอกว่าอยู่ขั้นไหน */}
      <ol className="m-0 flex list-none items-center gap-2 p-0" aria-label={t("stepsLabel")}>
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i < step ? "bg-(--brand-navy) text-white" : i === step ? "border-2 border-(--brand-navy) text-(--brand-navy)" : "border border-(--line) text-(--ink-soft)"}`}
            >
              {i < step ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={`truncate text-xs ${i === step ? "font-semibold text-(--ink)" : "text-(--ink-soft)"}`}>{t(s)}</span>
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
              <h1 className="m-0 text-lg font-semibold text-(--ink)">{t("title")}</h1>
              <TeachButton tour="signup-1" testid="signup-teach" />
            </div>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">{t("subtitle", { days: TRIAL_DAYS_LABEL })}</p>
          </div>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            {t("fullName")}
            <input value={name} onChange={(e) => setName(e.target.value)} required className={input} autoComplete="name" data-testid="signup-name" />
          </label>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            {t("email")}
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={input} autoComplete="email" data-testid="signup-email" />
          </label>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            {t("password", { n: minPassword })}
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required minLength={minPassword} className={input} autoComplete="new-password" data-testid="signup-password" />
          </label>
          <label className="flex items-start gap-2 text-sm text-(--ink)">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-1 h-4 w-4" data-testid="signup-accept" />
            <span>{t("accept")}</span>
          </label>
          {error && <p className="m-0 text-sm text-red-600" data-testid="signup-error">{error}</p>}
          <Button type="submit" disabled={busy || !accept} className="h-11" data-testid="signup-next">
            {busy ? t("sending") : t("next")}
          </Button>
          <p className="m-0 text-center text-xs text-(--ink-soft)">
            {t("haveAccount")}{" "}
            <Link href="/login" className="font-semibold text-(--brand-navy) underline">
              {t("signIn")}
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
              <h1 className="m-0 text-lg font-semibold text-(--ink)">{t("step2")}</h1>
              <TeachButton tour="signup-2" testid="signup-teach" />
            </div>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">
              {t.rich("sentTo", { email, b: (chunks) => <b className="text-(--ink)">{chunks}</b> })}
            </p>
          </div>
          {devCode && (
            <p className="m-0 rounded-(--radius) bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="signup-dev-code">
              {t.rich("devCode", { code: devCode, b: (chunks) => <b>{chunks}</b> })}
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
            {busy ? t("checking") : t("verify")}
          </Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-(--ink-soft) underline" onClick={() => setStep(0)}>
              {t("editEmail")}
            </button>
            <button type="button" disabled={cooldown > 0 || busy} className="font-semibold text-(--brand-navy) underline disabled:text-(--ink-soft) disabled:no-underline" onClick={() => void sendCode()}>
              {cooldown > 0 ? t("resendIn", { s: cooldown }) : t("resend")}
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
              <h1 className="m-0 text-lg font-semibold text-(--ink)">{t("step3")}</h1>
              <TeachButton tour="signup-3" testid="signup-teach" />
            </div>
            <p className="m-0 mt-1 text-sm text-(--ink-soft)">{t("lastStep")}</p>
          </div>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            {t("companyName")}
            <input value={company} onChange={(e) => setCompany(e.target.value)} required className={input} data-testid="signup-company" />
          </label>

          <div className="grid gap-2" data-testid="signup-biz">
            <span className="text-sm text-(--ink-soft)">{t("bizType")}</span>
            <div className="grid grid-cols-2 gap-2">
              {BUSINESS_TYPES.map((b) => (
                <button
                  key={b.code}
                  type="button"
                  data-testid={`signup-biz-${b.code}`}
                  onClick={() => setBiz(b.code)}
                  className={`rounded-(--radius) border px-3 py-2 text-left text-sm ${biz === b.code ? "border-(--brand-navy) font-semibold text-(--ink) ring-1 ring-(--brand-navy)" : "border-(--line) text-(--ink)"}`}
                >
                  {t(`biz.${b.code}`)}
                </button>
              ))}
            </div>
            {biz && <p className="m-0 text-xs text-(--ink-soft)">{t("defaultDepts", { list: BUSINESS_TYPES.find((b) => b.code === biz)?.departments.join(", ") ?? "" })}</p>}
          </div>

          <div className="grid gap-2" data-testid="signup-roles">
            <span className="text-sm text-(--ink-soft)">{t("whoAreYou")}</span>
            {(
              [
                { v: "boss", Icon: Crown, title: t("ownerTitle"), d: t("ownerDesc") },
                { v: "it", Icon: Laptop, title: t("itTitle"), d: t("itDesc") },
              ] as const
            ).map(({ v, Icon, title, d }) => (
              <button
                key={v}
                type="button"
                data-testid={`signup-role-${v}`}
                onClick={() => setSigner(v)}
                className={`flex items-start gap-3 rounded-(--radius) border p-3 text-left ${signer === v ? "border-(--brand-navy) ring-1 ring-(--brand-navy)" : "border-(--line)"}`}
              >
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-(--brand-navy)" />
                <span>
                  <span className="block text-sm font-semibold text-(--ink)">{title}</span>
                  <span className="block text-xs text-(--ink-soft)">{d}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-2" data-testid="signup-boss-title">
            <span className="text-sm text-(--ink-soft)">{t("bossTitle")}</span>
            <div className="flex flex-wrap gap-2">
              {BOSS_TITLES.map((word) => (
                <button
                  key={word}
                  type="button"
                  onClick={() => setBossTitle(word)}
                  className={`rounded-full px-3 py-1 text-sm ${bossTitle === word ? "bg-(--brand-navy) text-white" : "bg-(--bg-soft) text-(--ink)"}`}
                >
                  {word}
                </button>
              ))}
              <input value={bossTitle} onChange={(e) => setBossTitle(e.target.value)} maxLength={30} className={`${input} h-8 w-32`} aria-label={t("otherTitle")} />
            </div>
          </div>

          <div className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
            {t.rich("benefits", { days: TRIAL_DAYS_LABEL, b: (chunks) => <b>{chunks}</b> })}
          </div>

          {error && <p className="m-0 text-sm text-red-600" data-testid="signup-error">{error}</p>}
          <Button type="submit" disabled={busy || company.trim().length < 2 || !biz} className="h-11" data-testid="signup-complete">
            {busy ? t("creating") : t("create")}
          </Button>
        </form>
      )}
    </div>
  );
}
