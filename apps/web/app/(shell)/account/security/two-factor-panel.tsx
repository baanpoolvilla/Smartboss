"use client";

import { errorText } from "@/lib/error-text";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@smartboss/ui/components/button";
import { PasswordInput } from "@/components/password-input";
import { inputClass } from "@/modules/admin/components/ui";
import {
  cancelTwoFactorSetupAction,
  confirmTwoFactorAction,
  disableTwoFactorAction,
  regenerateRecoveryCodesAction,
  startTwoFactorAction,
} from "./actions";
import { useTranslations } from "next-intl";

/**
 * เปิด/ปิดยืนยันตัวตน 2 ชั้น — ทำได้จบในมือถือเครื่องเดียว (ปุ่ม "เปิดในแอป Authenticator")
 * หรือสแกน QR จากจอคอมด้วยมือถือ · ทุกขั้นบอกว่ากำลังเกิดอะไรและต้องทำอะไรต่อ
 */
type Setup = { secret: string; uri: string; qr: string };

function ErrorNote({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-(--radius) border border-(--danger-line) bg-(--danger-bg) px-3 py-2 text-sm text-(--danger)">
      {errorText(text)}
    </p>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const tx = useTranslations("people.ui");
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-(--radius) border border-(--tone-warn) p-3">
        <p className="text-sm font-semibold text-(--ink)">{tx.raw("k1")}</p>
        <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k2")}</p>
      </div>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-4">
        {codes.map((c) => (
          <li key={c} className="rounded-md border border-(--line) bg-(--bg-soft) px-2 py-2 text-center text-(--ink)">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          className="h-11 sm:w-44"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? tx.raw("k3") : tx.raw("k4")}
        </Button>
        <Button type="button" className="h-11 sm:w-44" onClick={onDone}>{tx.raw("k5")}</Button>
      </div>
    </div>
  );
}

export function TwoFactorPanel({
  enabled,
  enabledAtText,
  recoveryLeft,
  required,
  byPlatform,
}: {
  enabled: boolean;
  enabledAtText: string | null;
  recoveryLeft: number;
  required: boolean;
  /** ระบบกลางบังคับผู้ดูแลสูงสุด (ไม่ใช่บริษัทตั้ง) */
  byPlatform: boolean;
}) {
  const tx = useTranslations("people.ui");
  const pageTx = useTranslations("people.page");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<null | "disable" | "regenerate">(null);
  const [password, setPassword] = useState("");
  const [showKey, setShowKey] = useState(false);

  function finish() {
    setCodes(null);
    setSetup(null);
    setCode("");
    setMode(null);
    setPassword("");
    setError(null);
    // หลุดจากโหมด "ต้องตั้งก่อนใช้งาน" — โหลดใหม่ให้เมนูกลับมาใช้ได้
    router.replace("/account/security");
    router.refresh();
  }

  if (codes) return <RecoveryCodes codes={codes} onDone={finish} />;

  if (enabled) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-full bg-(--brand-navy,var(--ink)) px-2.5 text-xs font-semibold text-white">{tx.raw("k6")}</span>
          <p className="text-sm text-(--ink)">{tx.raw("k7")}{enabledAtText ? <span className="text-(--ink-soft)">{tx.raw("k8")}{enabledAtText}</span> : null}
          </p>
        </div>
        <p className={`text-xs ${recoveryLeft <= 2 ? "font-semibold text-(--danger)" : "text-(--ink-soft)"}`}>{tx.raw("k9")}{recoveryLeft}{tx.raw("k10")}{recoveryLeft <= 2 ? tx.raw("k11") : ""}
        </p>

        {mode === null ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="outline" className="h-11 sm:w-48" onClick={() => setMode("regenerate")}>{tx.raw("k12")}</Button>
            <Button type="button" variant="outline" className="h-11 sm:w-48" onClick={() => setMode("disable")}>{tx.raw("k13")}</Button>
          </div>
        ) : (
          <form
            className="flex flex-col gap-3 rounded-(--radius) border border-(--line) p-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                if (mode === "disable") {
                  const r = await disableTwoFactorAction(password);
                  if (!r.ok) return setError(r.error);
                  finish();
                } else {
                  const r = await regenerateRecoveryCodesAction(password);
                  if (!r.ok) return setError(r.error);
                  setPassword("");
                  setMode(null);
                  setCodes(r.recoveryCodes);
                }
              });
            }}
          >
            <p className="text-sm text-(--ink)">
              {mode === "disable"
                ? required
                  ? byPlatform
                    ? pageTx.raw("k1006")
                    : tx.raw("k14")
                  : tx.raw("k15")
                : tx.raw("k16")}{" "}{tx.raw("k17")}</p>
            <PasswordInput
              name="password"
              required
              autoComplete="current-password"
              className={inputClass}
              value={password}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            />
            <ErrorNote text={error} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="submit" disabled={pending || !password} className="h-11 sm:w-40">
                {pending ? tx.raw("k18") : tx.raw("k19")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 sm:w-32"
                onClick={() => {
                  setMode(null);
                  setPassword("");
                  setError(null);
                }}
              >{tx.raw("k20")}</Button>
            </div>
          </form>
        )}
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-(--ink)">{tx.raw("k21")}</p>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-(--ink-soft)">
          <li>{tx.raw("k22")}</li>
          <li>{tx.raw("k23")}</li>
          <li>{tx.raw("k24")}</li>
        </ol>
        <ErrorNote text={error} />
        <Button
          type="button"
          disabled={pending}
          className="h-11 w-full sm:w-48"
          onClick={() => {
            setError(null);
            start(async () => {
              const r = await startTwoFactorAction();
              if (!r.ok) return setError(r.error);
              setSetup({ secret: r.secret, uri: r.uri, qr: r.qr });
            });
          }}
        >
          {pending ? tx.raw("k25") : tx.raw("k26")}
        </Button>
        <p className="text-xs text-(--ink-soft)">{tx.raw("k27")}</p>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await confirmTwoFactorAction(code);
          if (!r.ok) {
            setCode("");
            return setError(r.error);
          }
          setCodes(r.recoveryCodes);
        });
      }}
    >
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL ที่สร้างฝั่งเซิร์ฟเวอร์ ไม่ผ่านตัวปรับรูป */}
        <img src={setup.qr} alt={tx.raw("k28")} width={200} height={200} className="hidden rounded-md border border-(--line) bg-white p-1 sm:block" />
        <div className="flex w-full flex-1 flex-col gap-3">
          <div>
            <p className="text-sm font-semibold text-(--ink)">{tx.raw("k29")}</p>
            <p className="mt-1 hidden text-xs text-(--ink-soft) sm:block">{tx.raw("k30")}</p>
            <p className="mt-1 text-xs text-(--ink-soft) sm:hidden">{tx.raw("k31")}</p>
          </div>
          <a
            href={setup.uri}
            className="inline-flex h-11 items-center justify-center rounded-(--radius) border border-(--line) px-4 text-sm font-medium text-(--ink) hover:bg-(--bg-soft) sm:hidden"
          >{tx.raw("k32")}</a>
          <button type="button" onClick={() => setShowKey((v) => !v)} className="self-start text-xs text-(--ink-soft) underline underline-offset-2">
            {showKey ? tx.raw("k33") : tx.raw("k34")}
          </button>
          {showKey && (
            <div className="flex flex-col gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- เหมือนด้านบน: บนมือถือโชว์ QR เมื่อขอดูเท่านั้น (ไว้สแกนด้วยอีกเครื่อง) */}
              <img src={setup.qr} alt={tx.raw("k28")} width={200} height={200} className="self-center rounded-md border border-(--line) bg-white p-1 sm:hidden" />
              <code className="break-all rounded-md border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink)">
                {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
              </code>
              <p className="text-xs text-(--ink-soft)">{tx.raw("k35")}</p>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="totp-confirm" className="text-sm font-semibold text-(--ink)">{tx.raw("k36")}</label>
        <input
          id="totp-confirm"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]*"
          maxLength={7}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
          className={`${inputClass} text-center text-lg tracking-[0.3em] sm:w-48`}
          required
        />
      </div>

      <ErrorNote text={error} />

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={pending || code.length !== 6} className="h-11 sm:w-44">
          {pending ? tx.raw("k18") : tx.raw("k37")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11 sm:w-32"
          onClick={() =>
            start(async () => {
              await cancelTwoFactorSetupAction();
              setSetup(null);
              setCode("");
              setError(null);
            })
          }
        >{tx.raw("k20")}</Button>
      </div>
      <p className="text-xs text-(--ink-soft)">{tx.raw("k38")}</p>
    </form>
  );
}
