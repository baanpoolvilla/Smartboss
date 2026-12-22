/*
 * สร้างเวกเตอร์ทดสอบ crypto ให้เฟิร์มแวร์ (selftest_vector.h)
 * ใช้ envelope-crypto.ts ตัวจริงฝั่ง server → ถ้าเฟิร์มแวร์ถอดเวกเตอร์นี้ได้ แปลว่าสูตรตรงกัน
 *
 *   npx tsx apps/workforce-api/tools/gen-firmware-selftest-vector.ts > attendance/ESP/smartboss_fingerprint/selftest_vector.h
 *
 * ข้อมูลทั้งหมดเป็นค่าทดสอบสังเคราะห์ ไม่ใช่กุญแจ/ลายนิ้วมือจริง
 */
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { ed25519PublicToX25519, sealTransport, sha256 } from '../src/biometric/envelope-crypto';

const seed = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1));
const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
const priv = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
const pub = createPublicKey(priv).export({ format: 'der', type: 'spki' }).subarray(12);

const plain = Buffer.from(Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff));
const aad = 'dl|job-selftest|dev-selftest|tpl-selftest|1';
const env = sealTransport(plain, ed25519PublicToX25519(pub), aad);

const arr = (b: Buffer) => Array.from(b).map((x) => '0x' + x.toString(16).padStart(2, '0')).join(', ');
console.log('#pragma once\n// สร้างโดย apps/workforce-api/tools/gen-firmware-selftest-vector.ts — ห้ามแก้ด้วยมือ (ค่าทดสอบสังเคราะห์)');
console.log(`static const uint8_t ST_SEED[32] = { ${arr(seed)} };`);
console.log(`static const uint8_t ST_PLAIN[64] = { ${arr(plain)} };`);
console.log(`static const uint8_t ST_PLAIN_SHA256[32] = { ${arr(sha256(plain))} };`);
console.log(`static const char ST_AAD[] = "${aad}";`);
console.log(`static const char ST_EPK[] = "${env.epk}";`);
console.log(`static const char ST_IV[] = "${env.iv}";`);
console.log(`static const char ST_TAG[] = "${env.tag}";`);
console.log(`static const char ST_CT[] = "${env.ct}";`);
