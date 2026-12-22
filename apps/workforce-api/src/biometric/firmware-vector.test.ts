import { readFileSync } from 'node:fs';
import { createPublicKey, createPrivateKey } from 'node:crypto';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ed25519PublicToX25519,
  ed25519SeedToX25519Private,
  openTransport,
  sha256,
  x25519PrivateKeyObject,
  x25519PublicRaw,
} from './envelope-crypto';

/**
 * ตรวจว่าเวกเตอร์ที่ฝังในเฟิร์มแวร์ (selftest_vector.h) ยังถอดได้ด้วยโค้ดฝั่ง server
 * — ถ้าใครแก้สูตรเข้ารหัสฝั่ง server แต่ลืมสร้างเวกเตอร์ใหม่ เฟิร์มแวร์จะ self-test ไม่ผ่านบนเครื่องจริง
 * test นี้จับให้ก่อน (ข้อมูลทั้งหมดเป็นค่าทดสอบสังเคราะห์)
 */
const HEADER = join(__dirname, '../../../../attendance/ESP/smartboss_fingerprint/selftest_vector.h');

function bytesOf(src: string, name: string): Buffer {
  const m = new RegExp(`${name}\\[\\d+\\] = \\{([^}]*)\\}`).exec(src);
  if (!m) throw new Error(`missing ${name}`);
  return Buffer.from((m[1] ?? '').split(',').map((x) => Number.parseInt(x.trim(), 16)));
}
function strOf(src: string, name: string): string {
  const m = new RegExp(`${name}\\[\\] = "([^"]*)"`).exec(src);
  if (!m) throw new Error(`missing ${name}`);
  return m[1] ?? '';
}

describe('firmware self-test vector', () => {
  it('decrypts with the same primitives the firmware uses and matches the recorded plaintext hash', () => {
    const src = readFileSync(HEADER, 'utf8');
    const seed = bytesOf(src, 'ST_SEED');
    const plain = bytesOf(src, 'ST_PLAIN');

    const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
    const edPublic = createPublicKey(createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }))
      .export({ format: 'der', type: 'spki' })
      .subarray(12);
    const xPriv = x25519PrivateKeyObject(ed25519SeedToX25519Private(seed));
    const xPub = x25519PublicRaw(createPublicKey(xPriv));
    // libsodium crypto_sign_ed25519_pk_to_curve25519 บนเฟิร์มแวร์ต้องได้ค่าเดียวกับฝั่ง private
    expect(ed25519PublicToX25519(edPublic).equals(xPub)).toBe(true);

    const opened = openTransport(
      {
        v: 1,
        epk: strOf(src, 'ST_EPK'),
        iv: strOf(src, 'ST_IV'),
        tag: strOf(src, 'ST_TAG'),
        ct: strOf(src, 'ST_CT'),
      },
      xPriv,
      xPub,
      strOf(src, 'ST_AAD'),
    );
    expect(opened.equals(plain)).toBe(true);
    expect(sha256(opened).equals(bytesOf(src, 'ST_PLAIN_SHA256'))).toBe(true);
  });

  it('refuses the vector under a different AAD (binding is enforced)', () => {
    const src = readFileSync(HEADER, 'utf8');
    const seed = bytesOf(src, 'ST_SEED');
    const xPriv = x25519PrivateKeyObject(ed25519SeedToX25519Private(seed));
    const xPub = x25519PublicRaw(createPublicKey(xPriv));
    expect(() =>
      openTransport(
        { v: 1, epk: strOf(src, 'ST_EPK'), iv: strOf(src, 'ST_IV'), tag: strOf(src, 'ST_TAG'), ct: strOf(src, 'ST_CT') },
        xPriv,
        xPub,
        'wrong-aad',
      ),
    ).toThrow();
  });
});
