#!/usr/bin/env bash
#
# สแกนความปลอดภัยด้วย OWASP ZAP (TOR แถว 31) — เฉพาะเว็บที่รันในเครื่องเดียวกันเท่านั้น
#
# ⚠ ใช้กับ build ในเครื่อง + ฐานข้อมูลทดลองที่ลบทิ้งได้ ห้ามต่อฐานข้อมูลจริง
#   เปิดเว็บโดยไม่ตั้งค่ากุญแจของ อีเมล/LINE/OpenAI/Stripe/Web Push/n8n — active scan ส่งคำขอแปลก ๆ หลายพันครั้ง
#
# เตรียม: Java 17+, curl, tar, sha256sum, timeout, python3 · แรมว่าง ~2 GB · ดิสก์ว่าง ~1 GB
#   เซสชันปกติหมดใน 15 นาที — เปิดเว็บด้วย ACCESS_TOKEN_TTL=4h ก่อนล็อกอิน (เฉพาะเครื่องทดลอง)
#
# ใช้:
#   read -rs ZAP_COOKIE && export ZAP_COOKIE      # วาง sb_access=<ค่าจากคุกกี้ในเบราว์เซอร์>
#   deploy/security/zap-scan.sh http://127.0.0.1:3000
#
# ตั้งเพิ่มได้: REPORT_DIR · ZAP_XMX (1g) · SPIDER_MINUTES (5) · ASCAN_MINUTES (30) · TOTAL_MINUTES (60)
#
# ผลลัพธ์: 0 = ไม่มี High · 1 = มี High (ZAP ไม่มีระดับ Critical — High คือสูงสุด)
#          2 = สแกนไม่ครบ/เซสชันหลุด ใช้เป็นหลักฐานไม่ได้ · 3 = ใช้คำสั่งผิดหรือเครื่องไม่พร้อม
set -Eeuo pipefail
umask 077

# เลขตรวจไฟล์จาก https://github.com/zaproxy/zaproxy/releases/tag/v2.17.1
# ตรงกับ https://raw.githubusercontent.com/zaproxy/zap-admin/master/ZapVersions.xml (ดู 24/12/2569) — เปลี่ยนรุ่นต้องเปลี่ยนคู่กัน
ZAP_VERSION=2.17.1
ZAP_SHA256=422ef5424c291a6ed7154894e83df3f4e6fbad511465c0ceaf0fc47b0eb24a58
ZAP_URL="https://github.com/zaproxy/zaproxy/releases/download/v${ZAP_VERSION}/ZAP_${ZAP_VERSION}_Linux.tar.gz"

die() { echo "zap-scan: $1" >&2; exit "${2:-3}"; }

# ── ปลายทางต้องเป็นเครื่องนี้ ─────────────────────────────────────────────
[[ $# -eq 1 ]] || die "ใช้: ZAP_COOKIE=... $0 http://127.0.0.1:3000"
[[ "$1" =~ ^http://(localhost|127\.0\.0\.1)(:([0-9]{1,5}))?/?$ ]] ||
  die "รับเฉพาะ http://localhost หรือ http://127.0.0.1 (ใส่พอร์ตได้ ห้ามมี path) — ไม่สแกนเว็บจริงหรือเครื่องอื่น"
HOST="${BASH_REMATCH[1]}"
PORT="${BASH_REMATCH[3]:-80}"
(( 10#$PORT >= 1 && 10#$PORT <= 65535 )) || die "พอร์ตไม่ถูกต้อง"
BASE="${1%/}"

# ── คุกกี้มาทาง env เท่านั้น ไม่พิมพ์ออกจอ ไม่อยู่ในอาร์กิวเมนต์ ────────────
COOKIE="${ZAP_COOKIE:-}"
unset ZAP_COOKIE
[[ "$COOKIE" =~ ^[A-Za-z0-9_=.\;\ ~+/%-]+$ && "$COOKIE" == *sb_access=* ]] || die "ตั้ง ZAP_COOKIE เป็น sb_access=<ค่า> ก่อน"

for n in "${SPIDER_MINUTES:=5}" "${ASCAN_MINUTES:=30}" "${TOTAL_MINUTES:=60}"; do
  [[ "$n" =~ ^[1-9][0-9]{0,2}$ ]] || die "จำนวนนาทีต้องเป็นตัวเลข 1–999"
done
: "${ZAP_XMX:=1g}"
[[ "$ZAP_XMX" =~ ^[1-9][0-9]*[mg]$ ]] || die "ZAP_XMX ต้องเป็นแบบ 1g หรือ 1024m"

for tool in java curl tar sha256sum timeout python3; do
  command -v "$tool" >/dev/null || die "ไม่มีคำสั่ง $tool"
done
JAVA_MAJOR="$(java -version 2>&1 | awk -F'"' '/version/ {split($2, v, /[.-]/); print v[1]; exit}')"
[[ "$JAVA_MAJOR" =~ ^[0-9]+$ ]] && (( JAVA_MAJOR >= 17 )) || die "ต้องใช้ Java 17 ขึ้นไป"

# ล็อกอินอยู่จริงไหม — ถ้าไม่ ZAP จะเห็นแค่หน้าล็อกอินแล้วรายงานว่าสะอาด
signed_in() {
  local code
  code="$(printf 'header = "Cookie: %s"\n' "$COOKIE" |
    curl --config - --noproxy '*' --silent --max-time 20 --output /dev/null --write-out '%{http_code}' "$BASE/api/auth/me")" || return 1
  [[ "$code" == 200 ]]
}
signed_in || die "เปิด $BASE/api/auth/me ไม่ได้ 200 — เว็บไม่ได้รันหรือคุกกี้หมดอายุ" 2

# ── โหลด ZAP ลงโฟลเดอร์ว่าง แล้วตรวจเลขก่อนแตกไฟล์ ─────────────────────────
WORK="$(mktemp -d "${TMPDIR:-/tmp}/zap-scan.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
trap 'exit 2' INT TERM
mkdir "$WORK/download" "$WORK/app" "$WORK/home"

echo "โหลด ZAP $ZAP_VERSION…"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  --retry 3 --max-time 1200 --output "$WORK/download/zap.tar.gz" "$ZAP_URL" || die "โหลด ZAP ไม่สำเร็จ" 2
echo "$ZAP_SHA256  $WORK/download/zap.tar.gz" | sha256sum --check --status ||
  die "เลขตรวจไฟล์ ZAP ไม่ตรงกับที่ประกาศ — ไม่ใช้ไฟล์นี้" 2
tar -xzf "$WORK/download/zap.tar.gz" -C "$WORK/app" --strip-components=1 --no-same-owner
rm -f "$WORK/download/zap.tar.gz"
[[ -f "$WORK/app/zap.sh" ]] || die "ไม่พบ zap.sh ในไฟล์ที่แตกออกมา" 2

REPORT_DIR="${REPORT_DIR:-$PWD/zap-report-$(date +%Y%m%d-%H%M%S)}"
mkdir -p "$REPORT_DIR"
REPORT_DIR="$(cd "$REPORT_DIR" && pwd -P)"
[[ "$REPORT_DIR" != *[\'\"\$\\]* ]] || die "ชื่อโฟลเดอร์รายงานมีอักขระพิเศษ"
rm -f "$REPORT_DIR/zap.html" "$REPORT_DIR/zap.json"

# ── แผนสแกน ───────────────────────────────────────────────────────────────
# RE = BASE ที่ escape จุดแล้ว · spider ไม่กดส่งฟอร์ม จึงไม่มี server action (POST ไปที่ URL ของหน้า) ถูกยิงซ้ำ
RE="${BASE//./\\.}"
cat >"$WORK/plan.yaml" <<YAML
env:
  contexts:
    - name: smartboss
      urls:
        - '$BASE'
      includePaths:
        - '$RE(/.*)?'
      excludePaths:
        # เซสชัน/บัญชี (เหลือ /api/auth/me ไว้ตรวจว่ายังล็อกอินอยู่)
        - '$RE/api/auth/(?!me(\\?.*)?\$).*'
        # งานตามเวลา · webhook · n8n · API ภายใน
        - '$RE/api/(cron|webhooks|agent|data)(/.*)?(\\?.*)?'
        # เงิน · AI · อัปโหลด · แจ้งเตือน · ท่อสดที่ไม่ปิดเอง
        - '$RE/api/(billing|ai-assistant|ai-settings|push|realtime)(/.*)?(\\?.*)?'
        - '$RE/api/report-task/(ai-insight|boss-brief|form-lab|google-calendar)(/.*)?(\\?.*)?'
        - '$RE/api/.*(sweep|uploads|sync|receipt-read)(/.*)?(\\?.*)?'
        - '(?i)$RE/.*(logout|signout|delete|remove|reset|cron|revoke|cancel|restore|purge).*'
        # ไฟล์ของ Next ไม่มีข้อมูลผู้ใช้ และมีจำนวนมาก
        - '$RE/_next/(static|image).*'
      authentication:
        method: manual
      sessionManagement:
        method: cookie
  parameters:
    failOnError: true
    failOnWarning: false
    progressToStdout: true
jobs:
  # ผ่าน ZAP จริงแล้วต้องยังล็อกอินอยู่ (ไม่ตรง = ZAP เตือน แล้วสคริปต์จบด้วย 2) + API ที่ spider หาเองไม่เจอ
  - type: requestor
    requests:
      - {url: '$BASE/api/auth/me', method: GET, responseCode: 200}
      - {url: '$BASE/', method: GET}
      - {url: '$BASE/login?next=/account', method: GET}
      - {url: '$BASE/account', method: GET}
      - {url: '$BASE/hr', method: GET}
      - {url: '$BASE/requests', method: GET}
      - {url: '$BASE/maintenance/work-orders?q=a', method: GET}
      - {url: '$BASE/report-task/tasks', method: GET}
      - {url: '$BASE/chat-report/chat?c=1', method: GET}
      - {url: '$BASE/api/report-task/tasks', method: GET}
      - {url: '$BASE/api/report-task/stores?keys=stickers,todos', method: GET}
      - {url: '$BASE/api/report-task/store/meetings', method: GET}
      - {url: '$BASE/api/report-task/hr/leave-context?month=2026-12', method: GET}
      - {url: '$BASE/api/notifications/maintenance?scope=org', method: GET}
      - {url: '$BASE/api/chat/channels', method: GET}
      - {url: '$BASE/api/chat/users?q=a', method: GET}
      - {url: '$BASE/api/files/a/b.jpg?name=a', method: GET}
      - {url: '$BASE/api/file-preview?url=/api/files/a/b.txt', method: GET}
      - {url: '$BASE/api/company-files/share/a?pw=a', method: GET}
  - type: spider
    parameters:
      context: smartboss
      url: '$BASE'
      maxDuration: $SPIDER_MINUTES
      maxDepth: 5
      maxChildren: 30
      threadCount: 2
      processForm: false
      postForm: false
      logoutAvoidance: true
  - type: passiveScan-wait
    parameters:
      maxDuration: 5
  - type: activeScan
    parameters:
      context: smartboss
      maxRuleDurationInMins: 5
      maxScanDurationInMins: $ASCAN_MINUTES
      threadPerHost: 2
      delayInMs: 20
      maxAlertsPerRule: 20
  - type: passiveScan-wait
    parameters:
      maxDuration: 5
  - type: report
    alwaysRun: true
    parameters:
      template: traditional-html
      reportDir: '$REPORT_DIR'
      reportFile: zap.html
      reportTitle: SmartBoss ZAP scan
  - type: report
    alwaysRun: true
    parameters:
      template: traditional-json
      reportDir: '$REPORT_DIR'
      reportFile: zap.json
      reportTitle: SmartBoss ZAP scan
  - type: exitStatus
    parameters:
      errorLevel: High
YAML

# ── สแกน ──────────────────────────────────────────────────────────────────
# ZAP_AUTH_HEADER* = วิธีทางการของ ZAP ในการแนบหัวล็อกอินทุกคำขอ · -silent = ไม่ติดต่อออกนอกเครื่องเอง
echo "สแกน $BASE (ไม่เกิน $TOTAL_MINUTES นาที)…"
zap_code=0
env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY -u _JAVA_OPTIONS -u JAVA_TOOL_OPTIONS \
  ZAP_AUTH_HEADER=Cookie ZAP_AUTH_HEADER_VALUE="$COOKIE" ZAP_AUTH_HEADER_SITE="$HOST" \
  timeout --signal=TERM --kill-after=30s "${TOTAL_MINUTES}m" \
  nice -n 10 bash "$WORK/app/zap.sh" "-Xmx$ZAP_XMX" -cmd -silent -dir "$WORK/home" -autorun "$WORK/plan.yaml" \
  2>&1 | tee "$WORK/zap.out" || zap_code="${PIPESTATUS[0]}"

[[ -s "$REPORT_DIR/zap.json" && -s "$REPORT_DIR/zap.html" ]] || die "ไม่มีรายงาน (ZAP จบด้วยรหัส $zap_code) — สแกนไม่เสร็จ" 2

# นับจากรายงานเอง ไม่พึ่งรหัสจบของ ZAP อย่างเดียว (riskcode 3 = High) · -I = ไม่โหลดโค้ดจากโฟลเดอร์ปัจจุบัน
high="$(python3 -I - "$REPORT_DIR/zap.json" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    sites = json.load(f).get("site", [])
if not sites:
    sys.exit("รายงานไม่มีข้อมูลเว็บ")
names = {"3": "High", "2": "Medium", "1": "Low", "0": "Info"}
alerts = {(a["riskcode"], a["pluginid"], a["alert"]) for s in sites for a in s.get("alerts", [])}
for code, plugin, title in sorted(alerts, reverse=True):
    print(f"  {names.get(code, code):<6} [{plugin}] {title}", file=sys.stderr)
print(sum(1 for a in alerts if a[0] == "3"))
PY
)" || die "อ่านรายงาน JSON ไม่ได้" 2

echo "รายงาน: $REPORT_DIR/zap.html , $REPORT_DIR/zap.json"
if (( high > 0 )); then
  echo "พบระดับ High $high ชนิด — ไม่ผ่าน"
  exit 1
fi

# ไม่มี High ใช้เป็นหลักฐานได้ต่อเมื่อสแกนครบและล็อกอินอยู่ตลอด
signed_in || die "เซสชันหมดอายุระหว่างสแกน — ผลนี้ใช้ไม่ได้ ตั้ง ACCESS_TOKEN_TTL ให้ยาวขึ้นแล้วสแกนใหม่" 2
(( zap_code == 0 )) || die "ZAP จบด้วยรหัส $zap_code (124 = หมดเวลา, 2 = มีคำเตือนในแผน) — ดูข้อความด้านบน ผลยังไม่ครบ" 2
found="$(sed -nE 's/.*[Ss]pider found ([0-9]+) URL.*/\1/p' "$WORK/zap.out" | tail -n 1)"
if [[ -n "$found" ]] && (( found < 15 )); then
  die "spider เจอแค่ $found หน้า — น่าจะไม่ได้ล็อกอินใน ZAP ผลนี้ใช้ไม่ได้" 2
fi
[[ -n "$found" ]] || echo "เตือน: อ่านจำนวนหน้าที่ spider เจอไม่ได้ — ตรวจในรายงานว่ามีหน้าหลังล็อกอินจริง"
echo "ไม่พบระดับ High — ผ่าน"
