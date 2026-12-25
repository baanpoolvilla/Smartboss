"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@smartboss/ui/components/button";
import { PasswordInput } from "@/components/password-input";
import { DateSelects } from "@/components/date-selects";
import { errorText } from "@/lib/error-text";

const input = "flex h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";

/** ตั้งชื่อ + รหัสผ่าน แล้วเข้าระบบทันที (คำเชิญทางอีเมล = อีเมลล็อกไว้) */
export function JoinForm({
  token,
  fixedEmail,
  minPassword,
  team = null,
}: {
  token: string;
  fixedEmail: string | null;
  minPassword: number;
  /** บริษัทที่สมัครเอง: ถามแผนกและวันเริ่มงานด้วย (null = ฟอร์มเดิม) */
  team?: { departments: { id: string; name: string }[] } | null;
}) {
  const t = useTranslations("join");
  const [name, setName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [hiredOn, setHiredOn] = useState("");
  const [email, setEmail] = useState(fixedEmail ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (team && !hiredOn) return setError(t("startDateMissing"));
    if (password.length < minPassword) return setError(t("tooShort", { n: minPassword }));
    if (password !== confirm) return setError(t("mismatch"));
    setBusy(true);
    const res = await fetch("/api/auth/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, name, email, password, ...(team ? { firstName, lastName, departmentId, hiredOn } : {}) }) }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { next?: string; error?: string } | undefined;
    if (!res?.ok) {
      setBusy(false);
      return setError(body?.error ?? t("failed"));
    }
    window.location.href = body?.next ?? "/";
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-testid="join-form">
      {team ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-(--ink-soft)">
              {t("firstName")}
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={100} className={input} autoComplete="given-name" data-testid="join-first" />
            </label>
            <label className="grid gap-1 text-sm text-(--ink-soft)">
              {t("lastName")}
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} required maxLength={100} className={input} autoComplete="family-name" data-testid="join-last" />
            </label>
          </div>
          {team.departments.length > 0 && (
            <label className="grid gap-1 text-sm text-(--ink-soft)">
              {t("pickDepartment")}
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} required className={input} data-testid="join-dept">
                <option value="">{t("pickDepartmentEmpty")}</option>
                {team.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <DateSelects
            label={t("startDate")}
            value={hiredOn}
            onChange={setHiredOn}
            testid="join-start"
            text={{ day: t("day"), month: t("month"), year: t("year"), today: t("startToday") }}
            hint={t("startDateHint")}
          />
        </>
      ) : (
        <label className="grid gap-1 text-sm text-(--ink-soft)">
          {t("fullName")}
          <input value={name} onChange={(e) => setName(e.target.value)} required className={input} autoComplete="name" data-testid="join-name" />
        </label>
      )}
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        {t("email")}
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required readOnly={!!fixedEmail} className={`${input} ${fixedEmail ? "bg-(--bg-soft)" : ""}`} autoComplete="email" data-testid="join-email" />
      </label>
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        {t("password", { n: minPassword })}
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required className={input} autoComplete="new-password" data-testid="join-password" />
      </label>
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        {t("confirm")}
        <PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} required className={input} autoComplete="new-password" data-testid="join-confirm" />
      </label>
      {error && <p className="m-0 text-sm text-red-600" role="alert" data-testid="join-error">{errorText(error)}</p>}
      <Button type="submit" disabled={busy} className="mt-1 h-11" data-testid="join-submit">
        {busy ? t("creating") : t("submit")}
      </Button>
    </form>
  );
}
