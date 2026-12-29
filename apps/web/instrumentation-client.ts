/**
 * ส่ง error ฝั่งเบราว์เซอร์ของผู้ใช้ที่ล็อกอินอยู่ไปเก็บ (/api/client-error) ให้ผู้ให้บริการไล่ปัญหาได้
 * ดัก 3 ทาง: error ที่หลุด, promise ที่ไม่มีใครรับ, และ console.error ที่มี Error (หน้า error.tsx และ React รายงานทางนี้)
 * ส่งแค่ชื่อ ข้อความ ตำแหน่งในโค้ด และ path — ไม่เกิน 10 ครั้งต่อการเปิดหน้าหนึ่งรอบ
 */
const sent = new Set<string>();

function send(value: unknown) {
  try {
    if (!(value instanceof Error) || sent.size >= 10) return;
    const key = `${value.name}:${value.message}`;
    if (sent.has(key)) return;
    sent.add(key);
    void fetch("/api/client-error", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: value.name,
        message: value.message.slice(0, 1000),
        stack: value.stack?.slice(0, 3000),
        digest: (value as { digest?: string }).digest,
        page: location.pathname,
      }),
    }).catch(() => {});
  } catch {
    // ตัวรายงานพังต้องไม่กระทบหน้า
  }
}

window.addEventListener("error", (event) => send(event.error));
window.addEventListener("unhandledrejection", (event) => send(event.reason));
const original = console.error.bind(console);
console.error = (...args: unknown[]) => {
  original(...args);
  send(args.find((a) => a instanceof Error));
};
