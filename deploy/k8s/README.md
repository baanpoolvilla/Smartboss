# รันบน Kubernetes (TOR แถว 32, 71)

**ยังไม่เคยรันจริง** — ตรวจด้วยการอ่านเท่านั้น ต้องผ่าน `rollout-test.sh` บนเครื่องทดสอบก่อนใช้

## ลองบนเครื่องทดสอบ (k3s ที่ทิ้งได้)

เครื่องแรม 4GB: `sudo PREBUILT=/root/sb bash deploy/k8s/rollout-test.sh` · เครื่องแรมว่าง 6 GB: `sudo bash deploy/k8s/rollout-test.sh` — build อิมเมจ เปิดฐานชั่วคราว ลงทุกไฟล์ แล้วยิง /login ทุก 0.5 วินาทีระหว่าง `rollout restart`
พิมพ์ช่วงหยุดที่นานที่สุด (เกณฑ์ TOR ไม่เกิน 60 วินาที) เสร็จแล้วลบทิ้งเอง · ไม่ยอมรันบนเครื่องที่มี /etc/smartboss

## ใช้จริง

1. สร้างอิมเมจ (เครื่อง x64, แรมว่างอย่างน้อย 4 GB):
   `docker build -f deploy/k8s/Dockerfile --build-arg NEXT_PUBLIC_APP_ORIGIN=https://app.โดเมน -t <registry>/smartboss:<รุ่น> .`
   แล้ว push และแก้ `smartboss:VERSION` ในทุกไฟล์รวมถึง `jobs/migrate.yaml`
2. PostgreSQL, Redis, ที่เก็บไฟล์ อยู่นอกคลัสเตอร์ (ใช้ของเดิมหรือบริการแบบมีผู้ดูแล)
3. `kubectl apply -f deploy/k8s/namespace.yaml`
4. สร้าง secret จากสำเนาของ smartboss.env ที่แก้สองเรื่องนี้แล้ว
   - `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `REDIS_URL` ต้องเป็นที่อยู่ที่ pod ต่อถึง — `127.0.0.1` ใน pod คือตัว pod เอง
   - เอาเครื่องหมายคำพูดออก เพราะ `--from-env-file` เก็บเครื่องหมายคำพูดติดไปกับค่า:
     `sed -E 's/^([A-Za-z_0-9]+)="(.*)"$/\1=\2/' smartboss.env > k8s.env`

   `kubectl -n smartboss create secret generic smartboss-env --from-env-file=k8s.env` แล้วลบ `k8s.env`
   (พอร์ตและที่อยู่ภายในของแต่ละบริการ ไฟล์ yaml ตั้งทับให้แล้ว)
5. ฐานใหม่เอี่ยมเท่านั้น: รัน `packages/workforce/db/sql/00-create-role.sql` ก่อนข้อ 6 และ `01`, `02`, `04`, `05` หลังข้อ 6 (ลำดับเดียวกับ `deploy/bootstrap-db.sh`)
6. ปรับโครงสร้างฐานข้อมูลก่อนปล่อยทุกรุ่น: คำสั่งอยู่หัวไฟล์ `jobs/migrate.yaml`
7. `kubectl apply -f deploy/k8s/`
8. ทางเข้า HTTPS (k3s + Traefik): แก้ชื่อโดเมนและสร้างใบรับรองตามหัวไฟล์ แล้ว `kubectl apply -f deploy/k8s/ingress/traefik.yaml` · คลัสเตอร์แบบอื่นต้องแปลงกฎในไฟล์นี้เอง

## แนะนำ
- ตอนนี้เครื่องเดียว 4GB: Kubernetes กินหน่วยความจำเองและไม่ได้เพิ่ม uptime ใช้ `release.sh` ต่อ
- งานตั้งเวลาอยู่ใน `cronjobs.yaml` — ข้อ 7 ลงไปด้วยและเริ่มยิงทันที ต้องปิด crontab ของเครื่องเดิมก่อน · แก้ crontab แล้วต้องแก้ไฟล์นี้ (`node scripts/tor/check-k8s.mjs`)
- เว็บต้องมีตัวเดียว (ดูเหตุผลหัวไฟล์ `web.yaml`)
- ตอนสลับรุ่นจะมี web สองตัวซ้อนกันชั่วครู่ (เครื่องต้องมีแรมพอ) และท่อสดของคนที่เปิดค้างจะหลุดแล้วต่อใหม่เอง
