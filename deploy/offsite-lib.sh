# ส่วนกลางของการสำรองออกนอกเครื่อง — ใช้โดย backup.sh · backup-offsite.sh · setup-backup-bucket.sh (source เท่านั้น ไม่รันตรง)
#
# ใช้ rclone ผ่าน Docker (ไม่ต้องติดตั้งเพิ่ม) กับที่เก็บแบบ S3 ของผู้ให้บริการไหนก็ได้
#   BACKUP_BUCKET               ชื่อบัคเก็ต (DigitalOcean Spaces = ชื่อ Space)
#   BACKUP_ENDPOINT             เช่น https://blr1.digitaloceanspaces.com — เลือกคนละ Region กับเครื่อง
#   BACKUP_ACCESS_KEY_ID        กุญแจของบัคเก็ตปลายทาง
#   BACKUP_SECRET_ACCESS_KEY
#   RCLONE_NETWORK              (ไม่ต้องตั้ง) network ของ Docker เมื่อปลายทางอยู่ในคอนเทนเนอร์ ใช้ตอนซ้อม
#   BACKUP_PASSPHRASE_FILE      ไฟล์รหัสเข้ารหัสก่อนส่ง · ต้องจดเก็บไว้นอกเครื่องด้วย หายแล้วกู้ไม่ได้
#
# แนะนำ: ออกกุญแจที่ใช้ได้เฉพาะบัคเก็ตนี้ หรือใช้ปลายทางที่ล็อกห้ามลบได้ (object lock)
#        เพราะคนที่ยึดเครื่องได้จะได้กุญแจนี้ไปด้วย และลบข้อมูลสำรองได้

offsite_check() {
  : "${BACKUP_BUCKET:?ไม่ได้ตั้ง BACKUP_BUCKET — สำรองในเครื่องอย่างเดียวไม่ช่วยเมื่อเครื่องเสีย}"
  : "${BACKUP_ENDPOINT:?ไม่ได้ตั้ง BACKUP_ENDPOINT}"
  : "${BACKUP_ACCESS_KEY_ID:?ไม่ได้ตั้ง BACKUP_ACCESS_KEY_ID}"
  : "${BACKUP_SECRET_ACCESS_KEY:?ไม่ได้ตั้ง BACKUP_SECRET_ACCESS_KEY}"
  [ -s "${BACKUP_PASSPHRASE_FILE:-}" ] || { echo "ต้องตั้ง BACKUP_PASSPHRASE_FILE ให้ชี้ไฟล์ที่มีรหัส — ไม่ส่งข้อมูลออกแบบไม่เข้ารหัส" >&2; return 1; }
  # ค่าตั้งของ rclone ส่งผ่าน env ล้วน ไม่เขียนไฟล์ และไม่โผล่ใน ps
  export RCLONE_CONFIG_OFF_TYPE=s3 RCLONE_CONFIG_OFF_PROVIDER=Other
  export RCLONE_CONFIG_OFF_ENDPOINT="$BACKUP_ENDPOINT"
  export RCLONE_CONFIG_OFF_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY_ID"
  export RCLONE_CONFIG_OFF_SECRET_ACCESS_KEY="$BACKUP_SECRET_ACCESS_KEY"
}

# rc <โฟลเดอร์ในเครื่องที่จะอ่าน หรือ -> <คำสั่ง rclone ...>   (ในคำสั่งอ้างโฟลเดอร์นั้นว่า /src)
rc() {
  local src=$1; shift
  local names=() v
  for v in $(compgen -e | grep '^RCLONE_CONFIG_'); do names+=(-e "$v"); done
  local mount=()
  [ "$src" = - ] || mount=(-v "$src:/src:ro")
  local net=()
  [ -z "${RCLONE_NETWORK:-}" ] || net=(--network "$RCLONE_NETWORK")
  docker run --rm "${net[@]}" "${names[@]}" "${mount[@]}" "${RCLONE_IMAGE:-rclone/rclone:1}" --s3-no-check-bucket "$@"
}

# เข้ารหัส AES-256 (ต้นทางเป็น /dev/stdin ได้) ก่อนส่ง · ถอด: openssl enc -d -aes-256-cbc -pbkdf2 -pass file:backup.pass -in x.enc -out x
offsite_encrypt() { openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -out "$2" < "$1"; }
