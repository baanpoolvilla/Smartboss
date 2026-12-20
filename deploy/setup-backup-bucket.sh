#!/usr/bin/env bash
# สร้างบัคเก็ตสำรองคนละ Region กับ VM (VM อยู่ asia-southeast1) — รันครั้งเดียวจากเครื่องที่มีสิทธิ์ gcloud
#
#   bash deploy/setup-backup-bucket.sh ชื่อบัคเก็ต [region]
#
# เปิด versioning: ไฟล์ที่ถูกทับ/ลบ เก็บรุ่นเก่าไว้อีก 30 วัน · dump ฐานข้อมูลลบเองเมื่ออายุ 35 วัน
# (ไม่ใช้ retention policy เพราะเปิดคู่กับ versioning ไม่ได้ และห้ามเขียนทับ ซึ่งการซิงก์ไฟล์ต้องเขียนทับ)
# กันคนที่ยึดเครื่องได้: ให้ service account ของ VM แค่ roles/storage.objectUser ไม่ให้สิทธิ์แก้ค่าบัคเก็ต
# เข้ารหัสที่ปลายทาง: Cloud Storage ใช้ AES-256 ให้เป็นค่าเริ่มต้น
set -euo pipefail
BUCKET=${1:?ใส่ชื่อบัคเก็ต}
REGION=${2:-asia-southeast2}

gcloud storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update "gs://$BUCKET" --versioning
LIFE=$(mktemp)
cat > "$LIFE" <<'JSON'
{ "rule": [
  { "action": { "type": "Delete" }, "condition": { "age": 35, "matchesPrefix": ["db/", "env/"] } },
  { "action": { "type": "Delete" }, "condition": { "daysSinceNoncurrentTime": 30 } }
] }
JSON
gcloud storage buckets update "gs://$BUCKET" --lifecycle-file="$LIFE"
rm -f "$LIFE"

echo "เสร็จ — ให้ service account ของ VM มีสิทธิ์ roles/storage.objectUser บน gs://$BUCKET"
echo "และ VM ต้องมี access scope ของ storage แบบเขียนได้ (cloud-platform)"
