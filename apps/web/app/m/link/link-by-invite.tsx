"use client";

import { useEffect, useRef, useState } from "react";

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
      if (!lineReady || !liffId) return setPhase({ kind: "stopped", message: "ยังไม่ได้เปิดใช้การเข้าสู่ระบบผ่าน LINE แจ้งผู้ดูแลระบบ" });
      try {
        await loadLiffSdk();
        const liff = liffSdk()!;
        await liff.init({ liffId });
        if (!liff.isLoggedIn()) return setPhase({ kind: "line_login" });
        const idToken = liff.getIDToken();
        setPhase(
          idToken
            ? { kind: "confirm", idToken }
            : { kind: "stopped", message: "ขอข้อมูลยืนยันตัวตนจาก LINE ไม่ได้ — แจ้งผู้ดูแลระบบว่า Mini App ยังไม่ได้เปิดสิทธิ์ openid" },
        );
      } catch {
        setPhase({ kind: "stopped", message: "เปิด LINE ไม่สำเร็จ ลองเปิดลิงก์นี้ในแอป LINE อีกครั้ง" });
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
      else setError(data.error ?? "ผูกบัญชีไม่สำเร็จ");
    } catch {
      setError("เชื่อมต่อไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองใหม่");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col gap-4 p-6 pt-10">
      <h1 className="text-xl font-bold">ผูกบัญชี LINE</h1>

      {phase.kind === "booting" && <p className="text-sm text-(--ink-soft)">กำลังเปิด…</p>}
      {phase.kind === "stopped" && <p className="text-sm text-(--ink)">{phase.message}</p>}

      {phase.kind === "line_login" && (
        <>
          <p className="text-sm text-(--ink-soft)">เข้าสู่ระบบ LINE ของคุณก่อน แล้วกรอกเลขท้ายเบอร์โทร</p>
          <button type="button" onClick={lineLogin} className={buttonClass}>
            เข้าสู่ระบบด้วย LINE
          </button>
        </>
      )}

      {phase.kind === "confirm" && (
        <>
          <label htmlFor="last4" className="text-sm text-(--ink-soft)">
            กรอกเลข 4 ตัวท้ายของเบอร์โทรที่แจ้งไว้กับบริษัท
          </label>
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
          {error && <p className="text-sm text-(--danger)">{error}</p>}
          <button type="submit" disabled={pending || last4.length !== 4} className={buttonClass}>
            {pending ? "กำลังตรวจสอบ…" : "ผูกบัญชี"}
          </button>
        </>
      )}
    </form>
  );
}
