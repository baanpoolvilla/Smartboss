"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { PasswordInput } from "@/components/password-input";

const input = "flex h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";

/** ตั้งชื่อ + รหัสผ่าน แล้วเข้าระบบทันที (คำเชิญทางอีเมล = อีเมลล็อกไว้) */
export function JoinForm({ token, fixedEmail, minPassword }: { token: string; fixedEmail: string | null; minPassword: number }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(fixedEmail ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < minPassword) return setError(`รหัสผ่านต้องยาวอย่างน้อย ${minPassword} ตัว`);
    if (password !== confirm) return setError("รหัสผ่านสองช่องไม่ตรงกัน");
    setBusy(true);
    const res = await fetch("/api/auth/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, name, email, password }) });
    const body = (await res.json().catch(() => ({}))) as { next?: string; error?: string };
    if (!res.ok) {
      setBusy(false);
      return setError(body.error ?? "สมัครไม่สำเร็จ ลองใหม่อีกครั้ง");
    }
    window.location.href = body.next ?? "/";
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-testid="join-form">
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        ชื่อ-นามสกุล
        <input value={name} onChange={(e) => setName(e.target.value)} required className={input} autoComplete="name" data-testid="join-name" />
      </label>
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        อีเมล (ใช้เข้าสู่ระบบ)
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required readOnly={!!fixedEmail} className={`${input} ${fixedEmail ? "bg-(--bg-soft)" : ""}`} autoComplete="email" data-testid="join-email" />
      </label>
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        ตั้งรหัสผ่าน (อย่างน้อย {minPassword} ตัว)
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required className={input} autoComplete="new-password" data-testid="join-password" />
      </label>
      <label className="grid gap-1 text-sm text-(--ink-soft)">
        ยืนยันรหัสผ่าน
        <PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} required className={input} autoComplete="new-password" data-testid="join-confirm" />
      </label>
      {error && <p className="m-0 text-sm text-red-600" data-testid="join-error">{error}</p>}
      <Button type="submit" disabled={busy} className="mt-1 h-11" data-testid="join-submit">
        {busy ? "กำลังสร้างบัญชี…" : "เข้าร่วมบริษัท"}
      </Button>
    </form>
  );
}
