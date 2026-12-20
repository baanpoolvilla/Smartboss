# รันบน Kubernetes (TOR แถว 32, 71)

**ยังไม่เคยรันจริง** — ไม่มีคลัสเตอร์และ Docker ในเครื่องพัฒนา ต้องทดสอบก่อนใช้

1. สร้างอิมเมจ: `docker build -f deploy/k8s/Dockerfile -t <registry>/smartboss:<รุ่น> .` แล้ว push และแก้ `smartboss:VERSION` ในทุกไฟล์
2. PostgreSQL, Redis, ที่เก็บไฟล์ อยู่นอกคลัสเตอร์ (ใช้ของเดิมหรือบริการแบบมีผู้ดูแล)
3. `kubectl apply -f deploy/k8s/namespace.yaml`
4. `kubectl -n smartboss create secret generic smartboss-env --from-env-file=smartboss.env`
5. รัน migration ก่อนปล่อยรุ่นใหม่: `pnpm db:deploy && pnpm wf:migrate`
6. `kubectl apply -f deploy/k8s/`
7. จับเวลาช่วงหยุดตอนอัปเดต (`kubectl -n smartboss rollout restart deploy/web` พร้อมยิง /login ทุกวินาที) เก็บเป็นหลักฐาน

## แนะนำ
- ตอนนี้เครื่องเดียว 4GB: Kubernetes กินหน่วยความจำเองและไม่ได้เพิ่ม uptime ใช้ `release.sh` ต่อ
- งานตั้งเวลา (`deploy/smartboss.crontab`) ต้องเปลี่ยนเป็น CronJob เมื่อย้ายจริง
