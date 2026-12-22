import { createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  bitmapSlots,
  deriveServerTransportKeyPair,
  ed25519PublicToX25519,
  ed25519SeedToX25519Private,
  openTransport,
  sealTransport,
  sha256,
  slotInBitmap,
  vaultDecrypt,
  vaultEncrypt,
  x25519PrivateKeyObject,
  x25519PublicRaw,
} from './envelope-crypto';

/** เครื่องจำลอง: กุญแจ Ed25519 จริง + แปลงเป็น X25519 แบบเดียวกับ libsodium บน firmware */
function fakeDeviceKeys() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const seed = Buffer.from(privateKey.export({ format: 'der', type: 'pkcs8' })).subarray(16);
  const edPublic = Buffer.from(publicKey.export({ format: 'der', type: 'spki' })).subarray(12);
  const xPrivate = x25519PrivateKeyObject(ed25519SeedToX25519Private(seed));
  const xPublic = x25519PublicRaw(createPublicKey(xPrivate));
  return { edPublic, xPrivate, xPublic };
}

describe('Ed25519 → X25519 conversion', () => {
  it('public key conversion matches the private-key-side derivation (libsodium-compatible)', () => {
    for (let i = 0; i < 25; i += 1) {
      const keys = fakeDeviceKeys();
      expect(ed25519PublicToX25519(keys.edPublic).equals(keys.xPublic)).toBe(true);
    }
  });

  it('rejects wrong-length input', () => {
    expect(() => ed25519PublicToX25519(Buffer.alloc(31))).toThrow();
    expect(() => ed25519SeedToX25519Private(Buffer.alloc(31))).toThrow();
  });
});

describe('transport envelope', () => {
  const template = randomBytes(512);

  it('round-trips between server and a device that only holds its Ed25519 key', () => {
    const device = fakeDeviceKeys();
    const recipient = ed25519PublicToX25519(device.edPublic);
    const envelope = sealTransport(template, recipient, 'dl|job|dev|tpl|1');
    const opened = openTransport(envelope, device.xPrivate, recipient, 'dl|job|dev|tpl|1');
    expect(opened.equals(template)).toBe(true);
  });

  it('never contains the plaintext template', () => {
    const device = fakeDeviceKeys();
    const envelope = sealTransport(template, ed25519PublicToX25519(device.edPublic), 'a');
    expect(JSON.stringify(envelope)).not.toContain(template.toString('base64'));
  });

  it('cannot be opened by another device', () => {
    const a = fakeDeviceKeys();
    const b = fakeDeviceKeys();
    const recipient = ed25519PublicToX25519(a.edPublic);
    const envelope = sealTransport(template, recipient, 'aad');
    expect(() => openTransport(envelope, b.xPrivate, ed25519PublicToX25519(b.edPublic), 'aad')).toThrow();
  });

  it('is bound to its context (AAD)', () => {
    const device = fakeDeviceKeys();
    const recipient = ed25519PublicToX25519(device.edPublic);
    const envelope = sealTransport(template, recipient, 'dl|job-1|dev');
    expect(() => openTransport(envelope, device.xPrivate, recipient, 'dl|job-2|dev')).toThrow();
  });

  it('detects tampering', () => {
    const device = fakeDeviceKeys();
    const recipient = ed25519PublicToX25519(device.edPublic);
    const envelope = sealTransport(template, recipient, 'aad');
    const ct = Buffer.from(envelope.ct, 'base64');
    ct[0] = (ct[0] as number) ^ 1;
    expect(() =>
      openTransport({ ...envelope, ct: ct.toString('base64') }, device.xPrivate, recipient, 'aad'),
    ).toThrow();
  });

  it('server transport key is stable per KEK and differs across KEKs', () => {
    const kek = randomBytes(32);
    const one = deriveServerTransportKeyPair(kek);
    const two = deriveServerTransportKeyPair(kek);
    expect(one.publicRaw.equals(two.publicRaw)).toBe(true);
    expect(deriveServerTransportKeyPair(randomBytes(32)).publicRaw.equals(one.publicRaw)).toBe(false);

    const envelope = sealTransport(template, one.publicRaw, 'ul|n|d');
    expect(openTransport(envelope, one.privateKey, one.publicRaw, 'ul|n|d').equals(template)).toBe(true);
  });
});

describe('vault at rest', () => {
  const kek = randomBytes(32);
  const template = randomBytes(512);

  it('round-trips and stores no plaintext', () => {
    const record = vaultEncrypt(template, kek, 'v1', 'tpl-1');
    expect(record.ciphertext.includes(template.subarray(0, 32))).toBe(false);
    expect(vaultDecrypt(record, kek, 'v1', 'tpl-1').equals(template)).toBe(true);
  });

  it('uses a fresh DEK per record', () => {
    const a = vaultEncrypt(template, kek, 'v1', 'tpl-1');
    const b = vaultEncrypt(template, kek, 'v1', 'tpl-1');
    expect(a.wrappedDek.equals(b.wrappedDek)).toBe(false);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });

  it('rejects the wrong KEK, wrong record id and wrong key id', () => {
    const record = vaultEncrypt(template, kek, 'v1', 'tpl-1');
    expect(() => vaultDecrypt(record, randomBytes(32), 'v1', 'tpl-1')).toThrow();
    expect(() => vaultDecrypt(record, kek, 'v1', 'tpl-2')).toThrow();
    expect(() => vaultDecrypt(record, kek, 'v2', 'tpl-1')).toThrow();
  });

  it('cannot be decrypted once the wrapped DEK is destroyed (crypto-shredding)', () => {
    const record = vaultEncrypt(template, kek, 'v1', 'tpl-1');
    expect(() =>
      vaultDecrypt({ ciphertext: record.ciphertext, wrappedDek: randomBytes(60) }, kek, 'v1', 'tpl-1'),
    ).toThrow();
  });
});

describe('helpers', () => {
  it('sha256 is stable', () => {
    expect(sha256(Buffer.from('abc')).toString('hex')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('reads the slot bitmap (bit i of byte i>>3)', () => {
    const bitmap = Buffer.alloc(4);
    bitmap[0] = 0b00000101; // slot 0, 2
    bitmap[2] = 0b10000000; // slot 23
    expect(slotInBitmap(bitmap, 0)).toBe(true);
    expect(slotInBitmap(bitmap, 1)).toBe(false);
    expect(slotInBitmap(bitmap, 23)).toBe(true);
    expect(slotInBitmap(bitmap, 99)).toBe(false);
    expect(slotInBitmap(null, 0)).toBe(false);
    expect(bitmapSlots(bitmap, 32)).toEqual([0, 2, 23]);
  });
});
