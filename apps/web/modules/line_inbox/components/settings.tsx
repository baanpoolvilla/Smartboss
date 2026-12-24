"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";

import { api, json, type ListData } from "./api";
import { fieldClass } from "./line-inbox";

export function InboxSettings({ list, onChanged }: { list: ListData; onChanged: () => void }) {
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
      {error && <p className="text-(--danger)">{error}</p>}
      <section className="space-y-2">
        <h3 className="font-semibold">เชื่อมกลุ่ม LINE</h3>
        <p className="text-(--ink-soft)">
          เชิญบัญชี LINE ของ SmartBoss เข้ากลุ่ม สร้างรหัส แล้วพิมพ์รหัสลงในกลุ่มนั้น รหัสใช้ได้ครั้งเดียวภายใน 30 นาที กลุ่มหนึ่งมีบัญชีทางการของ LINE ได้บัญชีเดียว
          ถ้ากลุ่มมีบัญชีทางการอื่นอยู่แล้วต้องเอาออกก่อน
        </p>
        <input className={fieldClass} value={partner} maxLength={200} onChange={(e) => setPartner(e.target.value)} placeholder="ชื่อพาร์ทเนอร์ (ไม่ใส่ก็ได้)" aria-label="ชื่อพาร์ทเนอร์" />
        <Button size="sm" onClick={async () => setCode(await post<{ code: string; expiresAt: string }>({ action: "code", partnerName: partner }))}>
          สร้างรหัสเชื่อมกลุ่ม
        </Button>
        {code && (
          <p className="rounded-lg border border-(--line) bg-(--bg-soft) p-3">
            <span className="block font-mono text-xl select-all">{code.code}</span>
            <span className="text-(--ink-soft)">พิมพ์ในกลุ่มก่อน {new Date(code.expiresAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} น.</span>
          </p>
        )}
      </section>

      <section className="space-y-2 border-t border-(--line) pt-3">
        <h3 className="font-semibold">ข้อความสำเร็จรูป</h3>
        {list.quick.map((x) => (
          <div key={x.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{x.title}</p>
              <p className="whitespace-pre-wrap break-words text-(--ink-soft)">{x.text}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void post({ action: "quickDelete", id: x.id })}>
              ลบ
            </Button>
          </div>
        ))}
        <input className={fieldClass} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="ชื่อเรียก เช่น รับเรื่องแล้ว" aria-label="ชื่อเรียก" />
        <textarea className={`${fieldClass} h-20 py-2`} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="ข้อความ" aria-label="ข้อความ" />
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
        >
          เพิ่มข้อความสำเร็จรูป
        </Button>
      </section>

      <p className="border-t border-(--line) pt-3 text-(--ink-soft)">
        เดือนนี้ใช้โควตาข้อความ LINE ไปแล้ว {list.usage.used} จากเพดาน {list.usage.limit} ข้อความ
      </p>
    </div>
  );
}
