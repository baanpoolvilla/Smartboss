"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, MessageCircle, UserX } from "lucide-react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/modules/report_task/components/ui/dialog";
import { FormDateField, thaiDateText } from "@/modules/maintenance/components/form-date-field";
import { FINGER_CONSENT_TEXT } from "../lib/consent";
import { baht } from "../lib/types";
import type { WorkerPanelData } from "../lib/worker-account";
import { enrollFingerAction, quitInfoAction, quitWorkerAction, setWorkerChatAction, workerQrAction, workerQrUsedAction } from "../worker-actions";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { errorText } from "@/lib/error-text";

const btn = "min-h-10 rounded-full border border-(--line) bg-(--bg) px-4 text-sm font-semibold hover:bg-(--bg-soft) disabled:opacity-50";
const primary = "min-h-10 rounded-full bg-(--brand-navy) px-4 text-sm font-semibold text-white disabled:opacity-50";
const FINGERS = [
  ["RIGHT_THUMB", "นิ้วโป้งขวา"],
  ["RIGHT_INDEX", "นิ้วชี้ขวา"],
  ["LEFT_THUMB", "นิ้วโป้งซ้าย"],
  ["LEFT_INDEX", "นิ้วชี้ซ้าย"],
] as const;
const PRINT: Record<string, string> = { ACTIVE: "ใช้ได้แล้ว", PENDING: "รอวางนิ้วที่เครื่อง", EXPIRED: "ยังไม่ได้วางนิ้ว สั่งใหม่ได้", SUSPENDED: "พักใช้", DELETE_PENDING: "กำลังลบออกจากเครื่อง" };

/** ลายนิ้วมือ · แชทด้วย QR · เลิกจ้าง ของคนงานคนเดียว (23/12/2569) */
export function WorkerPanel({ employmentId, name, data, canQuit }: { employmentId: string; name: string; data: WorkerPanelData; canQuit: boolean }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [open, setOpen] = useState<null | "finger" | "qr" | "quit">(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (data.leftOn) {
    const left = [...(data.active ? [tx.raw("k275")] : []), ...(data.employed ? [tx.raw("k276")] : []), ...(data.prints.some((p) => p.status !== "DELETE_PENDING") ? [tx.raw("k277")] : [])];
    // ยังไม่พ้นวันสุดท้ายที่ HR ตั้งไว้ และแจ้งพ้นสภาพแล้ว = ไม่ใช่งานค้าง
    const later = data.closesLater && !data.employed;
    const waiting = data.prints.some((p) => p.status === "DELETE_PENDING");
    return (
      <div data-testid="worker-left" className="flex flex-wrap items-center gap-3 rounded-2xl border border-(--line) bg-(--bg-soft) p-4 text-sm">
        <span className="min-w-0 flex-1 basis-60">
          <b>{tx.raw("k278")}{thaiDateText(data.leftOn, "numeric", tx.en)}</b>
          <span className="block text-(--ink-soft)">
            {later ? tx.raw("k279") : left.length > 0 ? tx("k280", { p0: String(left.join(", ")) }) : waiting ? tx.raw("k281") : tx.raw("k282")}
          </span>
          {error && <span className="block text-(--tone-danger)">{errorText(error)}</span>}
        </span>
        {left.length > 0 && canQuit && (
          <button
            type="button"
            data-testid="worker-quit-retry"
            disabled={pending}
            className={primary}
            onClick={() =>
              // ยังไม่พ้นวันสุดท้าย: เปิดหน้าต่างเดิมให้ยืนยันและใส่เวลาออกของวันนี้ก่อน
              later ? setOpen("quit") :
              start(async () => {
                const r = await quitWorkerAction({ employmentId, lastDay: data.leftOn!, outAt: "", reason: "" });
                setError(!r.ok ? r.error : r.left.length ? tx("k283", { p0: String(r.left.join(", ")) }) : null);
                router.refresh();
              })
            }
          >
            {later ? tx.raw("k284") : tx.raw("k285")}
          </button>
        )}
        <Dialog open={open === "quit"} onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{tx("k286", { p0: String(name) })}</DialogTitle>
            </DialogHeader>
            {open === "quit" && <Quit employmentId={employmentId} setDay={data.leftOn} onDone={() => setOpen(null)} />}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="flex flex-col divide-y divide-(--line) rounded-2xl border border-(--line) bg-(--bg) text-sm">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <Fingerprint className="h-5 w-5 shrink-0 text-(--ink-soft)" />
        <span className="min-w-0 flex-1 basis-56">
          <b>{tx.raw("k287")}</b>
          <span data-testid="worker-prints" className="block text-(--ink-soft)">
            {data.prints.length > 0
              ? data.prints.map((p) => `${p.device}: ${tx.label(PRINT[p.status]) ?? p.status}`).join(" · ")
              : data.devices.length > 0
                ? tx.raw("k288")
                : tx.raw("k289")}
          </span>
        </span>
        {data.devices.length > 0 && (
          <button type="button" data-testid="worker-finger" className={btn} onClick={() => setOpen("finger")}>{tx.raw("k290")}</button>
        )}
      </div>
      {data.managed && (
        <div className="flex flex-wrap items-center gap-3 p-4">
          <MessageCircle className="h-5 w-5 shrink-0 text-(--ink-soft)" />
          <span className="min-w-0 flex-1 basis-56">
            <b>{tx.raw("k291")}</b>
            <span data-testid="worker-chat-state" className="block text-(--ink-soft)">
              {!data.chat ? tx.raw("k292") : data.signedIn ? tx.raw("k293") : tx.raw("k294")}
            </span>
            {error && <span className="block text-(--tone-danger)">{errorText(error)}</span>}
          </span>
          {data.chat && (
            <button type="button" data-testid="worker-qr" className={primary} onClick={() => setOpen("qr")}>{tx.raw("k295")}</button>
          )}
          <button
            type="button"
            data-testid="worker-chat-toggle"
            disabled={pending}
            className={btn}
            onClick={() =>
              start(async () => {
                const r = await setWorkerChatAction(data.userId, !data.chat);
                setError(r.ok ? null : r.error);
                router.refresh();
              })
            }
          >
            {data.chat ? tx.raw("k296") : tx.raw("k297")}
          </button>
        </div>
      )}
      {canQuit && (
        <div className="flex flex-wrap items-center gap-3 p-4">
          <UserX className="h-5 w-5 shrink-0 text-(--ink-soft)" />
          <span className="min-w-0 flex-1 basis-56">
            <b>{tx.raw("k298")}</b>
            <span className="block text-(--ink-soft)">{tx.raw("k299")}</span>
          </span>
          <button type="button" data-testid="worker-quit" className={`${btn} text-(--tone-danger)`} onClick={() => setOpen("quit")}>{tx.raw("k298")}</button>
        </div>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{open === "finger" ? tx("k300", { p0: String(name) }) : open === "qr" ? tx("k301", { p0: String(name) }) : tx("k302", { p0: String(name) })}</DialogTitle>
          </DialogHeader>
          {open === "finger" && <Finger employmentId={employmentId} data={data} />}
          {open === "qr" && <Qr userId={data.userId} />}
          {open === "quit" && <Quit employmentId={employmentId} onDone={() => setOpen(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Finger({ employmentId, data }: { employmentId: string; data: WorkerPanelData }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [device, setDevice] = useState(data.devices[0]?.id ?? "");
  const [finger, setFinger] = useState<string>("RIGHT_THUMB");
  const [consent, setConsent] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (sent) {
    return (
      <p data-testid="worker-finger-sent" className="m-0 text-sm">{tx.raw("k303")}</p>
    );
  }
  return (
    <div className="flex flex-col gap-4 text-sm">
      <label className="flex flex-col gap-1">{tx.raw("k304")}<select value={device} onChange={(e) => setDevice(e.target.value)} className="min-h-11 rounded-xl border border-(--line) bg-(--bg) px-3">
          {data.devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">{tx.raw("k305")}<select value={finger} onChange={(e) => setFinger(e.target.value)} className="min-h-11 rounded-xl border border-(--line) bg-(--bg) px-3">
          {FINGERS.map(([v, l]) => (
            <option key={v} value={v}>
              {tx.label(l)}
            </option>
          ))}
        </select>
      </label>
      {!data.consented && (
        <label className="flex items-start gap-3 rounded-xl border border-(--line) p-3">
          <input data-testid="worker-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-5 w-5 shrink-0" />
          <span>{FINGER_CONSENT_TEXT}</span>
        </label>
      )}
      {error && <p className="m-0 text-(--tone-danger)">{errorText(error)}</p>}
      <button
        type="button"
        data-testid="worker-finger-go"
        disabled={pending || (!data.consented && !consent)}
        className={`${primary} min-h-12`}
        onClick={() =>
          start(async () => {
            const r = await enrollFingerAction({ employmentId, deviceId: device, finger, consent });
            if (!r.ok) return setError(r.error);
            setSent(true);
            router.refresh();
          })
        }
      >{tx.raw("k306")}</button>
    </div>
  );
}

function Qr({ userId }: { userId: string }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [qr, setQr] = useState<{ svg: string; url: string; until: number } | null>(null);
  const [state, setState] = useState<"loading" | "show" | "expired" | "used">("loading");
  const [left, setLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    workerQrAction(userId).then(
      (r) => {
        if (!alive) return;
        if (!r.ok) return setError(r.error);
        // นับจากเวลาที่ได้มา ไม่พึ่งนาฬิกาเครื่องหัวหน้า
        setQr({ svg: r.svg, url: r.url, until: Date.now() + r.minutes * 60_000 });
        setLeft(r.minutes * 60);
        setState("show");
      },
      () => alive && setError(tx.raw("k307")),
    );
    return () => {
      alive = false;
    };
  }, [userId, round]);

  useEffect(() => {
    if (state !== "show" || !qr) return;
    let n = 0;
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((qr.until - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setState("expired");
      else if (++n % 3 === 0) {
        workerQrUsedAction(userId).then(
          (used) => {
            if (!used) return;
            setState("used");
            router.refresh();
          },
          () => undefined,
        );
      }
    }, 1000);
    return () => clearInterval(t);
  }, [state, qr, userId, router]);

  if (error) return <p className="m-0 text-sm text-(--tone-danger)">{errorText(error)}</p>;
  if (state === "used") return <p data-testid="worker-qr-used" className="m-0 text-sm">{tx.raw("k308")}</p>;
  return (
    <div className="flex flex-col items-center gap-3 text-center text-sm">
      {state === "expired" ? (
        <p className="m-0">{tx.raw("k309")}</p>
      ) : (
        qr && (
          <>
            <div data-testid="worker-qr-image" data-url={process.env.NODE_ENV === "production" ? undefined : qr.url} className="w-60 rounded-xl bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <b className="tabular-nums">{tx.raw("k310")}{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}{tx.raw("k95")}</b>
            <p className="m-0 text-(--ink-soft)">{tx.raw("k311")}</p>
          </>
        )
      )}
      {state === "expired" && (
        <button
          type="button"
          className={primary}
          onClick={() => {
            setState("loading");
            setQr(null);
            setRound((r) => r + 1);
          }}
        >{tx.raw("k312")}</button>
      )}
    </div>
  );
}

function Quit({ employmentId, setDay, onDone }: { employmentId: string; setDay?: string; onDone: () => void }) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [info, setInfo] = useState<{ owed: number; inAt: string | null; today: string } | null>(null);
  const [lastDay, setLastDay] = useState("");
  const [outAt, setOutAt] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    quitInfoAction(employmentId).then(
      (r) => {
        if (!alive) return;
        if (!r.ok) return setError(r.error);
        setInfo(r);
        setLastDay(setDay ?? r.today);
      },
      () => alive && setError(tx.raw("k313")),
    );
    return () => {
      alive = false;
    };
  }, [employmentId, setDay]);

  if (!info) return <p className="m-0 text-sm text-(--ink-soft)">{errorText(error) ?? tx.raw("k314")}</p>;
  const needOut = lastDay >= info.today && !!info.inAt;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {info.owed > 0 && (
        <p data-testid="worker-quit-owed" className="m-0 rounded-xl border border-(--tone-warn)/40 bg-(--tone-warn)/10 p-3">
          <b>{tx.raw("k315")}{baht(info.owed)}{tx.raw("k316")}</b>{tx.raw("k317")}</p>
      )}
      {!setDay && (
        <div className="flex flex-col gap-1">{tx.raw("k318")}<FormDateField name="lastDay" value={lastDay} onChange={setLastDay} aboveModal label={tx.raw("k318")} />
        </div>
      )}
      {needOut && (
        <label className="flex flex-col gap-1">{tx.raw("k319")}{info.inAt}{tx.raw("k320")}<input data-testid="worker-quit-out" type="time" value={outAt} onChange={(e) => setOutAt(e.target.value)} className="min-h-11 rounded-xl border border-(--line) bg-(--bg) px-3" />
        </label>
      )}
      {!setDay && (
        <label className="flex flex-col gap-1">{tx.raw("k321")}<input value={reason} maxLength={400} onChange={(e) => setReason(e.target.value)} className="min-h-11 rounded-xl border border-(--line) bg-(--bg) px-3" />
        </label>
      )}
      <p className="m-0 text-(--ink-soft)">{tx.raw("k322")}</p>
      {error && (
        <p role="alert" data-testid="worker-quit-error" className="m-0 text-(--tone-danger)">
          {errorText(error)}
        </p>
      )}
      <button
        type="button"
        data-testid="worker-quit-go"
        disabled={pending || !lastDay || (needOut && !outAt)}
        className="min-h-12 rounded-full bg-(--tone-danger) px-4 font-semibold text-white disabled:opacity-50"
        onClick={() =>
          start(async () => {
            const r = await quitWorkerAction({ employmentId, lastDay, outAt, reason });
            if (!r.ok) return setError(r.error);
            onDone();
            router.refresh();
          })
        }
      >
        {pending ? tx.raw("k323") : setDay ? tx.raw("k324") : tx.raw("k325")}
      </button>
    </div>
  );
}
