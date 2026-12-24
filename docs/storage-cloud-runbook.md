# ย้ายไฟล์ขึ้นที่เก็บบนคลาวด์ (TOR แถว 14, 79, 152)

ตอนนี้ไฟล์อยู่ใน MinIO บนเครื่องเดียวกับเว็บ · โค้ดรองรับ **DigitalOcean Spaces** และ **Cloudflare R2** แล้ว
ยังไม่ได้ซื้อ และยังไม่เคยลองกับผู้ให้บริการจริง (ทดสอบกับที่เก็บปลอมในเครื่องเท่านั้น)
ไม่ตั้งค่าอะไรเพิ่ม ระบบทำงานเหมือนเดิม

## 1. ต้องซื้ออะไร

ราคาโดยประมาณ อ่านจากหน้าผู้ให้บริการเมื่อ 24 ธ.ค. 2569 **เช็กอีกครั้งก่อนซื้อ** (USD ยังไม่รวมภาษี)

| ผู้ให้บริการ | ค่าใช้จ่าย |
|---|---|
| DigitalOcean Spaces | 5/เดือน รวม 250 GiB และส่งออก 1,024 GiB · เกินคิด 0.02/GiB/เดือน และส่งออก 0.01/GiB · เลือก region เดียวกับเครื่อง |
| Cloudflare R2 | 10 GB แรกฟรี · เกินคิด 0.0185 ต่อ GB/เดือน สำหรับผู้สมัครใหม่ตั้งแต่ 1 ม.ค. 2027 (ก่อนนั้น 0.015) · ส่งออกฟรี · เขียน/แสดงรายการ 4.50 ต่อล้านครั้ง อ่าน 0.36 ต่อล้านครั้ง (มีโควตาฟรี) |

- แนะนำ Spaces ถ้าอยากจ่ายที่เดียวกับเครื่อง · R2 ถ้าอยากจ่ายตามใช้จริง
- ดูขนาดไฟล์ตอนนี้ได้จากผลรัน "ดูเฉย ๆ" ในข้อ 4 (บอกจำนวน MB)
- ถังไฟล์จริงกับถังสำรอง (`BACKUP_BUCKET`) ต้อง **คนละถัง** และถังสำรองควรอยู่คนละ region (คิดเงินเพิ่ม)
- ข้อมูลพนักงานจะออกไปอยู่นอกประเทศไทย ให้เจ้าของระบบรับทราบ (PDPA)

สิ่งที่ต้องทำในหน้าเว็บผู้ให้บริการ
1. สร้างถังแบบ **private** (ห้ามเปิดสาธารณะ)
2. สร้าง access key ที่ใช้ได้เฉพาะถังนี้
3. ตั้ง CORS: Origin = `https://<โดเมนแอป>` · Method = `GET`, `HEAD` · Header = `*`
   (ไม่ตั้ง = รูปยังขึ้น แต่แก้ไข/แนบต่อ/พรีวิวบางอย่างจะใช้ไม่ได้)

## 2. ซ้อมก่อน (WSL หรือเครื่องทดสอบ ไม่ต้องซื้ออะไร)

```bash
bash deploy/rehearse-storage-local.sh           # ที่เก็บปลอมในหน่วยความจำ
bash deploy/rehearse-storage-local.sh --minio   # MinIO สองตัวใน Docker
```

## 3. เตรียมบนเครื่องจริง

ดีพอยโค้ดรุ่นนี้ก่อน (`sudo -u smartboss bash deploy/release.sh`) แล้วสร้างไฟล์ค่าของถังใหม่

```bash
sudo install -m 600 /dev/null /root/storage-new.env
sudo nano /root/storage-new.env
```

```
S3_NEW_BUCKET=<ชื่อถัง>
S3_NEW_ENDPOINT=https://sgp1.digitaloceanspaces.com     # R2: https://<account_id>.r2.cloudflarestorage.com
S3_NEW_REGION=us-east-1                                 # R2: auto
S3_NEW_ACCESS_KEY_ID=
S3_NEW_SECRET_ACCESS_KEY=
```

Endpoint ของ Spaces ใส่แบบไม่มีชื่อถังนำหน้า · `sgp1` ให้เปลี่ยนตาม region ที่เลือก

เปิด shell ที่โหลดค่าทั้งสองไฟล์ (ใช้กับทุกคำสั่งในข้อ 4)

```bash
sudo -i
set -a; . /etc/smartboss/smartboss.env; . /root/storage-new.env; set +a
cd /opt/smartboss
```

## 4. คืนที่ย้าย

**4.1 ตรวจถังใหม่** ต้องขึ้น ✓ ทุกข้อ ไม่ผ่านให้หยุด

```bash
node apps/web/scripts/storage-migrate.mjs --check --to=S3_NEW_ --origin=https://<โดเมนแอป>
```

**4.2 คัดลอกระหว่างระบบยังใช้งานอยู่**

```bash
node apps/web/scripts/storage-migrate.mjs --from=S3_ --to=S3_NEW_            # ดูเฉย ๆ
node apps/web/scripts/storage-migrate.mjs --from=S3_ --to=S3_NEW_ --apply    # คัดลอก หยุดกลางคันแล้วสั่งใหม่ได้
node apps/web/scripts/storage-migrate.mjs --from=S3_ --to=S3_NEW_ --verify   # เทียบ sha256 ทุกไฟล์
```

- ถ้า `STORAGE_BUCKET` กับ `S3_BUCKET` เป็นคนละชื่อ ให้รันซ้ำโดยเติม `--from-bucket=<ค่า STORAGE_BUCKET>`
- "มีเฉพาะปลายทาง" ก่อนสลับ = ไฟล์ที่ถูกลบในระบบหลังคัดลอกไปแล้ว ให้ลบในหน้าเว็บผู้ให้บริการเอง (สคริปต์ไม่ลบ)

**4.3 สลับ** สำรองไฟล์ค่าตั้ง แล้วแก้ `/etc/smartboss/smartboss.env`

```bash
cp -p /etc/smartboss/smartboss.env /root/smartboss.env.before-cloud
nano /etc/smartboss/smartboss.env
```

| ตัวแปร | ใส่ค่า |
|---|---|
| `S3_BUCKET` `S3_ENDPOINT` `S3_REGION` `S3_ACCESS_KEY_ID` `S3_SECRET_ACCESS_KEY` | ถังใหม่ |
| `STORAGE_BUCKET` `STORAGE_ENDPOINT` `STORAGE_REGION` `STORAGE_ACCESS_KEY_ID` `STORAGE_SECRET_ACCESS_KEY` | ถังใหม่ (ค่าเดียวกัน) |
| `S3_FALLBACK_BUCKET` `S3_FALLBACK_ENDPOINT` `S3_FALLBACK_REGION` `S3_FALLBACK_ACCESS_KEY_ID` `S3_FALLBACK_SECRET_ACCESS_KEY` | ค่า `S3_*` เดิม (MinIO) |
| `STORAGE_FALLBACK_BUCKET` `STORAGE_FALLBACK_ENDPOINT` `STORAGE_FALLBACK_REGION` `STORAGE_FALLBACK_ACCESS_KEY_ID` `STORAGE_FALLBACK_SECRET_ACCESS_KEY` | ค่า `STORAGE_*` เดิม (MinIO) |

`STORAGE_DRIVER=s3` และ `STORAGE_FORCE_PATH_STYLE=true` คงไว้

```bash
systemctl restart smartboss-web smartboss-api smartboss-worker smartboss-gateway
```

**4.4 เก็บส่วนต่างทันที** (เปิด shell ใหม่ตามข้อ 3 เพื่อโหลดค่าใหม่)

```bash
node apps/web/scripts/storage-migrate.mjs --from=S3_FALLBACK_ --to=S3_ --apply
```

ถ้าถัง `STORAGE_*` คนละชื่อกับ `S3_*` ให้รันอีกรอบด้วย `--from=STORAGE_FALLBACK_ --to=STORAGE_`

"ขัดกัน" = ไฟล์ที่ถังใหม่ใหม่กว่า ไม่ถูกเขียนทับ · แล้วลองในเว็บ: เปิดรูปเก่า อัปโหลดรูปใหม่ ดาวน์โหลด PDF ลิงก์แชร์ สลิป
เปิดรูปในรายงานแล้วกดแก้ไข/วาด และสร้างงานหรือใบแจ้งซ่อมจากรายงานนั้น (สองอย่างหลังใช้ CORS)

**ห้ามปิด MinIO และโดเมน `files.`** ระหว่างที่ยังมี `*_FALLBACK_*`

**4.5 สำรอง** รัน `bash deploy/backup-offsite.sh` หนึ่งรอบ ดูว่าดึงไฟล์จากถังใหม่ได้ (สคริปต์นี้ยังไม่เคยลองกับ Spaces/R2 เป็นต้นทาง)

## 5. ถอยกลับ

1. ใน `smartboss.env` **สลับค่ากัน**: `S3_*` = MinIO, `S3_FALLBACK_*` = คลาวด์ (ทำกับ `STORAGE_*` ด้วย) แล้ว restart
   ไฟล์ทุกตัวเปิดได้ทันที รวมที่อัปโหลดหลังสลับ
2. เปิด shell ใหม่ คัดลอกไฟล์ใหม่กลับ: `node apps/web/scripts/storage-migrate.mjs --from=S3_FALLBACK_ --to=S3_ --apply`
   (ถัง `STORAGE_*` คนละชื่อ: รันอีกรอบด้วย `--from=STORAGE_FALLBACK_ --to=STORAGE_`)
3. ลบ `*_FALLBACK_*` แล้ว restart

**อย่า** เอา `/root/smartboss.env.before-cloud` ทับกลับเฉย ๆ ไฟล์ที่อัปโหลดหลังสลับจะเปิดไม่ได้

## 6. ปิดงาน (หลังใช้ไปสัก 2–4 สัปดาห์)

1. รันข้อ 4.4 อีกครั้ง ต้องคัดลอก 0
2. ลบ `S3_FALLBACK_*` และ `STORAGE_FALLBACK_*` แล้ว restart
3. ลบ `/root/storage-new.env` และ `/root/smartboss.env.before-cloud` (มีรหัสลับของระบบทั้งหมด)
4. ข้อมูลใน MinIO ยังอยู่บนเครื่อง · หลังจากจุดนี้การลบไฟล์ในระบบจะไม่ลบสำเนาเก่าใน MinIO จึงควรลบข้อมูล MinIO เมื่อมั่นใจและมีสำรองแล้ว

## ตัวแปรทั้งหมด

| ชื่อ | ใช้โดย | ความหมาย |
|---|---|---|
| `S3_*` | เว็บ | ที่เก็บหลัก |
| `STORAGE_*` | ระบบบุคคล | ที่เก็บหลัก |
| `S3_FALLBACK_*` | เว็บ | ที่เก็บเก่า อ่านเมื่อที่หลักไม่มีไฟล์ · ลบไฟล์ = ลบทั้งสองที่ |
| `S3_FALLBACK_LOCAL=1` | เว็บ | ที่เก็บเก่าเป็นดิสก์ (`UPLOAD_DIR`) · คัดลอกด้วย `--from-dir=<โฟลเดอร์>` |
| `STORAGE_FALLBACK_*` | ระบบบุคคล | เหมือน `S3_FALLBACK_*` |
| `S3_NEW_*` | สคริปต์ | ถังใหม่ก่อนสลับ |
