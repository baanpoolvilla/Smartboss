# 05 · ฮาร์ดแวร์และการต่อสาย (เหมือนเดิมทุกเครื่อง)

| รายการ | ค่า |
|---|---|
| Board | ESP32 Dev Module · Flash 4MB · Partition **Huge APP (3MB No OTA/1MB SPIFFS)** |
| AS608 | RX ของ ESP32 = GPIO16, TX = GPIO17, baud 57600, ไฟ 3.3V |
| LCD I2C 16×2 | SDA = GPIO21, SCL = GPIO22 (สแกนหา address เอง 0x27/0x3F/…) |
| Passive buzzer | GPIO25 (PWM) |
| Serial Monitor | 115200 |

หมายเหตุ: `FP_TX` ในโค้ดคือขา ESP32 ที่ส่งไป **RX ของเซนเซอร์** — ต่อสายไขว้ตามปกติ (ESP32 GPIO17 → เซนเซอร์ RX, เซนเซอร์ TX → ESP32 GPIO16)
