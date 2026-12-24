"use client";

import { useEffect, useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { clearChatCache } from "@/modules/chat/lib/offline-cache";
import { WORKER_LANGS, WORKER_LANG_COOKIE, tr, type WorkerLang } from "@/modules/daily_worker/i18n";

const MESSAGE = { bad: "qrBad", other: "qrOther", busy: "qrBusy" } as const;

export function WorkerLogin({ initialLang }: { initialLang: WorkerLang }) {
  const [lang, setLang] = useState(initialLang);
  const [token, setToken] = useState<string | null>(null);
  const [problem, setProblem] = useState<keyof typeof MESSAGE | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // อ่านแล้วลบออกจากช่องที่อยู่ — ไม่ค้างในประวัติเครื่อง
    const t = window.location.hash.slice(1);
    if (t) window.history.replaceState(null, "", window.location.pathname);
    setToken((old) => t || old || "");
  }, []);

  const pick = (code: WorkerLang) => {
    setLang(code);
    document.cookie = `${WORKER_LANG_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`;
  };

  // ต้องกดเอง: แอปที่เปิดลิงก์ดูตัวอย่างให้ก่อนจะได้ไม่ทำให้ QR ใช้ไปโดยไม่มีคนเข้า
  const enter = async () => {
    setPending(true);
    try {
      const res = await fetch("/api/auth/worker", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      if (res.ok) {
        clearChatCache(); // มือถือที่เคยใช้บัญชีอื่น — ไม่ให้ข้อความเก่าโผล่
        return window.location.replace("/");
      }
      const code = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
      setProblem(code === "other" || code === "busy" ? code : "bad");
    } catch {
      setProblem("busy");
    }
    setPending(false);
  };

  const shown = token === "" ? "bad" : problem;
  return (
    <>
      <div className="flex gap-1.5" role="group" aria-label={tr(lang, "langLabel")}>
        {WORKER_LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            aria-pressed={l.code === lang}
            onClick={() => pick(l.code)}
            className={`min-h-10 rounded-full border px-3 text-sm ${l.code === lang ? "border-(--brand-navy) bg-(--brand-navy) font-semibold text-white" : "border-(--line) text-(--ink)"}`}
          >
            {l.label}
          </button>
        ))}
      </div>
      <h1 className="m-0 text-xl font-semibold text-(--ink)">{tr(lang, "qrTitle")}</h1>
      {shown && (
        <p role="alert" data-testid="worker-login-problem" className="m-0 text-(--tone-danger)">
          {tr(lang, MESSAGE[shown])}
        </p>
      )}
      {token && problem !== "bad" && (
        <>
          <p className="m-0 text-(--ink-soft)">{tr(lang, "qrHint")}</p>
          <Button type="button" data-testid="worker-login-go" disabled={pending} onClick={enter} className="min-h-12 w-full text-base">
            {tr(lang, "qrEnter")}
          </Button>
        </>
      )}
    </>
  );
}
