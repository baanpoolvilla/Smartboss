# ย้ายข้อมูลไปดิสก์ที่เข้ารหัส (DigitalOcean Volume) — TOR แถว 128

ดิสก์ในตัว Droplet ไม่เข้ารหัส ส่วน Volume เข้ารหัสให้
ย้ายฐานข้อมูล ไฟล์แนบ กุญแจ HTTPS (`/var/lib/docker/volumes`) และไฟล์สำรอง (`/var/backups/smartboss`)
ชื่อ volume ของ Docker และ `docker-compose.yml` ไม่เปลี่ยน

> ยังไม่เคยรันจริง · ทำช่วงไม่มีคนใช้ · ระบบหยุดราว 5–15 นาที · ทำทีละข้อ ข้อไหนขึ้นผิดพลาดให้หยุด

**ที่ยังอยู่บนดิสก์เดิม:** โค้ด, log และ `/etc/smartboss/smartboss.env` (มีกุญแจเข้ารหัส)

## 0. ก่อนเริ่ม (ในหน้าเว็บ DigitalOcean)
1. Droplet → Snapshots → ถ่าย Snapshot หนึ่งชุด (ใช้ย้อนถ้าพลาด)
2. Volumes → Create Volume · ชื่อ `smartboss-data` · 50 GB ขึ้นไป · Region เดียวกับเครื่อง (sgp1) · ต่อเข้า `smartboss-prod` · เลือก **Manually format & mount** · มีค่าบริการรายเดือนเพิ่ม

## 1. เตรียมดิสก์ (ระบบยังทำงานอยู่)
```bash
DEV=/dev/disk/by-id/scsi-0DO_Volume_smartboss-data
ls -l $DEV && blkid $DEV
```
`blkid` ต้อง **ไม่แสดงอะไร** (ดิสก์เปล่า) ถ้าแสดงว่ามีระบบไฟล์อยู่แล้ว ห้ามฟอร์แมต

```bash
mkfs.ext4 $DEV
mkdir -p /mnt/smartboss-data && mount $DEV /mnt/smartboss-data
mkdir -p /mnt/smartboss-data/docker-volumes /mnt/smartboss-data/backups
which rsync || apt-get install -y rsync
rsync -aHAX --numeric-ids /var/lib/docker/volumes/ /mnt/smartboss-data/docker-volumes/
```
รอบนี้คัดลอกไว้ก่อนเพื่อให้ช่วงหยุดระบบสั้น (ไฟล์ฐานข้อมูลยังใช้ไม่ได้จนกว่าจะคัดลอกรอบสองในข้อ 2)

## 2. หยุดระบบและคัดลอกรอบสุดท้าย
```bash
systemctl stop smartboss-web smartboss-api smartboss-gateway smartboss-worker docker.socket docker
rsync -aHAX --numeric-ids --delete /var/lib/docker/volumes/ /mnt/smartboss-data/docker-volumes/ \
&& rsync -aHAX --numeric-ids /var/backups/smartboss/ /mnt/smartboss-data/backups/ \
&& echo COPY-OK
```
ต้องเห็น `COPY-OK` ถ้าไม่เห็น ข้ามไปหัวข้อ "ย้อนกลับ ก่อนข้อ 3"

## 3. สลับมาใช้ดิสก์ใหม่
```bash
mv /var/lib/docker/volumes /var/lib/docker/volumes.old && mkdir /var/lib/docker/volumes
mv /var/backups/smartboss /var/backups/smartboss.old && mkdir /var/backups/smartboss
cp /etc/fstab /etc/fstab.before-volume
cat >> /etc/fstab <<'EOF'
/dev/disk/by-id/scsi-0DO_Volume_smartboss-data /mnt/smartboss-data ext4 defaults,nofail,discard 0 2
/mnt/smartboss-data/docker-volumes /var/lib/docker/volumes none bind,nofail,x-systemd.requires-mounts-for=/mnt/smartboss-data 0 0
/mnt/smartboss-data/backups /var/backups/smartboss none bind,nofail,x-systemd.requires-mounts-for=/mnt/smartboss-data 0 0
EOF
mkdir -p /etc/systemd/system/docker.service.d
printf '[Unit]\nRequiresMountsFor=/var/lib/docker/volumes /var/backups/smartboss\n' > /etc/systemd/system/docker.service.d/volume.conf
systemctl daemon-reload && mount -a
findmnt /var/lib/docker/volumes /var/backups/smartboss
```
`findmnt` ต้องแสดงทั้งสองบรรทัด (ที่มาเป็นดิสก์ `/dev/sda...`) ก่อนไปต่อ
บรรทัด `docker.service.d` กันไม่ให้ระบบขึ้นมาด้วยฐานข้อมูลเปล่าถ้าดิสก์ใหม่ไม่ถูกต่อ

## 4. เปิดระบบและตรวจ
```bash
systemctl start docker && systemctl start smartboss-api smartboss-web smartboss-worker smartboss-gateway
docker ps
systemctl is-active smartboss-web smartboss-api smartboss-worker smartboss-gateway
```
แล้วเปิดเว็บ: ล็อกอินได้ · เห็นข้อมูลล่าสุด · เปิดรูป/ใบเสร็จเก่าได้
รีบูตหนึ่งครั้ง (`reboot`) แล้วตรวจซ้ำ

## ย้อนกลับ
**ก่อนข้อ 3** (ยังไม่ได้ย้ายอะไร):
```bash
systemctl start docker && systemctl start smartboss-api smartboss-web smartboss-worker smartboss-gateway
```
**หลังข้อ 3** (ข้อมูลที่บันทึกหลังเปิดระบบในข้อ 4 จะไม่กลับมาด้วย):
```bash
systemctl stop smartboss-web smartboss-api smartboss-gateway smartboss-worker docker.socket docker
umount /var/lib/docker/volumes /var/backups/smartboss
cp /etc/fstab.before-volume /etc/fstab
rm /etc/systemd/system/docker.service.d/volume.conf && systemctl daemon-reload
rmdir /var/lib/docker/volumes /var/backups/smartboss
mv /var/lib/docker/volumes.old /var/lib/docker/volumes
mv /var/backups/smartboss.old /var/backups/smartboss
systemctl start docker && systemctl start smartboss-api smartboss-web smartboss-worker smartboss-gateway
```

## หลังใช้งานปกติราวหนึ่งสัปดาห์
ลบสำเนาเก่าบนดิสก์ที่ไม่เข้ารหัส (ลบแล้วย้อนแบบข้างบนไม่ได้อีก):
`/var/lib/docker/volumes.old` และ `/var/backups/smartboss.old`
การลบไฟล์ธรรมดาไม่ได้ล้างข้อมูลบนดิสก์จริง ถ้าผู้ตรวจรับเข้มข้อนี้ ให้ย้ายไป Droplet ใหม่ที่ไม่เคยมีข้อมูลบนดิสก์ในตัว

## หลักฐานสำหรับผู้ตรวจรับ
ภาพหน้า Volume ในหน้าเว็บ + ผล `findmnt /var/lib/docker/volumes`
อ้างอิง: <https://docs.digitalocean.com/products/volumes/details/features>
