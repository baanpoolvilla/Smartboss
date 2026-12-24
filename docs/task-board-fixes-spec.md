# SmartBoss — สเปกงานแก้ไขหน้า Task (report_task)

> เอกสารนี้เขียนเพื่อส่งให้ **Claude Code ใน VS Code** ทำต่อ
> อ่านทั้งไฟล์ก่อนเริ่มลงมือ แล้วทำทีละข้อตามลำดับที่แนะนำท้ายเอกสาร
> ทุกการแก้ต้องผ่าน `pnpm typecheck` และ `pnpm lint` (ระดับ repo) ก่อนถือว่าเสร็จ

วันที่สรุป: 2026-09-04
โมดูลที่เกี่ยว: `apps/web/modules/report_task` (หน้า Task / Kanban ในเว็บหลัก)

---

## 0. บริบทสถาปัตยกรรม (อ่านก่อน จะได้ไม่แก้ผิดที่)

**Stack:** Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4, state = Zustand, DB = PostgreSQL ผ่าน Prisma (`@smartboss/database`)

**โมเดลข้อมูลของโมดูลนี้ (สำคัญมาก):**
ทั้งโมดูลทำงานแบบ "อ่านทั้งก้อน / เขียนทั้งก้อน" + optimistic concurrency (`version`) แต่มีกลไก sync **สองตัว** ที่ความสามารถต่างกัน:

| กลไก | ใช้กับ | เจอ conflict (409) แล้วทำอะไร | มี realtime poll ไหม |
|---|---|---|---|
| `ServerStoreSync` (ตัวเก่ง) | report-feed, notifications, meetings, leaves, todos, ฯลฯ | **ดึงล่าสุด → 3-way merge ต่อ id → retry** ไม่มี popup ไม่มีข้อมูลหาย | **มี** (poll เทียบ `X-Data-Version`) |
| `TaskSync` (ตัวอ่อน) | **Task เท่านั้น** | เด้ง toast แล้ว **reload ทับของที่เพิ่งแก้ทิ้ง** | **ไม่มี** |

ไฟล์ที่เกี่ยวกับ sync:
- `apps/web/modules/report_task/components/shared/task-sync.tsx` — TaskSync (ตัวที่ต้องยกเครื่อง)
- `apps/web/modules/report_task/components/shared/server-store-sync.tsx` — ตัวอย่างที่ทำถูกแล้ว (ใช้เป็นต้นแบบ)
- `apps/web/modules/report_task/components/shared/store-merge.ts` — `mergeThreeWay()` merge array ที่มี `id` ได้ในตัว (ใช้ซ้ำได้เลย ไม่ต้องเขียนใหม่)
- ฝั่ง server: `apps/web/app/api/report-task/tasks/route.ts` + `apps/web/modules/report_task/lib/db/task-repo.ts` (รองรับ optimistic version + คืน `codes` อยู่แล้ว **ไม่ต้องแก้**)

**หมายเหตุ identity:** ทั้งโมดูลใช้ `viewingAsUserId` (จาก `useIdentityStore`) เป็น "ตัวตนที่กำลังทำงาน" — โค้ดเดิมทั้งหมดยึดค่านี้ ให้ใช้ค่านี้ต่อเพื่อความสอดคล้อง (ดูข้อควรระวังเรื่อง "view as" ในหัวข้อ 4)

---

## สรุปงานทั้งหมด

> **อัปเดตสถานะ (ตรวจจาก git):** ข้อ 1, 2, 3, 5 ถูก implement และ merge แล้ว — commit `04f2a3f` "ยกเครื่อง TaskSync merge+poll, จำกัด sticker เฉพาะเจ้าของ, แก้เลย์เอาต์มือถือ" (PR #46) โค้ดปัจจุบันมี version-only endpoint `/api/report-task/tasks/version` (R1) และ flag `ENABLE_TASK_POLL` (R10) แล้ว
> **เลขบรรทัดในเอกสารนี้จึงอาจขยับ** — ให้ค้นด้วยชื่อฟังก์ชัน/ข้อความแทนการอิงเลขบรรทัด
> **งานที่ยังค้าง:** ข้อ 6 (แนบไฟล์ Android) + ข้อ A–F ("ปัญหาแฝงข้ามแพลตฟอร์ม" ด้านล่าง) — ส่วนข้อ 1–5 เหลือแค่รันเช็กลิสต์ทดสอบยืนยัน

| # | หัวข้อ | สถานะปัจจุบัน | ขอบเขตงาน | ความยาก |
|---|---|---|---|---|
| 1 | แก้ Task พร้อมกันแล้วข้อมูลหาย | บั๊ก — TaskSync reload ทับ | ยกเครื่อง `task-sync.tsx` ให้ merge | กลาง |
| 2 | Real-time update (ไม่ต้อง F5) | บั๊ก — Task ไม่มี poll | เพิ่ม poll ใน `task-sync.tsx` (รวมกับข้อ 1) | รวมกับ #1 |
| 3 | กล่องขาว/ช่องวันที่เพี้ยนบนมือถือ | บั๊ก layout ช่องเวลา | แก้ layout ใน `new-task-dialog.tsx` | เล็ก |
| 4 | เหตุผล + ประวัติการเปลี่ยนกำหนดส่ง | ✅ **มีครบแล้ว** | ตรวจ/ปรับ UX เท่านั้น | เล็ก/ไม่มี |
| 5 | Sticker เฉพาะ CEO ส่งได้ | ยังไม่จำกัด (ใครก็ส่งได้) | เพิ่ม gate `isOwner` 3 จุด | เล็ก |
| 6 | แนบรูป/คลิป/ไฟล์บน Android (สไตล์ ChatGPT) | Android เด้งไป Files เลือกรูปจาก Gallery/กล้องตรง ๆ ไม่ได้ | ทำเมนูแนบ (คลังภาพ/กล้อง/ไฟล์) ใช้ร่วมทุกจุด | กลาง |

---

## ข้อ 1 + 2 — แก้ไขพร้อมกัน + Real-time Update (ยกเครื่อง TaskSync)

### ปัญหา
1. สองคนแก้งานพร้อมกัน → คนที่เซฟทีหลังได้ 409 → TaskSync แสดง toast *"มีคนอื่นแก้ไขงานพร้อมกัน... การเปลี่ยนแปลงล่าสุดของคุณอาจไม่ถูกบันทึก"* แล้ว **reload ทับการแก้ที่เพิ่งทำทิ้งไปเลย** (ข้อมูลหาย)
2. ระหว่างที่นั่งดูเฉย ๆ ถ้าเพื่อนแก้งาน เราจะ **ไม่เห็นจนกว่าจะ F5** เพราะ TaskSync ไม่มี poll (มีแต่ `sweep` ทุก 60 วิ ซึ่งไว้เช็คงานเลยกำหนด ไม่ได้ sync เนื้องาน)

### ต้นเหตุ
`task-sync.tsx` ไม่ได้ใช้กลไก merge + poll เหมือน `ServerStoreSync` ทั้งที่โครงสร้างข้อมูล Task เป็น `Task[]` ที่มี `id` — ใช้ `mergeThreeWay()` ได้ทันที (ดู `isIdArray` ใน `store-merge.ts`)

### แนวทางแก้
ยก `task-sync.tsx` มาใช้โมเดลเดียวกับ `server-store-sync.tsx` โดยคงพฤติกรรมเดิมที่ดีอยู่แล้วไว้ (keepalive flush ตอนปิดแท็บ, sweep, การ merge `codes`)

สิ่งที่ต้องเพิ่ม/แก้ใน `task-sync.tsx`:

1. **เพิ่ม refs ใหม่**
   - `baseRef = useRef<Task[] | null>(null)` — สแนปช็อตที่ server ยืนยันล่าสุด = "บรรพบุรุษร่วม" (common ancestor) สำหรับ 3-way merge
   - `applyingRemoteRef = useRef(false)` — กันไม่ให้ state ที่เพิ่งดึงมาจาก server ถูกตีความว่าเป็น local edit แล้วเขียนกลับเป็น loop

2. **helper สำหรับ apply state จาก server แบบมี guard**
```ts
function applyRemoteTasks(tasks: Task[]) {
  applyingRemoteRef.current = true;
  try {
    useTaskStore.setState({ tasks });
  } finally {
    applyingRemoteRef.current = false;
  }
}
```
   ⚠️ ต้องเปลี่ยน **ทุกจุดที่เขียน tasks จาก server** (การโหลดครั้งแรก, `reloadFromServer`, การ merge, การ poll) ให้เรียก `applyRemoteTasks(...)` แทน `useTaskStore.setState({ tasks })` ตรง ๆ — ไม่งั้น poll จะเด้ง write กลับไปมา
   หมายเหตุ: การ merge `codes` (ที่ setState หลังเซฟสำเร็จ) ก็ควรอยู่ใน guard เดียวกัน เพราะเป็นข้อมูลจาก server เช่นกัน

3. **ทุกจุดที่ตั้ง `versionRef` จาก server ให้ตั้ง `baseRef` คู่กันเสมอ** (load, reload, poll, หลัง merge) — base ต้องเป็นสำเนา `tasks` ชุดที่ตรงกับ version นั้น

4. **แก้ `flush()` ให้ทำ merge-retry แทน reload ทับ** — เอาแนวทางจาก `server-store-sync.tsx` มาปรับ:
```ts
async function flush(snapshot: Task[] | null, isUnload = false) {
  if (!snapshot) return;
  pendingRef.current = null;

  // ── ตอนปิดแท็บ: ยิงทีเดียวแบบ keepalive เหมือนเดิม (ห้าม merge/retry) ──
  if (isUnload) {
    try {
      await fetch("/api/report-task/tasks", {
        method: "POST", // keepalive ส่งได้แต่ POST
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks: snapshot, expectedVersion: versionRef.current }),
        keepalive: true,
      });
    } catch { /* best effort */ }
    return;
  }

  let mine = snapshot;
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response;
    try {
      res = await fetch("/api/report-task/tasks", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks: mine, expectedVersion: versionRef.current }),
      });
    } catch {
      toast.error("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ การเปลี่ยนแปลงอาจหายไปเมื่อรีเฟรช", { id: "tasksync-network-error" });
      await reloadFromServer();
      return;
    }

    // ── ชนกับคนอื่น: ดึงล่าสุด → merge ของเราทับ per-id → retry (ไม่มี popup) ──
    if (res.status === 409) {
      const latestRes = await fetch("/api/report-task/tasks");
      const latest = (await latestRes.json()) as Task[];
      const latestVersion = Number(latestRes.headers.get("X-Data-Version")) || null;
      const merged = mergeThreeWay(baseRef.current, mine, latest) as Task[];
      applyRemoteTasks(merged);         // ให้ UI เห็นผล merge ทันที
      versionRef.current = latestVersion;
      baseRef.current = latest;         // ของ server ตอนที่เรา merge
      mine = merged;
      continue;                         // retry PUT ด้วยข้อมูลที่ merge แล้ว + version ใหม่
    }

    if (!res.ok) {
      toast.error("บันทึกข้อมูลไม่สำเร็จ กำลังโหลดข้อมูลล่าสุดกลับมา", { id: "tasksync-save-error" });
      await reloadFromServer();
      return;
    }

    // ── สำเร็จ: อัปเดต version + base + merge codes ของงานที่เพิ่งสร้าง ──
    const data = (await res.json().catch(() => null)) as { version?: number; codes?: Record<string, string> } | null;
    if (typeof data?.version === "number") versionRef.current = data.version;
    // merge codes (คงตรรกะเดิม แต่ห่อด้วย applyRemoteTasks / อัปเดต mine ให้ตรง)
    if (data?.codes) {
      const codes = data.codes;
      const current = useTaskStore.getState().tasks;
      let changed = false;
      const next = current.map((t) => (codes[t.id] && t.code !== codes[t.id] ? (changed = true, { ...t, code: codes[t.id] }) : t));
      if (changed) { applyRemoteTasks(next); mine = next; }
    }
    baseRef.current = mine;             // สแนปช็อตนี้กลายเป็น "ความจริงของ server" แล้ว
    return;
  }

  // merge แพ้ทุกรอบ (แทบเป็นไปไม่ได้) — reload กันเหนียว
  await reloadFromServer();
}
```
   > หมายเหตุ: โค้ดด้านบนเป็น **โครง** ให้ยึดสไตล์เดิมของไฟล์ (comment ภาษาอังกฤษ, การจัดการ error) ปรับ type/ตัวแปรให้ตรงของจริง — อย่าลอกทั้งดุ้นโดยไม่เช็คชื่อฟังก์ชัน

5. **`reloadFromServer` ต้องตั้ง `baseRef` ด้วย และใช้ `applyRemoteTasks`**
```ts
async function reloadFromServer() {
  try {
    const res = await fetch("/api/report-task/tasks");
    const tasks = (await res.json()) as Task[];
    versionRef.current = Number(res.headers.get("X-Data-Version")) || null;
    if (!cancelled && Array.isArray(tasks)) {
      applyRemoteTasks(tasks);
      baseRef.current = tasks;
    }
  } catch { /* offline — คงของในหน่วยความจำ */ }
}
```
   (การโหลดครั้งแรกในบล็อก `.then((tasks) => ...)` ก็ต้องตั้ง `baseRef.current = tasks` และใช้ `applyRemoteTasks` เช่นกัน)

6. **subscribe listener: ข้ามถ้าเป็น remote-originated**
```ts
const unsub = useTaskStore.subscribe((state, prev) => {
  if (!loadedRef.current || state.tasks === prev.tasks) return;
  if (applyingRemoteRef.current) return; // ⭐ ของจาก server ไม่ใช่ user edit
  if (timerRef.current) clearTimeout(timerRef.current);
  pendingRef.current = state.tasks;
  timerRef.current = setTimeout(flushPending, 0);
});
```

7. **เพิ่ม poll ดึงงานของคนอื่นมาแสดงเอง (ข้อ 2)** — วางคู่กับ `sweepTimer`:
```ts
const TASK_POLL_MS = 5000; // Task เป็น store ที่คนชนกันบ่อย → poll ถี่แบบ report-feed
const pollTimer = setInterval(() => {
  if (!loadedRef.current) return;
  if (pendingRef.current || timerRef.current) return;               // มี edit ค้าง — อย่าไปดึงทับงานเขา
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  void (async () => {
    try {
      const res = await fetch("/api/report-task/tasks");
      const version = Number(res.headers.get("X-Data-Version")) || null;
      if (version === versionRef.current) return;                    // ไม่มีอะไรใหม่
      if (pendingRef.current || timerRef.current) return;            // ผู้ใช้เพิ่งเริ่มแก้ระหว่างรอ
      const tasks = (await res.json()) as Task[];
      if (cancelled || !Array.isArray(tasks)) return;
      versionRef.current = version;
      applyRemoteTasks(tasks);
      baseRef.current = tasks;
    } catch { /* transient — รอบหน้าลองใหม่ */ }
  })();
}, TASK_POLL_MS);
```
   อย่าลืม `clearInterval(pollTimer)` ในฟังก์ชัน cleanup (return ของ useEffect)

8. **import ที่ต้องเพิ่ม** ไว้บนไฟล์:
```ts
import { mergeThreeWay } from "./store-merge";
```

### Edge cases ที่ต้องคิด
- **สองคน react/แก้งานคนละใบ** → คนละ `id` → merge เก็บของทั้งคู่ ✅
- **สองคน react งานใบเดียวกันพร้อมกัน** → `mergeThreeWay` recurse เข้าไปที่ task นั้น แล้ว `reactions` (array มี `id`) ก็ merge เก็บทั้งสอง reaction ✅
- **เซฟกันเป็น loop:** ต้องพึ่ง `applyingRemoteRef` guard ให้ครบทุกจุด — ถ้าลืมจุดใดจุดหนึ่งจะเกิด PUT เด้งไปมา
- **คะแนน sticker ซ้ำ:** server dedup ด้วย reaction id อยู่แล้ว (`task-repo.ts` → `recordStickerEvents`) การ merge ไม่ทำให้บันทึกซ้ำ
- **payload ใหญ่:** normal save ต้องไม่ใช้ keepalive (Chromium cap ~64KB) — คงตรรกะเดิมไว้ (keepalive เฉพาะตอน unload)

### วิธีทดสอบ
1. เปิด 2 เบราว์เซอร์/แท็บ (คนละ user ถ้าทำได้) เข้าหน้า Tasks บอร์ดเดียวกัน
2. **ทดสอบ merge:** ทั้งสองแก้ **งานคนละใบ** เกือบพร้อมกัน → ต้องได้ครบทั้งสองงาน ไม่มี toast แดง ไม่มีใครหาย
3. **ทดสอบ realtime:** แท็บ A แก้สถานะงาน แล้วอย่าแตะแท็บ B → ภายใน ~5 วิ แท็บ B ต้องเห็นการเปลี่ยนแปลงเองโดยไม่ต้อง F5
4. **ทดสอบชนใบเดียวกัน:** ทั้งสองแก้ฟิลด์คนละอันของงานใบเดียวกัน → ควร merge ได้ทั้งคู่ (หรืออย่างน้อยไม่มีใครหายแบบเงียบ)
5. ปิดแท็บทันทีหลังแก้ → การแก้ยังถูกบันทึก (keepalive flush)

---

## ข้อ 3 — กล่องขาว / ช่องวันที่เพี้ยนบนมือถือ

### ปัญหา (จากภาพผู้ใช้)
ในฟอร์มสร้างงาน แถว "กำหนดส่ง" มีกล่องขาวเปล่าโผล่ข้าง ๆ ช่องวันที่ และบนบางมือถือช่องวันที่ "กำหนดส่ง" ถูกบีบเล็กกว่าช่อง "วันเริ่มต้น"

### ต้นเหตุ
ไฟล์: `apps/web/modules/report_task/components/kanban/new-task-dialog.tsx` (ประมาณบรรทัด 1046–1064)
```tsx
<div className="flex gap-1.5">
  <DatePickerField value={dueDate} minDate={startDate || todayIso()} onChange={setDueDate} className="flex-1" />
  <Input
    type="time"
    value={dueTime}
    onChange={(e) => setDueTime(e.target.value)}
    className="w-[110px] shrink-0"
    aria-label="เวลากำหนดส่ง (ไม่บังคับ)"
    ...
  />
</div>
```
- กล่องขาว = `<input type="time">` (ช่อง `dueTime` ซึ่งเป็น optional) → **บน iOS/Safari ช่อง time ที่ยังว่างจะเรนเดอร์เป็นกล่องขาวเปล่า ไม่มีข้อความ** ต่างจากบนเดสก์ท็อป → ดูเหมือนช่องเสีย
- `w-[110px]` (คงที่) + `flex-1` (วันที่) → บนจอแคบช่องวันที่ถูกบีบ ส่วน "วันเริ่มต้น" เต็มแถวเลยดูใหญ่กว่า
- ช่องเวลาไม่มี label มองเห็นข้าง ๆ → ผู้ใช้ไม่รู้ว่าคืออะไร

> `DatePickerField` เอง (custom button + popover, ดู `components/shared/date-picker-field.tsx`) เรนเดอร์เหมือนกันทุกเครื่องอยู่แล้ว — ไม่ต้องแก้

### แนวทางแก้ (เลือกทางใดทางหนึ่ง — แนะนำ A)

**ทาง A (แนะนำ): ซ่อนช่องเวลาไว้หลังปุ่ม "+ ใส่เวลา"**
งานส่วนใหญ่ไม่ได้กำหนดเวลา การซ่อนทำให้กล่องขาวปริศนาหายไปและช่องวันที่ได้ความกว้างเต็ม
- เพิ่ม state เช่น `const [showDueTime, setShowDueTime] = useState(false)` (หรือ derive จาก `!!dueTime` เพื่อให้กรณีแก้งานที่มีเวลาอยู่แล้วเปิดค้างไว้)
- ถ้า `showDueTime` = false → แสดงเฉพาะ `DatePickerField` (เต็มความกว้าง) + ปุ่มลิงก์เล็ก ๆ "+ ใส่เวลา"
- ถ้า true → แสดงช่อง time (มี label "เวลา") + ปุ่ม "ล้างเวลา" ที่ล้างค่าและซ่อนกลับ
- ตอน submit: คง `...(dueTime ? { dueTime } : {})` ไว้เหมือนเดิม

**ทาง B: ให้เห็นช่องเวลาตลอด แต่จัด layout ใหม่ให้ไม่พัง**
- บนมือถือให้ช่องเวลา **ตกลงบรรทัดล่างเต็มความกว้าง** แทนเบียดข้างวันที่ เช่นเปลี่ยน `<div className="flex gap-1.5">` เป็น `<div className="flex flex-col sm:flex-row gap-1.5">` และช่อง time เป็น `className="w-full sm:w-[120px] shrink-0"`
- เพิ่ม label "เวลา (ไม่บังคับ)" เหนือช่อง time ให้ชัด

### สิ่งที่ต้องตรวจเพิ่ม (consistency)
เช็คว่ามีแพทเทิร์น `<input type="time">` แบบเดียวกันในที่อื่นที่อาจเจอกล่องขาวบนมือถือเหมือนกันไหม แล้วปรับให้สอดคล้อง:
- `apps/web/modules/report_task/components/calendar/add-todo-dialog.tsx` (แถวเวลาประชุม)
- `apps/web/modules/report_task/components/kanban/task-detail-sheet.tsx` (ถ้ามีช่องแก้เวลากำหนดส่ง)
- `apps/web/modules/report_task/components/calendar/add-calendar-dialog.tsx`

> ถ้าเวลาจำกัด: แก้เฉพาะ `new-task-dialog.tsx` ตามภาพก่อน แล้ว note ที่เหลือไว้

### วิธีทดสอบ
- เปิดฟอร์มสร้างงานบนมือถือจริง (หรือ DevTools responsive iPhone) → ต้องไม่มีกล่องขาวปริศนา และช่อง "วันเริ่มต้น" กับ "กำหนดส่ง" กว้างพอ ๆ กัน อ่านวันที่ออกครบ
- เทียบกับเดสก์ท็อป → หน้าตาสอดคล้องกัน
- ทดสอบทั้งเคสไม่ใส่เวลา และใส่เวลา → บันทึกถูกต้อง

---

## ข้อ 4 — เหตุผล + ประวัติการเปลี่ยนกำหนดส่ง ✅ (มีอยู่แล้ว)

ตรวจสอบแล้ว **ฟีเจอร์นี้ทำครบแล้ว** — น่าจะแค่ต้องยืนยัน/ปรับ UX ไม่ต้องเขียนใหม่:

- ช่อง "กำหนดส่ง" ใน `task-detail-sheet.tsx` เป็นแบบอ่านอย่างเดียว (บรรทัด ~773–776 แสดง `formatDate(task.dueDate)`) เปลี่ยนวันได้ผ่านฟอร์ม revise ที่ **บังคับใส่เหตุผล**: ปุ่มบันทึก `disabled={!newDate || !reason.trim()}` (บรรทัด ~1070)
- เรียก `reviseDueDate(taskId, newDate, reason, revisedBy)` ใน `store/task-store.ts` ซึ่งบันทึกเป็น `RevisionEntry`: `{ revisionNumber, previousDate, newDate, reason, revisedBy, revisedAt }` ต่อท้าย `task.revisions[]`
- มีส่วนแสดง **"ประวัติการแก้ไขกำหนดส่ง"** ในหน้ารายละเอียดงาน (บรรทัด ~1020–1030) ไล่ `task.revisions` พร้อมเหตุผลและชื่อผู้แก้
- มีตัวแปรย่อยครบ: per-assignee (`reviseAssigneeDueDate`), bulk (`reviseAllAssigneeDueDates`), และ reject-review (`rejectReview`) ก็ลง revision เดียวกัน

**สิ่งที่ให้ทำ:** เปิดหน้ารายละเอียดงานจริง ทดสอบเปลี่ยนกำหนดส่ง 1 ครั้ง → ยืนยันว่า (ก) บังคับเหตุผลจริง (ข) ประวัติขึ้นครบ ถ้า UX หายาก/มองไม่เห็น ค่อยปรับตำแหน่งให้เด่นขึ้น **ไม่ต้องสร้างกลไกใหม่**

---

## ข้อ 5 — จำกัดการส่ง Sticker เฉพาะ CEO

### ปัญหา
ตอนนี้ **ใครก็ส่งสติกเกอร์ได้** — เรียก `addReaction(...)` ตรง ๆ โดยไม่เช็คสิทธิ์ครบ:
- การ์ด + หน้ารายละเอียด: จำกัดแค่สติกเกอร์ `"angry"` ให้ `canManage` (หัวหน้าแผนก + เจ้าของ) ส่วนสติกเกอร์อื่น ๆ **เปิดให้ทุกคน**
- escalations panel: ปุ่มส่งจำกัดที่ `canManage` (ยังไม่ใช่ CEO อย่างเดียว)

ความต้องการ: **เฉพาะ CEO (เจ้าของ) เท่านั้นที่ส่งสติกเกอร์ได้ทุกตัว**

### เครื่องมือที่มีอยู่แล้ว
`apps/web/modules/report_task/lib/directory.ts` มี `isOwner(userId): boolean` (เช็ค `isOwner === true` = เจ้าของ/CEO) ใช้ได้เลย

### จุดที่ต้องแก้ (3 ไฟล์)

**1) `apps/web/modules/report_task/components/kanban/task-card.tsx`**
- เพิ่ม `isOwner` ใน import จาก `directory` (ไฟล์นี้ import `canManage` อยู่แล้ว)
- ปุ่มสติกเกอร์ (ไอคอน `SmilePlus`) ถูกครอบด้วย `{onOpen && (<Popover>...)}` ประมาณบรรทัด 418 → เปลี่ยนเงื่อนไขเป็น:
```tsx
{onOpen && isOwner(viewingAsUserId) && (
  <Popover> ... </Popover>
)}
```
- (กันเหนียว) ต้นฟังก์ชัน `handleReact` เพิ่ม guard:
```ts
function handleReact(sticker: Sticker) {
  if (!isOwner(viewingAsUserId)) return;
  setPendingSticker(sticker);
}
```

**2) `apps/web/modules/report_task/components/kanban/task-detail-sheet.tsx`**
- ไฟล์นี้ import `isOwner` อยู่แล้ว และมี `const owner = isOwner(viewingAsUserId)` (บรรทัด ~235) — ใช้ตัวนี้เลย
- ครอบบล็อกปุ่มเลือกสติกเกอร์ (ที่ `pickableStickers.map(...)` ประมาณบรรทัด 833–847) ด้วย `{owner && ( ... )}`
- เพิ่ม guard ใน `handleReact` (บรรทัด ~346) เช่นเดียวกับข้อ 1: `if (!owner) return;`

**3) `apps/web/modules/report_task/components/dashboard/escalations-panel.tsx`**
- เปลี่ยน import จาก `canManage` เป็น `isOwner` (หรือ import เพิ่ม)
- ปุ่มส่งสติกเกอร์ที่ครอบด้วย `{canManage(viewingAsUserId) && (...)}` (บรรทัด ~195) → เปลี่ยนเป็น `{isOwner(viewingAsUserId) && (...)}`
- เพิ่ม guard ใน handler ส่ง (`handleReact`/ฟังก์ชันที่เรียก `setPendingSticker`, บรรทัด ~83) ให้ return ถ้าไม่ใช่ owner

### (ทางเลือก / แนะนำถ้ามีเวลา) บังคับสิทธิ์ฝั่ง server ด้วย
การซ่อนปุ่มกัน UI ได้ แต่ป้องกัน request ที่ปลอมมาไม่ได้ 100% (เพราะ Task เขียนทั้งก้อน) หากต้องการ defense-in-depth:
- ใน `apps/web/modules/report_task/lib/db/task-repo.ts` → `recordStickerEvents` / จุดตรวจ `newReactions` ให้เช็คว่า `session.userId` เป็น owner ของ org นี้จริงก่อนรับ reaction ใหม่ (ต้องมีวิธีเช็ค owner ฝั่ง server — ตรวจว่ามี util อยู่แล้วหรือต้อง query `core.users`)
- ถ้าไม่ใช่ owner: ปฏิเสธ reaction ใหม่นั้น (ไม่บันทึก) หรือคืน error
- **หมายเหตุ:** ประเมินความคุ้มก่อนทำ — ถ้าทีมเล็ก/ภายในองค์กร การ gate UI อาจพอ ให้ทำฝั่ง client ก่อนแล้ว note ส่วน server ไว้

### ⚠️ ข้อควรระวังเรื่อง "view as"
`viewingAsUserId` เป็นฟีเจอร์ "ดูในมุมของ user คนอื่น" ถ้าเช็คสิทธิ์จาก `viewingAsUserId` แปลว่าคนที่สลับ view เป็น CEO จะส่งได้ **ถามเจ้าของงาน (ผู้ใช้)** ว่าต้องการเช็คจาก user ที่ล็อกอินจริง หรือจาก viewing-as — โค้ดเดิมทั้งโมดูลยึด `viewingAsUserId` ดังนั้น **ค่าเริ่มต้นให้ใช้ `viewingAsUserId` เพื่อความสอดคล้อง** แต่บันทึกคำถามนี้ไว้ในผลงาน

### วิธีทดสอบ
- ล็อกอิน/สลับเป็น user ที่ **ไม่ใช่** เจ้าของ → ปุ่มสติกเกอร์ต้องหายทั้งในการ์ด, หน้ารายละเอียด, และ escalations panel
- เป็นเจ้าของ (CEO) → เห็นปุ่มและส่งได้ครบทุกตัวเหมือนเดิม

---

## ข้อ 6 — แนบรูป/คลิป/ไฟล์บน Android ให้เลือกจากคลังภาพ/กล้องได้ตรง ๆ (สไตล์ ChatGPT)

### ปัญหา
บน Android ตอนแจ้งปัญหา (และตอนแนบไฟล์ทั่วไป) ผู้ใช้กดแนบแล้ว **เด้งไปหน้า Files** ต้องไล่หารูปเอง เลือกจาก Gallery/Photos โดยตรงไม่ได้ และถ่ายรูปแล้วแนบทันทีก็ไม่ได้ — เจ้าของงานอยากให้แนบได้ทั้ง **รูป / คลิปวิดีโอ / ไฟล์** และเลือกจากคลังภาพหรือกล้องได้สะดวกแบบ ChatGPT

### ต้นเหตุ (พฤติกรรม `<input type="file">` บน Android)
Android ตัดสินใจว่าจะเปิดแอปไหนจากค่า `accept`:
- **ไม่ใส่ `accept` เลย** → เปิด Documents/Files (ไม่มีทางลัด Gallery/กล้อง) ← กรณี `attachment-picker.tsx` ตอนนี้
- **ใส่ MIME list ยาว ๆ แบบ explicit** (เช่น `REPORT_ATTACHMENT_ACCEPT`) → Android มักงงแล้วเปิด Files เช่นกัน ← กรณี report-feed
- **`accept="image/*"` หรือ `"image/*,video/*"`** → Android เด้งเมนูให้เลือก **Gallery/Photos + กล้อง** โดยตรง
- **เพิ่ม `capture="environment"`** → **บังคับเปิดกล้องอย่างเดียว** (ไม่มีตัวเลือก Gallery) — จึงต้องแยก input ต่างหากสำหรับ "ถ่ายรูป"

สรุป: input ตัวเดียวไม่สามารถให้ทั้ง "Gallery ตรง ๆ" + "กล้อง" + "ไฟล์เอกสารทุกชนิด" ได้พร้อมกันบน Android — ต้องแยกเป็นหลาย input แล้วให้ผู้ใช้เลือกจากเมนู (ซึ่งคือสิ่งที่ ChatGPT ทำ: ปุ่ม + → Photos / Camera / Files)

> ฝั่ง server รองรับอยู่แล้ว: `attachment-upload.ts` รับ image (≤8MB, บีบอัตโนมัติ) และ video (≤25MB) และ `uploads/route.ts` มี ALLOWED_TYPES ครอบ image/video/เอกสาร ฉะนั้น**งานนี้เกือบทั้งหมดเป็นฝั่ง client (UI)** ไม่ต้องแก้ backend (เว้นแต่จะขยายชนิด/ขนาดไฟล์)

### แนวทางแก้ — สร้าง component เมนูแนบใช้ร่วม (`AttachMenu`) แบบ **2 ปุ่ม**
ทำ component กลางไว้ที่ `apps/web/modules/report_task/components/shared/attach-menu.tsx` แล้วเอาไปแทน input เดิมทุกจุด — ได้ประสบการณ์เดียวกันทั้งแอปและแก้ที่เดียวจบ

**ทำไมแค่ 2 ปุ่ม (ไม่ใช่ 3):** ทดสอบจริงบน iOS + Android แล้ว — OS **เด้งเมนูกล้อง/คลัง/ไฟล์ให้เองอยู่แล้ว** เมื่อ input เป็น `accept="image/*,video/*"` (iOS โชว์ "ถ่ายรูปหรือวิดีโอ / คลังภาพ / เลือกไฟล์", Android โชว์ "กล้อง + คลังภาพ") การมีปุ่ม "ถ่ายรูป/วิดีโอ" (`capture`) แยกอีกจึง **ซ้ำซ้อนกับเมนู OS** และ `capture` ยัง**ถ่ายได้โหมดเดียว (รูปเท่านั้น)** ทำให้ชื่อไม่ตรงกับที่ทำได้จริง → ตัดออก ให้กล้อง/วิดีโอเข้าถึงผ่านปุ่ม "รูป/วิดีโอ" ที่ OS จัดเมนูให้

พฤติกรรม: ปุ่ม "แนบไฟล์" กดแล้วเด้ง popover **2 ตัวเลือก** แต่ละตัวมี hidden input ของตัวเอง
- 🖼️ **รูป / วิดีโอ** → `<input accept="image/*,video/*" multiple>` (OS เด้งกล้อง+คลังให้เอง ครอบทั้งถ่ายรูป/ถ่ายวิดีโอ/เลือกจากคลัง)
- 📎 **ไฟล์** → `<input accept={REPORT_ATTACHMENT_ACCEPT} multiple>` (เอกสาร/pdf/zip)

โครง component (ยึดสไตล์ Popover เดิมในโปรเจกต์):
```tsx
"use client";
import { useRef } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { Paperclip, Image as ImageIcon, FileText } from "lucide-react";
import { REPORT_ATTACHMENT_ACCEPT } from "@/modules/report_task/lib/report-attachment-kind";

export function AttachMenu({
  onFiles,
  disabled,
  label = "แนบไฟล์",
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  label?: string;
}) {
  const mediaRef = useRef<HTMLInputElement>(null); // รูป/วิดีโอ (กล้อง+คลัง ให้ OS จัด)
  const fileRef = useRef<HTMLInputElement>(null);  // เอกสาร

  const pick = (ref: React.RefObject<HTMLInputElement>) => ref.current?.click();
  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length) onFiles(picked);
    e.target.value = ""; // ให้เลือกไฟล์เดิมซ้ำได้
  };

  return (
    <>
      <Popover>
        <PopoverTrigger render={<button type="button" disabled={disabled} className="...">
          <Paperclip className="h-3.5 w-3.5" /> {label}
        </button>} />
        <PopoverContent align="start" className="w-48 p-1">
          <button type="button" onClick={() => pick(mediaRef)} className="menu-item"><ImageIcon/> รูป / วิดีโอ</button>
          <button type="button" onClick={() => pick(fileRef)}  className="menu-item"><FileText/> ไฟล์</button>
        </PopoverContent>
      </Popover>

      {/* hidden inputs — กล้อง/ถ่ายวิดีโอ ให้เมนูของ OS จัดการผ่าน accept นี้ ไม่ต้องมี capture แยก */}
      <input ref={mediaRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={handle} />
      <input ref={fileRef}  type="file" accept={REPORT_ATTACHMENT_ACCEPT} multiple className="hidden" onChange={handle} />
    </>
  );
}
```
> ปรับ className/สไตล์ให้ตรงระบบดีไซน์เดิม (เมนู dark rounded ตามที่ใช้อยู่; ดูปุ่มใน `attachment-picker.tsx` / popover ใน `task-card.tsx` เป็นตัวอย่าง)
> **ถ้าภายหลังต้องการปุ่มกล้องแยกจริง ๆ** (บาง Android ที่ accept แล้วเด้งตรงไปคลังโดยไม่มีกล้อง) ค่อยเพิ่มปุ่ม "ถ่ายรูป" (`capture="environment"`, รูปเท่านั้น) ทีหลังได้ — แต่ค่าเริ่มต้นตามที่ทดสอบแล้วบนเครื่องผู้ใช้ 2 ปุ่มพอและไม่ซ้ำ

### จุดที่ต้องเปลี่ยนไปใช้ `AttachMenu` (input แนบไฟล์ทั้งหมดในโมดูล)
- `components/issue-report/attachment-picker.tsx` — บรรทัด ~90–99 (จุดหลักที่ผู้ใช้ร้อง; ตอนนี้ **ไม่มี accept**) คงกลไก drag/drop + paste เดิมไว้ แค่เปลี่ยนปุ่ม+input เป็น `AttachMenu`
- `components/kanban/new-task-dialog.tsx` — 2 จุด (บรรทัด ~1234, ~1374)
- `components/kanban/task-detail-sheet.tsx` — 2 จุด (บรรทัด ~1244, ~1422)
- `components/report-feed/openchat-feed.tsx` (~776), `report-card.tsx` (~1364), `report-post-fields.tsx` (~836), `report-topic-documents.tsx` (~86)
> ทำ `attachment-picker.tsx` (แจ้งปัญหา) ก่อนเป็นอันดับแรกตามที่ผู้ใช้ร้อง แล้วค่อยไล่ที่เหลือให้เหมือนกัน

### Edge cases / ข้อควรระวัง
- **iOS/Safari:** `accept="image/*,video/*"` เปิด "รูปภาพ/คลัง" ได้อยู่แล้ว, `capture` บน iOS ก็เปิดกล้อง — ทดสอบทั้งสอง OS
- **HEIC จาก iPhone:** รูปจากกล้อง iPhone อาจเป็น `.heic` — ตรวจว่า `attachment-upload.ts` / server ALLOWED_TYPES + การบีบอัด (`image-resize.ts`) รองรับ ถ้าไม่รองรับต้องแปลงเป็น jpeg ก่อน (ไม่งั้นแนบจากกล้อง iPhone แล้ว error)
- **วิดีโอไม่ถูกบีบอัด:** `attachment-upload.ts` บีบเฉพาะ image ส่วน video ส่งตรง ≤25MB — คลิปยาว/ชัดสูงจากมือถืออาจเกิน 25MB แล้วโดน reject ควรมีข้อความ error ที่บอกชัด (มีอยู่แล้วบางส่วน) และพิจารณาบอก limit ให้ผู้ใช้เห็นก่อน
- **ไม่ใช้ `capture` แล้ว:** กล้อง/ถ่ายวิดีโอเข้าถึงผ่านเมนูของ OS ที่เด้งจากปุ่ม "รูป/วิดีโอ" (ทดสอบแล้ว iOS โชว์ถ่ายรูป-วิดีโอ, Android โชว์กล้อง) — ไม่ต้องมี input `capture` แยก
- **นับจำนวนไฟล์:** `attachment-picker.tsx` จำกัด `MAX_FILES = 10` — เมนูใหม่ต้องเช็ค limit เดิมนี้ต่อ (รวมไฟล์จากทั้ง 3 ช่อง)
- **ล้าง `e.target.value`** หลังเลือกทุกครั้ง (โค้ดเดิมทำอยู่แล้ว) เพื่อให้เลือกไฟล์เดิมซ้ำได้

### วิธีทดสอบ
- Android จริง: กดแนบในหน้าแจ้งปัญหา → เห็น 2 ปุ่ม (รูป/วิดีโอ + ไฟล์); กด "รูป/วิดีโอ" แล้ว OS เด้งกล้อง+คลังให้ เลือกรูปจาก Gallery หรือถ่ายรูปได้ทันที ไม่มีเมนูกล้องซ้ำซ้อน
- Android: แนบคลิปวิดีโอจากคลัง → อัปโหลดได้ (ถ้าเกิน 25MB ต้องขึ้น error ชัด)
- iPhone: ทดสอบทั้งคลังภาพและกล้อง + เคสไฟล์ .heic
- Desktop: ทั้ง 3 ปุ่มเปิด file dialog ปกติ ไม่ regression
- ทดสอบ drag-drop + paste (Ctrl+V) ในหน้าแจ้งปัญหายังทำงานเหมือนเดิม

---

## ปัญหาแฝงข้ามแพลตฟอร์ม (iOS / Android / อื่น ๆ) ที่ผู้ใช้น่าจะเจอแต่ยังไม่ได้แจ้ง — A–F

หัวข้อชุดนี้มาจากการไล่ audit เชิงรุก ไม่ได้อยู่ในโจทย์เดิม แต่เป็นบั๊กที่ทำให้ผู้ใช้บางกลุ่ม "ใช้ไม่ได้แบบเงียบ ๆ" โดยไม่มี error ให้เห็น เรียงตามความเร่งด่วน
> **ตรวจแล้วว่า *ไม่ใช่* บั๊ก (ไม่ต้องแก้):** (1) ตรรกะ overdue/เลยกำหนด — `daysUntil` ใน `lib/format.ts` จัดการ UTC vs local ถูกต้องทั้ง client และ server ไม่ว่า VM ตั้ง timezone อะไร (2) `img.onerror` ในตัวย่อรูปมี reject แล้ว ไม่ค้าง

### 🔴 A. `crypto.randomUUID()` crash บน non-HTTPS / เบราว์เซอร์เก่า (ใช้ ~48 จุด) — ควรรีบ
**ปัญหา:** `crypto.randomUUID()` ทำงานเฉพาะ **secure context (HTTPS/localhost)** และ **Safari ≥ 15.4 / Chrome ≥ 92 / Android WebView ใหม่** เท่านั้น ถ้าไม่เข้าเงื่อนไข → throw → ปุ่มสร้าง task/todo/post/checklist **กดแล้วไม่เกิดอะไร เงียบ ๆ**
**ใครเจอ:** เข้าผ่าน `http://` + IP วงแลน (ไม่ผ่านโดเมน HTTPS ของ Caddy), มือถือ/แท็บเก่าในออฟฟิศ, in-app browser บางตัว
**ไฟล์:** ~48 จุดทั่วโมดูล (ค้นด้วย `grep -rn "crypto.randomUUID\|randomUUID" apps/web/modules/report_task`) เช่น `new-task-dialog.tsx`, `report-composer.tsx`, `add-todo-dialog.tsx`, ฯลฯ
**แก้:** ทำ helper กลางแล้ว find-replace ทั้งหมด
```ts
// apps/web/modules/report_task/lib/uuid.ts
/** UUID v4 ที่ปลอดภัยกับ non-secure context และเบราว์เซอร์เก่า
 *  — crypto.randomUUID มีเฉพาะบน HTTPS + เบราว์เซอร์ใหม่ */
export function uuid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch { /* fall through */ }
  const b = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(b);
  } else {
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  }
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant
  const h = [...b].map((x) => x.toString(16).padStart(2, "0"));
  return `${h[0]}${h[1]}${h[2]}${h[3]}-${h[4]}${h[5]}-${h[6]}${h[7]}-${h[8]}${h[9]}-${h.slice(10).join("")}`;
}
```
- แทน `crypto.randomUUID()` → `uuid()` ทุกจุด (รวมในรูปแบบ `` `task-${crypto.randomUUID()}` `` → `` `task-${uuid()}` ``)
- import: `import { uuid } from "@/modules/report_task/lib/uuid";`
**ทดสอบ:** เปิดผ่าน `http://<LAN-IP>:port` (ไม่ใช่ HTTPS) แล้วสร้างงาน/โพสต์ได้ปกติ; ทดสอบบนอุปกรณ์/เบราว์เซอร์เก่าถ้ามี

### 🟠 B. ช่อง `<input type="time">` แบบ native เหลืออีก ~8 จุด (กล่องขาว iOS + layout เพี้ยน)
**ปัญหา:** ข้อ 3 แก้แค่ช่องเวลาในหน้า*สร้างงาน* แต่ปัญหาเดียวกันยังอยู่ในที่อื่น
**ไฟล์ (ค้น `type="time"`):** `calendar/add-todo-dialog.tsx` (×3), `calendar/event-detail-dialog.tsx` (×2), `kanban/new-task-dialog.tsx` (ช่องประชุม/ลา), `kanban/task-detail-sheet.tsx`, `report-feed/report-topic-settings-dialog.tsx`, `report-feed/submission-round-dialog.tsx`
**แก้ (แนะนำ):** ทำ `TimePickerField` กลางที่ `components/shared/time-picker-field.tsx` (คู่กับ `DatePickerField` ที่มีอยู่แล้ว) — ให้หน้าตา/พฤติกรรมเหมือนกันทุกเครื่อง แล้วแทน native ทุกจุด
- ทางเลือกทำง่าย: 2 dropdown (ชั่วโมง 00–23 / นาที ทีละ 5) หรือปุ่ม + popover เลือกเวลา ค่าเก็บเป็น `"HH:mm"` เท่าเดิม (drop-in แทน `value`/`onChange` ของ input เดิมได้)
- ถ้ายังอยากใช้ native ชั่วคราว อย่างน้อยเพิ่ม label กำกับ + ทำ layout ให้ตกบรรทัดล่างเต็มความกว้างบนมือถือ (เหมือน fix ข้อ 3)
**ทดสอบ:** ทุกจุดที่มีช่องเวลา เปิดบน iPhone → ไม่มีกล่องขาว, อ่านค่าออก, บันทึกถูก

### 🟠 C. ย่อรูปใหญ่จากมือถือ → ภาพดำ/ว่าง หรือแท็บ crash บน iOS (เกี่ยวกับข้อ 6 โดยตรง) — ควรรีบ
**ปัญหา:** `lib/image-resize.ts` → `drawToCanvas` วาดรูป**เต็มขนาดต้นฉบับ**ลง canvas ก่อนย่อ รูปจากกล้องมือถือ 48–108MP ทำให้ canvas เกิน **ลิมิตพื้นที่ของ iOS Safari (~16.7M พิกเซล / ~224MB)** → iOS คืน canvas ว่าง/ดำ **เงียบ ๆ** (อัปโหลดรูปดำ) หรือแท็บล่ม และปัจจุบันย่อตาม `maxWidth` อย่างเดียว รูปแนวตั้งสูงมากก็ยังทะลุ
**ผลกระทบจะชัดขึ้นทันทีหลังทำข้อ 6** (เพราะแนบจากกล้อง/คลังง่ายขึ้น)
**แก้:** เปลี่ยนไปใช้ `createImageBitmap` ที่ decode/resize นอก main thread และเลี่ยงลิมิต canvas + cap ทั้งกว้างและสูง
```ts
async function drawToCanvas(file: File, maxWidth: number): Promise<HTMLCanvasElement> {
  // ใช้ createImageBitmap พร้อม resize ในตัว (เลี่ยง canvas ใหญ่เกินลิมิต iOS)
  let bitmap: ImageBitmap | null = null;
  try {
    const probe = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / probe.width, maxWidth / probe.height); // cap ทั้ง 2 ด้าน
    const w = Math.max(1, Math.round(probe.width * scale));
    const h = Math.max(1, Math.round(probe.height * scale));
    bitmap = scale < 1 ? await createImageBitmap(file, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" }) : probe;
    if (bitmap !== probe) probe.close?.();
  } catch {
    // fallback path เดิม (new Image()+FileReader) สำหรับเบราว์เซอร์ที่ไม่มี createImageBitmap
  }
  const canvas = document.createElement("canvas");
  // ... วาด bitmap ลง canvas ที่ย่อแล้ว, แล้ว bitmap.close()
  return canvas;
}
```
- ต้องมี fallback เป็น path เดิมสำหรับเบราว์เซอร์เก่าที่ไม่มี `createImageBitmap`/`resizeWidth`
- พิจารณาตั้งเพดานพิกเซลรวม (เช่น ถ้า `w*h` ยังเกิน ~16M ให้ย่อลงอีก) กันเคสสุดโต่ง
**ทดสอบ:** ถ่าย/เลือกรูปความละเอียดสูงสุดจาก iPhone และ Android แล้วแนบ → รูปที่อัปโหลดต้องไม่ดำ/ไม่ว่าง และแท็บไม่ล่ม

### 🟡 D. `localStorage`/`sessionStorage` ไม่ห่อ try/catch → crash ใน iOS Private Mode
**ปัญหา:** `report-feed/report-composer.tsx` เรียก `sessionStorage.getItem/setItem/removeItem` ตรง ๆ และหลาย store ใช้ zustand `persist` — ใน iOS Safari โหมดส่วนตัว (เวอร์ชันเก่า) `setItem` throw → หน้าเขียนโพสต์อาจล่ม
**แก้:** ทำ util `safeStorage` ที่ห่อ try/catch แล้วใช้แทนทุกจุด; สำหรับ zustand `persist` ให้ใส่ `storage` ที่กันพังเช่นกัน
```ts
// apps/web/modules/report_task/lib/safe-storage.ts
export const safeSession = {
  get(k: string) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { sessionStorage.setItem(k, v); } catch {} },
  remove(k: string) { try { sessionStorage.removeItem(k); } catch {} },
};
```
**ทดสอบ:** เปิดหน้าเขียนโพสต์ใน iOS Safari โหมดส่วนตัว → ไม่ crash, ยังพิมพ์/ส่งได้ (แค่ draft ไม่ถูกเซฟก็ยอมรับได้)

### 🟡 E. iOS: การแก้ล่าสุดก่อนสลับแอปอาจไม่ถูกบันทึก
**ปัญหา:** `task-sync.tsx` พึ่ง `pagehide` + `keepalive` แต่บน iOS keepalive ไม่ชัวร์ และ body ก้อน task มักเกิน 64KB (keepalive ถูกปิดอยู่แล้ว) ทีมเพิ่ม `visibilitychange` มาช่วยแล้ว — **ต้องยืนยันว่ามันสั่ง flush ของที่ค้าง (`pendingRef`) จริงตอน `visibilitychange → hidden`** ไม่ใช่แค่ trigger sweep
**แก้/ตรวจ:** ใน handler `visibilitychange` เมื่อ `document.visibilityState === "hidden"` ให้เรียก `flushPending()` (flush ก้อนที่ค้างแบบ non-keepalive ทันที) เพิ่มเติมจากการ sweep
**ทดสอบ:** iPhone — แก้งาน แล้วสลับไปแอปอื่น/ล็อกจอทันที กลับมาอีกเครื่อง (หรือ reload) → การแก้ต้องอยู่ครบ

### 🟢 F. Poll ดึงก้อนเต็ม — **แก้ไปแล้ว เหลือแค่ยืนยัน**
โค้ดปัจจุบัน poll ยิง `/api/report-task/tasks/version` (เบา) ก่อน ถ้า version เปลี่ยนจึง GET เต็ม (ตรงกับ R1) — **ให้ยืนยันเพียงว่า** route `/tasks/version` query แค่ `reportTaskCollection.version` จริง ๆ ไม่ได้เผลอ `findMany` งานทั้งหมด และ interval เหมาะสม (ไม่ถี่เกิน) เท่านั้น

---

## ⚠️ ความเสี่ยง & ข้อควรระวัง (Risks / Gotchas) — อ่านก่อนลงมือข้อ 1+2

งานข้อ 1+2 แก้ที่ **path การเซฟหลักของ Task** ทั้งบอร์ด ถ้าพลาดจะกระทบผู้ใช้ทุกคน ต่อไปนี้คือหลุมที่ต้องระวังและคิดเผื่อ:

### R1 — Poll ดึงงาน "ทั้งก้อน" ทุกครั้ง อาจหนักบน VM (ความเสี่ยงสูงสุด)
`GET /api/report-task/tasks` คืนงานทั้งบริษัท (รวม comments, checklist, revisions, และ attachment ที่ปนใน `data`) การ poll ทุก 5 วิ × จำนวนแท็บที่เปิด = โหลดสะสมจริงบน VM ตัวเดียว ยิ่งงานสะสมเยอะยิ่งบวม
**ทางลด (ทำอย่างน้อย 1 อย่าง):**
- **แนะนำ:** เพิ่ม endpoint เบา ๆ ที่คืน **เฉพาะ version** เช่น `GET /api/report-task/tasks/version` → `{ version }` (query แค่ `reportTaskCollection.version` ไม่แตะตาราง task) แล้วให้ poll ยิงตัวนี้ก่อน ถ้า version เปลี่ยนค่อย GET เต็ม — ลด payload จากหลาย MB เหลือไม่กี่ไบต์
- หรือขยาย `TASK_POLL_MS` เป็น 8–10 วิ (ประนีประนอมระหว่างความสด vs. โหลด)
- ทำ `HEAD` handler ที่คืนแค่ header `X-Data-Version` ก็ได้เช่นกัน (ปัจจุบัน GET เท่านั้นที่ตั้ง header นี้)
> หมายเหตุ: `ServerStoreSync` เดิมก็ GET เต็มเพื่อเทียบ version เหมือนกัน แต่ store พวกนั้นก้อนเล็กกว่า tasks มาก — อย่าเอามาเทียบตรง ๆ

### R2 — Poll ให้ได้แค่ "หน่วงต่ำ" ไม่ใช่ realtime จริง
ผู้ใช้จะเห็นการเปลี่ยนแปลงช้าสุด ~5 วิ และมี traffic วิ่งตลอดแม้ไม่มีใครแก้ ถ้าต้องการ real-time จริงและลดโหลด ให้ดู **ตัวเลือกสถาปัตยกรรม** ด้านล่าง (SSE) — สเปกนี้เลือก poll เป็นเวอร์ชันแรกเพราะเสี่ยงต่ำและทำเร็ว ไม่ใช่เพราะเป็นคำตอบสุดท้าย

### R3 — เคส "ลบงาน" ปะทะ "แก้งาน" ใบเดียวกัน (ต้องเทสต์ ต้องตัดสินใจ)
`mergeThreeWay` (ผ่าน `mergeIdArrays`) จัดการ delete โดยเทียบ `base`: งานที่เคยอยู่ใน base แต่หายจากฝั่งใดฝั่งหนึ่ง = ถือว่าถูกลบ ผลคือ **ถ้า A ลบงาน ขณะ B แก้งานใบเดียวกัน → การแก้ของ B จะหาย (delete ชนะ)** โดยไม่มี popup เตือน
**ต้องทำ:**
- ทดสอบเคสนี้ตรง ๆ และยืนยันว่าพฤติกรรมนี้ "ยอมรับได้" กับทีม
- ถ้ารับไม่ได้ (อยากให้การแก้ที่ยังไม่เซฟไป block การลบ) ต้องออกแบบเพิ่ม เช่น soft-delete หรือเตือนเมื่อ merge พบว่างานที่เรากำลังแก้ถูกคนอื่นลบ

### R4 — สิทธิ์ Sticker (ข้อ 5) แบบซ่อนปุ่มอย่างเดียว = bypass ได้
เพราะ Task เขียนทั้งก้อน client ที่ดัดแปลง request เองสามารถยัด reaction เข้ามาได้แม้ปุ่มถูกซ่อน **ต้องตัดสินใจอย่างรู้ความเสี่ยง:**
- ถ้าเป็นทีมภายในที่เชื่อใจกันได้ → gate UI พอ (ทำตามข้อ 5)
- ถ้าต้องการบังคับจริง → เพิ่ม enforce ฝั่ง server ใน `task-repo.ts` `writeTasks`: ตอนตรวจ `newReactions` (reaction ที่เพิ่งเพิ่ม) ให้เช็คว่า `userId` (จาก session) เป็น owner ของ org จริง ถ้าไม่ใช่ให้ **ปฏิเสธเฉพาะ reaction ใหม่นั้น** (คง reaction เดิมไว้ ไม่ทำทั้ง request พัง) — ต้องหา/สร้าง util เช็ค owner ฝั่ง server ก่อน (ตรวจว่า `@smartboss/auth` หรือ `core.users` มีให้แล้วไหม)

### R5 — ผลข้างเคียงที่ลบไม่ได้: คะแนนผลงาน (performance_events)
sticker ที่มีแต้ม ≠ 0 จะเขียนลง `core.performance_events` แบบถาวร (ดู `recordStickerEvents` ใน `task-repo.ts`) แต่ตัวงานเป็น best-effort/merge ได้ → ถ้า reaction ถูก merge ทิ้งหรือ reload หายไป **คะแนนอาจค้างเป็น orphan** (หักไปแล้วแต่ไม่เห็น reaction บนงาน)
**ต้องทำ:** ทดสอบ react พร้อมกันกับการแก้งานใบเดียวกัน แล้วเช็คว่าคะแนนที่หน้า HR/admin ตรงกับ reaction ที่เหลือบนงานจริง ถ้าไม่ตรง อาจต้องผูกการลบ performance_event เข้ากับการหายของ reaction ด้วย

### R6 — sweep (งานเลยกำหนด) ปะทะ merge/poll
`runSweep` (ทุก 60 วิ) เขียน flag เช่น `missedDeadlineOnce` และหักคะแนนฝั่ง server แล้วบัมพ์ version ถ้าผู้ใช้กำลังแก้งานอยู่พอดีตอน sweep ลง แล้ว merge ต้องไม่ทับ flag ที่ sweep เพิ่งใส่ (3-way per-field ควรเก็บ field ที่เราไม่ได้แตะ) — **ต้องมี test case:** ปล่อยงานให้เลยกำหนดจนโดน sweep ระหว่างที่อีกแท็บแก้ชื่องาน แล้วเช็คว่าทั้ง flag เลยกำหนด และชื่อใหม่ อยู่ครบ

### R7 — loop เขียนไม่หยุด ถ้าลืม guard
ถ้าลืมห่อ **จุดใดจุดหนึ่ง** ที่เขียน tasks จาก server ด้วย `applyRemoteTasks` (guard `applyingRemoteRef`) จะเกิด PUT เด้งไปมาระหว่างแท็บทุกครั้งที่ poll **ต้องเช็ก:** ทุก `useTaskStore.setState({ tasks })` ที่มาจาก server (load แรก, reload, merge, poll, merge codes) ต้องผ่าน guard — ค้นทั้งไฟล์ให้แน่ใจว่าไม่เหลือ setState ดิบ

### R8 — แก้ "เวลากำหนดส่ง" หลังสร้างงานได้ไหม (ช่องโหว่ UX)
ข้อ 3 แก้เฉพาะฟอร์ม*สร้าง* — ต้องยืนยันว่ามี UI แก้ `dueTime` *ทีหลัง* ใน `task-detail-sheet.tsx` ไหม ถ้าไม่มี = ตั้งเวลาตอนสร้างแล้วเปลี่ยนไม่ได้เลย ควรเพิ่มให้แก้ได้ (ผ่าน flow เดียวกับ revise หรือช่องแก้แยก)

### R9 — บั๊ก timezone แฝง (เก็บกวาดระหว่างทาง)
`new Date("YYYY-MM-DD").toISOString()` ในตอนสร้างงาน (`new-task-dialog.tsx` ~556) และตอนแก้วันเริ่ม (`task-detail-sheet.tsx` `setStartDate(...)`) ตีความ date-only เป็น **UTC** ขณะที่ส่วนแสดงผลใช้ local getter (`lib/now.ts`) สำหรับไทย (+7) บังเอิญโชว์ถูก แต่เปราะและไม่สอดคล้อง **ถ้าแก้ไฟล์พวกนี้อยู่แล้ว** แนะนำ normalize ให้ใช้แนวเดียวกับที่เหลือ (เก็บเป็น `YYYY-MM-DD` ตรง ๆ หรือใช้ `${v}T00:00:00Z` ให้สม่ำเสมอ) — จัดเป็น "nice to have" ไม่ใช่ blocker

### R10 — ไม่มีทางปิดกลับ (rollback)
งานนี้แตะ core save path ช่วงใช้งานจริง ควรทำให้ **ปิดฟีเจอร์ merge/poll กลับไปพฤติกรรมเดิมได้ง่าย** เช่น ค่าคงที่ `ENABLE_TASK_MERGE` / `ENABLE_TASK_POLL` ที่ต้นไฟล์ หรือ env flag เผื่อ merge งอแงตอน production จะได้ปิดได้โดยไม่ต้อง revert ทั้ง PR

---

## ตัวเลือกสถาปัตยกรรม (ให้เจ้าของงานตัดสินใจก่อนทำข้อ 1+2)

สเปกนี้ default = **ทางเลือก A** เพราะทำเร็ว เสี่ยงต่ำ ทันใช้ แต่ควรรู้ทางเลือกอื่นเพื่อตัดสินใจ:

| | A. Merge บนโมเดลเดิม (สเปกนี้) | B. Delta write + row-lock | C. เพิ่ม SSE push |
|---|---|---|---|
| ทำอะไร | ยก TaskSync ให้ merge + poll | ส่งเฉพาะงานที่เปลี่ยน + ล็อกรายแถวฝั่ง DB | server push เมื่อ version เปลี่ยน แทน poll |
| แก้ "แก้พร้อมกันหาย" | ✅ | ✅ (หายขาดกว่า) | — (ใช้คู่ A หรือ B) |
| แก้ "เขียนทั้งก้อน" | ❌ ยังส่งทั้งก้อน | ✅ | ❌ |
| realtime จริง | ❌ หน่วง ~5 วิ | ❌ | ✅ ทันที + โหลดต่ำ |
| ความเสี่ยง/เวลา | ต่ำ / เร็ว | สูง / ต้องแก้ทั้ง client+server+DB | กลาง |
| เหมาะเมื่อ | อยากได้ผลเร็ว งานยังไม่เยอะมาก | งานสะสมเยอะขึ้นเรื่อย ๆ | คนแก้พร้อมกันบ่อย ต้องการสด |

**คำแนะนำ:** เริ่ม **A** ตอนนี้ (ตามสเปก) + ทำ R1 (version-only endpoint) ควบคู่ → ได้ผลเร็วและโหลดไม่บาน แล้วค่อยพิจารณา **C (SSE)** เป็นเฟสถัดไปถ้าต้องการสดจริง ส่วน **B** เก็บไว้เป็นการลงทุนระยะยาวเมื่อจำนวนงานเริ่มทำให้การเขียนทั้งก้อนช้า
> SSE บน stack นี้ทำได้: Next.js route handler stream ได้, Caddy ผ่าน SSE ได้ (ปิด buffering), VM เดียวถือ connection ไหว — เป็น upgrade path ที่สมเหตุผล ไม่ต้องรื้อ merge ที่ทำใน A

---

## ลำดับการทำที่แนะนำ

1. **ข้อ 5** (Sticker gate) — เล็ก เห็นผลไว ความเสี่ยงต่ำ
2. **ข้อ 3** (layout วันที่/เวลามือถือ) — เล็ก ไม่แตะ logic
3. **ข้อ 6** (เมนูแนบไฟล์ Android) — เริ่มจาก `attachment-picker.tsx` (หน้าแจ้งปัญหา) ก่อน แล้วไล่ที่เหลือ; ฝั่ง client เป็นหลัก
4. **ข้อ 1 + 2** (ยกเครื่อง TaskSync) — งานหลัก ทำทีเดียวจบ ทดสอบ 2 แท็บให้ละเอียด
5. **ข้อ 4** — แค่เปิดทดสอบยืนยันว่าใช้งานได้ ปรับ UX ถ้าจำเป็น

## เช็กลิสต์ก่อนปิดงาน
- [ ] `pnpm typecheck` ผ่าน
- [ ] `pnpm lint` ผ่าน
- [ ] ข้อ 1/2: ทดสอบ 2 แท็บ — แก้คนละงานพร้อมกันไม่หาย + เห็น update เองใน ~5 วิ
- [ ] ข้อ 1/2: **แก้งานใบเดียวกันคนละฟิลด์** พร้อมกัน → merge ได้ทั้งคู่ ไม่มีใครหาย
- [ ] ข้อ 3: ฟอร์มสร้างงานบนมือถือไม่มีกล่องขาวปริศนา ช่องวันที่กว้างเท่ากัน
- [ ] ข้อ 5: non-owner ไม่เห็นปุ่มสติกเกอร์ทั้ง 3 จุด, owner ส่งได้ปกติ
- [ ] ข้อ 6: Android เลือกจากคลังภาพ/กล้องได้ตรง ๆ ในหน้าแจ้งปัญหา + แนบคลิปได้; iPhone (รวม .heic) และ Desktop ไม่ regression; drag-drop/paste ยังทำงาน
- [ ] ไม่ทำ regression กับ sweep (งานเลยกำหนด) / keepalive flush ตอนปิดแท็บ / การ merge codes ของงานที่เพิ่งสร้าง
- [ ] **R3:** ลบงาน + แก้งานใบเดียวกันพร้อมกัน → พฤติกรรมเป็นไปตามที่ทีมยอมรับ (delete ชนะ) และมี test ครอบ
- [ ] **R5:** react พร้อมแก้งานใบเดียวกัน → คะแนนที่ HR/admin ตรงกับ reaction ที่เหลือจริง ไม่มี orphan
- [ ] **R6:** sweep ลงระหว่างอีกแท็บแก้ชื่องาน → ได้ทั้ง flag เลยกำหนด และชื่อใหม่ ครบ
- [ ] **R7:** ไม่มี `useTaskStore.setState({ tasks })` ดิบหลงเหลือ (ที่มาจาก server ต้องผ่าน `applyRemoteTasks` ทุกจุด) — poll ไม่ทำให้เกิด PUT เด้งไปมา
- [ ] **R1:** poll ไม่ดึงก้อนเต็มถ้า version ไม่เปลี่ยน (ทำ version-only check แล้ว) — ตรวจ network tab
- [ ] **R10:** มีสวิตช์ปิด merge/poll กลับพฤติกรรมเดิมได้ (flag/const)
- [ ] **R8:** แก้เวลากำหนดส่ง (dueTime) หลังสร้างงานได้ (หรือยืนยันว่าตั้งใจไม่ให้แก้)
- [ ] **A:** เปิดผ่าน http (non-HTTPS/LAN) + เบราว์เซอร์เก่า → สร้างงาน/โพสต์ได้ (uuid fallback)
- [ ] **B:** ทุกช่องเวลาบน iPhone ไม่มีกล่องขาว อ่านค่าออก บันทึกถูก
- [ ] **C:** แนบรูปความละเอียดสูงสุดจาก iPhone/Android → รูปไม่ดำ/ไม่ว่าง แท็บไม่ล่ม
- [ ] **D:** หน้าเขียนโพสต์ใน iOS Safari โหมดส่วนตัว → ไม่ crash
- [ ] **E:** iPhone แก้งานแล้วสลับแอปทันที → การแก้ไม่หาย
- [ ] **F:** ยืนยัน `/tasks/version` query แค่ version ไม่ได้ดึงงานทั้งหมด

## ไฟล์ที่เกี่ยวข้องทั้งหมด (อ้างอิงเร็ว)
- `apps/web/modules/report_task/components/shared/task-sync.tsx` — แก้ (ข้อ 1,2)
- `apps/web/modules/report_task/components/shared/server-store-sync.tsx` — อ่านเป็นต้นแบบ (ไม่แก้)
- `apps/web/modules/report_task/components/shared/store-merge.ts` — ใช้ `mergeThreeWay` (ไม่แก้)
- `apps/web/modules/report_task/components/kanban/new-task-dialog.tsx` — แก้ (ข้อ 3)
- `apps/web/modules/report_task/components/shared/date-picker-field.tsx` — อ้างอิง (ไม่แก้)
- `apps/web/modules/report_task/components/kanban/task-card.tsx` — แก้ (ข้อ 5)
- `apps/web/modules/report_task/components/kanban/task-detail-sheet.tsx` — แก้ (ข้อ 5) / ตรวจ (ข้อ 4)
- `apps/web/modules/report_task/components/dashboard/escalations-panel.tsx` — แก้ (ข้อ 5)
- `apps/web/modules/report_task/store/task-store.ts` — อ้างอิง (ข้อ 4 มีอยู่แล้ว)
- `apps/web/modules/report_task/lib/directory.ts` — ใช้ `isOwner` (ข้อ 5)
- `apps/web/app/api/report-task/tasks/route.ts`, `lib/db/task-repo.ts` — server (ไม่ต้องแก้ เว้นแต่ทำ server-side sticker gate)
- **ข้อ 6 (แนบไฟล์):**
  - `apps/web/modules/report_task/components/shared/attach-menu.tsx` — สร้างใหม่ (component เมนูแนบใช้ร่วม)
  - `apps/web/modules/report_task/components/issue-report/attachment-picker.tsx` — แก้ (จุดหลัก หน้าแจ้งปัญหา)
  - `apps/web/modules/report_task/components/kanban/new-task-dialog.tsx`, `task-detail-sheet.tsx` — แก้ (input แนบไฟล์)
  - `apps/web/modules/report_task/components/report-feed/{openchat-feed,report-card,report-post-fields,report-topic-documents}.tsx` — แก้
  - `apps/web/modules/report_task/lib/report-attachment-kind.ts` — ใช้ `REPORT_ATTACHMENT_ACCEPT` (อ้างอิง)
  - `apps/web/modules/report_task/lib/attachment-upload.ts`, `lib/image-resize.ts`, `app/api/report-task/uploads/route.ts` — ตรวจรองรับ video/.heic (แก้เฉพาะถ้าจำเป็น)
- **ข้อ A–F (ปัญหาแฝงข้ามแพลตฟอร์ม):**
  - A: สร้าง `apps/web/modules/report_task/lib/uuid.ts` + find-replace `crypto.randomUUID()` ~48 จุดทั้งโมดูล
  - B: สร้าง `components/shared/time-picker-field.tsx` + แทน `<input type="time">` ~8 จุด (add-todo-dialog, event-detail-dialog, new-task-dialog, task-detail-sheet, report-topic-settings-dialog, submission-round-dialog)
  - C: แก้ `lib/image-resize.ts` (`drawToCanvas` → createImageBitmap + cap 2 ด้าน + fallback)
  - D: สร้าง `lib/safe-storage.ts` + แทนการเรียก storage ตรง ๆ (report-composer.tsx ฯลฯ)
  - E: แก้ `components/shared/task-sync.tsx` (flush `pendingRef` ตอน visibilitychange→hidden)
  - F: ตรวจ `app/api/report-task/tasks/version/route.ts` (ยืนยันเบา)
