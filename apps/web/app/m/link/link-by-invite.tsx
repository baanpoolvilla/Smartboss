"use client";

import { useEffect, useRef, useState } from "react";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

const LIFF_SDK = "https://static.line-scdn.net/liff/edge/2/sdk.js";
/** เก็บรหัสในลิงก์ไว้ระหว่างเด้งไปล็อกอิน LINE แล้วกลับมา — อยู่แค่ในแท็บนี้ */
const TOKEN_KEY = "sb.line-invite";

interface InviteLiff {
  init(config: { liffId: string }): Promise<void>;
  isLoggedIn(): boolean;
  login(options?: { redirectUri?: string }): void;
  logout(): void;
  getIDToken(): string | null;
}

const liffSdk = () => (window as unknown as { liff?: InviteLiff }).liff;

function loadLiffSdk(): Promise<void> {
  if (liffSdk()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = LIFF_SDK;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("load failed"));
    document.head.appendChild(script);
  });
}

/** อ่านรหัสจาก #t= แล้วลบออกจากแถบที่อยู่ทันที */
function takeToken(): string | null {
  const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("t");
  try {
    if (fromLink) {
      sessionStorage.setItem(TOKEN_KEY, fromLink);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    return fromLink ?? sessionStorage.getItem(TOKEN_KEY);
  } catch {
    // เก็บไม่ได้ (โหมดส่วนตัว) — ปล่อยรหัสไว้ในที่อยู่ ไม่งั้นหายตอนเด้งไปล็อกอิน
    return fromLink;
  }
}

type Phase =
  | { kind: "booting" }
  | { kind: "line_login" }
  | { kind: "confirm"; idToken: string }
  | { kind: "stopped"; message: string };

const OPEN_AGAIN = "เปิดลิงก์หรือสแกน QR ที่ได้จากฝ่ายบุคคลอีกครั้ง";
const buttonClass = "h-12 w-full rounded-(--radius) bg-(--app) text-base font-semibold text-white disabled:opacity-60";

export function LinkByInvite({ liffId, lineReady }: { liffId: string; lineReady: boolean }) {
  const tx = useOfficeUiTx();
  const [phase, setPhase] = useState<Phase>({ kind: "booting" });
  const [last4, setLast4] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const token = useRef<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      token.current = takeToken();
      if (!token.current) return setPhase({ kind: "stopped", message: OPEN_AGAIN });
      if (!lineReady || !liffId) return setPhase({ kind: "stopped", message: tx.raw("k398") });
      try {
        await loadLiffSdk();
        const liff = liffSdk()!;
        await liff.init({ liffId });
        if (!liff.isLoggedIn()) return setPhase({ kind: "line_login" });
        const idToken = liff.getIDToken();
        setPhase(
          idToken
            ? { kind: "confirm", idToken }
            : { kind: "stopped", message: tx.raw("k399") },
        );
      } catch {
        setPhase({ kind: "stopped", message: tx.raw("k400") });
      }
    })();
  }, [liffId, lineReady]);

  function lineLogin() {
    const liff = liffSdk();
    if (!liff) return;
    if (liff.isLoggedIn()) liff.logout();
    liff.login({ redirectUri: `${window.location.origin}/m/link` });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (phase.kind !== "confirm") return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/line/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token.current, idToken: phase.idToken, last4 }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      if (response.ok) {
        try {
          sessionStorage.removeItem(TOKEN_KEY);
        } catch {}
        window.location.replace("/m");
        return;
      }
      setLast4("");
      if (data.code === "LINE_TOKEN_INVALID") setPhase({ kind: "line_login" });
      else if (data.code?.startsWith("LINK_")) setPhase({ kind: "stopped", message: data.error ?? OPEN_AGAIN });
      else setError(data.error ?? tx.raw("k401"));
    } catch {
      setError(tx.raw("k370"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col gap-4 p-6 pt-10">
      <h1 className="text-xl font-bold">{tx.raw("k402")}</h1>

      {phase.kind === "booting" && <p className="text-sm text-(--ink-soft)">{tx.raw("k403")}</p>}
      {phase.kind === "stopped" && <p className="text-sm text-(--ink)">{errorText(phase.message)}</p>}

      {phase.kind === "line_login" && (
        <>
          <p className="text-sm text-(--ink-soft)">{tx.raw("k404")}</p>
          <button type="button" onClick={lineLogin} className={buttonClass}>{tx.raw("k405")}</button>
        </>
      )}

      {phase.kind === "confirm" && (
        <>
          <label htmlFor="last4" className="text-sm text-(--ink-soft)">{tx.raw("k406")}</label>
          <input
            id="last4"
            inputMode="numeric"
            autoComplete="off"
            pattern="\d{4}"
            maxLength={4}
            required
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
            className="h-14 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-center text-2xl tracking-[0.5em] text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden"
          />
          {error && <p className="text-sm text-(--danger)">{errorText(error)}</p>}
          <button type="submit" disabled={pending || last4.length !== 4} className={buttonClass}>
            {pending ? tx.raw("k407") : tx.raw("k408")}
          </button>
        </>
      )}
    </form>
  );
}
