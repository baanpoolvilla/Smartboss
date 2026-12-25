"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@smartboss/ui/components/button";
import { PasswordInput } from "@/components/password-input";
import { errorText } from "@/lib/error-text";

const input = "flex h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, ...((await res.json().catch(() => ({}))) as { error?: string; devCode?: string; next?: string }) };
}

export function ResetForm() {
  const t = useTranslations("reset");
  const [step, setStep] = useState<0 | 1>(0);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return step === 0 ? (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ step: "start", email });
        setBusy(false);
        if (!r.ok) return setError(r.error ?? t("requestFailed"));
        setDevCode(r.devCode ?? null);
        setStep(1);
      }}
    >
      <p className="m-0 text-sm text-(--ink-soft)">{t("intro")}</p>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={input} autoComplete="email" placeholder={t("email")} data-testid="reset-email" />
      {error && <p className="m-0 text-sm text-red-600">{errorText(error)}</p>}
      <Button type="submit" disabled={busy} className="h-11" data-testid="reset-send">
        {t("send")}
      </Button>
      <Link href="/login" className="text-center text-sm text-(--ink-soft) underline">
        {t("back")}
      </Link>
    </form>
  ) : (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await post({ step: "finish", email, code, password });
        if (!r.ok) {
          setBusy(false);
          return setError(r.error ?? t("finishFailed"));
        }
        window.location.href = r.next ?? "/";
      }}
    >
      <p className="m-0 text-sm text-(--ink-soft)">{t("sent", { email })}</p>
      {devCode && (
        <p className="m-0 rounded-(--radius) bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="reset-dev-code">
          {t.rich("devCode", { code: devCode, b: (chunks) => <b>{chunks}</b> })}
        </p>
      )}
      <input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={`${input} text-center text-2xl tracking-[0.5em]`} placeholder="000000" data-testid="reset-code" />
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        {t("newPassword")}
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required className={input} autoComplete="new-password" data-testid="reset-password" />
      </label>
      {error && <p className="m-0 text-sm text-red-600" data-testid="reset-error">{errorText(error)}</p>}
      <Button type="submit" disabled={busy || code.length !== 6 || !password} className="h-11" data-testid="reset-finish">
        {t("finish")}
      </Button>
      <button type="button" className="text-sm text-(--ink-soft) underline" onClick={() => setStep(0)}>
        {t("again")}
      </button>
    </form>
  );
}
