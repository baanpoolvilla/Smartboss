#!/usr/bin/env node
// เทียบเวลาเปิดหน้า ปิด/เปิด WEB_READS_VIA_API — อ่านอย่างเดียว (GET) ใช้กับเครื่องทดสอบเท่านั้น
//
// เตรียม: build ครั้งเดียว แล้วเปิด 2 เซิร์ฟเวอร์จาก build เดียวกัน (ต้องตั้ง PORT ด้วย ไม่งั้นตัวที่เปิดสวิตช์จะเรียก API ผิดเครื่อง)
//   cd apps/web
//   WEB_READS_VIA_API=0 PORT=3300 npx next start -p 3300 &
//   WEB_READS_VIA_API=1 PORT=3301 npx next start -p 3301 &
// และฐานข้อมูลต้องไม่มีค่าที่ตั้งจากหน้า /platform-settings (ค่านั้นทับ env ทั้งสองตัว):
//   SELECT * FROM core.platform_settings WHERE key='WEB_READS_VIA_API';   -- ต้องไม่มีแถว
//
// ใช้: COOKIE='sb_access=...' node scripts/data-api/bench.mjs http://localhost:3300 http://localhost:3301 / /requests /maintenance/work-orders
//   (บัตรอายุ 15 นาที) · RUNS=15 WARMUP=3 · RSC=1 = ขอเป็น RSC ทั้งหน้า (รวมโครงหน้า — กดเมนูจริงในแอปไม่โหลดโครงหน้าซ้ำ)

const [off, on, ...paths] = process.argv.slice(2);
if (!off || !on || !paths.length || !process.env.COOKIE) {
  console.error("ใช้: COOKIE='sb_access=...' node scripts/data-api/bench.mjs <URL ปิด> <URL เปิด> <path ...>");
  process.exit(2);
}
const runs = Number(process.env.RUNS || 15);
const warmup = Number(process.env.WARMUP || 3);
const rsc = process.env.RSC === "1";
const headers = { cookie: process.env.COOKIE, ...(rsc ? { rsc: "1" } : {}) };

async function once(base, path) {
  let url = new URL(path, base);
  let res = await fetch(url, { headers, redirect: "manual" });
  // โหมด RSC: Next อาจเด้งไป URL เดิมที่ต่อ ?_rsc=... — ตามครั้งเดียว แล้วใช้ URL นั้นจับเวลา
  const to = res.headers.get("location") && new URL(res.headers.get("location"), url);
  if (rsc && to && to.pathname === url.pathname && to.searchParams.has("_rsc")) url = to;
  else if (res.status !== 200) throw new Error(`${base}${path}: ${res.status}`);
  await res.arrayBuffer();
  const start = performance.now();
  res = await fetch(url, { headers, redirect: "manual" });
  const body = await res.text();
  const took = performance.now() - start;
  if (res.status !== 200) throw new Error(`${base}${path}: ${res.status}`);
  if (rsc && !res.headers.get("content-type")?.startsWith("text/x-component")) throw new Error(`${base}${path}: ไม่ได้ RSC`);
  // หน้าที่ส่งแบบสตรีมตอบ 200 แม้ถูกเด้งหรือพังข้างใน — ดูร่องรอยในเนื้อหา
  const broken = ["__next-page-redirect", "data-dgst=", "NEXT_REDIRECT", "NEXT_HTTP_ERROR_FALLBACK;5"].find((m) => body.includes(m));
  if (broken) console.warn(`⚠ ${base}${path}: พบ ${broken} — ตรวจหน้านี้ก่อนเชื่อตัวเลข`);
  return { took, size: body.length };
}

const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
let sumOff = 0;
let sumOn = 0;
console.log(`${rsc ? "RSC ทั้งหน้า" : "เปิดหน้าใหม่"} · ค่ากลาง ${runs} รอบ (ms)`);
console.log("ปิด\tเปิด\tเท่า\tหน้า");
for (const path of paths) {
  const a = [];
  const b = [];
  let sizes = [0, 0];
  for (let i = 0; i < warmup + runs; i++) {
    // สลับลำดับทุกรอบ ให้แคชฐานข้อมูล/เครื่องที่แกว่งกระทบสองฝั่งเท่ากัน
    const first = i % 2 === 0;
    const x = await once(first ? off : on, path);
    const y = await once(first ? on : off, path);
    if (i >= warmup) {
      const [was, is] = first ? [x, y] : [y, x];
      a.push(was.took);
      b.push(is.took);
      sizes = [was.size, is.size];
    }
    // ให้ค่าสิทธิ์ที่จำไว้ 2 วินาทีหมดอายุเหมือนคนใช้จริง: COLD=1
    if (process.env.COLD === "1") await new Promise((r) => setTimeout(r, 2100));
  }
  const [m, n] = [median(a), median(b)];
  sumOff += m;
  sumOn += n;
  console.log(`${m.toFixed(0)}\t${n.toFixed(0)}\t${(n / m).toFixed(2)}\t${path}`);
  // สองฝั่งต้องได้หน้าขนาดใกล้กัน ต่างมาก = ฝั่งหนึ่งพังหรือได้คนละหน้า ตัวเลขใช้ไม่ได้
  if (Math.abs(sizes[1] - sizes[0]) > Math.max(2000, sizes[0] * 0.05)) {
    console.error(`✗ ขนาดหน้าต่างกัน: ปิด ${sizes[0]} เปิด ${sizes[1]} — ${path}`);
    process.exitCode = 1;
  }
}
console.log(`${sumOff.toFixed(0)}\t${sumOn.toFixed(0)}\t${(sumOn / sumOff).toFixed(2)}\tรวม`);
