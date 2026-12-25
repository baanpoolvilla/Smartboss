"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";

import { api, json, type ListData } from "./api";
import { fieldClass } from "./line-inbox";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

export function InboxSettings({ list, onChanged }: { list: ListData; onChanged: () => void }) {
  const tx = useOfficeUiTx();
  const [partner, setPartner] = useState("");
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  async function post<T>(data: object): Promise<T | null> {
    setError("");
    try {
      const result = await api<T>("/api/line-inbox/settings", json("POST", data));
      onChanged();
      return result;
    } catch (err) {
      setError((err as Error).message);
      return null;
    }
  }

  return (
    <div className="space-y-4 text-sm text-(--ink)">
      {error && <p className="text-(--danger)">{errorText(error)}</p>}
      <section className="space-y-2">
        <h3 className="font-semibold">{tx.raw("k630")}</h3>
        <p className="text-(--ink-soft)">{tx.raw("k631")}</p>
        <input className={fieldClass} value={partner} maxLength={200} onChange={(e) => setPartner(e.target.value)} placeholder={tx.raw("k632")} aria-label={tx.raw("k619")} />
        <Button size="sm" onClick={async () => setCode(await post<{ code: string; expiresAt: string }>({ action: "code", partnerName: partner }))}>{tx.raw("k633")}</Button>
        {code && (
          <p className="rounded-lg border border-(--line) bg-(--bg-soft) p-3">
            <span className="block font-mono text-xl select-all">{code.code}</span>
            <span className="text-(--ink-soft)">{tx.raw("k634")}{new Date(code.expiresAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}{tx.raw("k488")}</span>
          </p>
        )}
      </section>

      <section className="space-y-2 border-t border-(--line) pt-3">
        <h3 className="font-semibold">{tx.raw("k592")}</h3>
        {list.quick.map((x) => (
          <div key={x.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{x.title}</p>
              <p className="whitespace-pre-wrap break-words text-(--ink-soft)">{x.text}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void post({ action: "quickDelete", id: x.id })}>{tx.raw("k635")}</Button>
          </div>
        ))}
        <input className={fieldClass} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k636")} aria-label={tx.raw("k637")} />
        <textarea className={`${fieldClass} h-20 py-2`} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder={tx.raw("k597")} aria-label={tx.raw("k597")} />
        <Button
          variant="outline"
          size="sm"
          disabled={!title.trim() || !text.trim()}
          onClick={async () => {
            if (await post({ action: "quickAdd", title, text })) {
              setTitle("");
              setText("");
            }
          }}
        >{tx.raw("k638")}</Button>
      </section>

      <p className="border-t border-(--line) pt-3 text-(--ink-soft)">{tx.raw("k639")}{list.usage.used}{tx.raw("k640")}{list.usage.limit}{tx.raw("k641")}</p>
    </div>
  );
}
