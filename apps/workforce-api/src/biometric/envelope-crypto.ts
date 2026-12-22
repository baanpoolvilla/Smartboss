import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from 'node:crypto';

/**
 * การเข้ารหัส template ลายนิ้วมือ — ไม่ใช้ library นอก ใช้เฉพาะ node:crypto
 *
 * มี 2 ชั้น:
 *
 * 1) Vault at rest — envelope encryption
 *    DEK 32 ไบต์สุ่มต่อ record, เข้ารหัส template ด้วย AES-256-GCM
 *    แล้วห่อ DEK ด้วย KEK (AES-256-GCM) ที่มาจาก secrets manager ไม่ใช่ DB
 *    ทำลาย wrapped_dek = crypto-shredding
 *
 * 2) Transport envelope — ECIES แบบ X25519 + SHA-256 KDF + AES-256-GCM
 *    ใช้ทั้งสองทาง: เครื่อง → server (อัปโหลด) และ server → เครื่อง (แจก)
 *    เครื่องใช้กุญแจ Ed25519 เดิม (ไม่ต้องมีกุญแจใหม่ใน NVS): public key แปลงเป็น X25519
 *    ด้วยสูตร birational map ส่วน private key ใช้ SHA-512(seed) ตามที่ libsodium ทำ
 *    (crypto_sign_ed25519_pk_to_curve25519 / crypto_sign_ed25519_sk_to_curve25519)
 *
 *    ซองถูกผูกกับ AAD (เช่น job id + device id + version) กันเอาซองของเครื่องหนึ่งไปเปิดอีกเครื่อง
 *    และกันเล่นซ้ำคนละบริบท; TLS/Cloudflare ที่ปลายทางจึงไม่เห็น template
 */

const GCM_IV = 12;
const GCM_TAG = 16;
const DEK_LEN = 32;
const KDF_LABEL = Buffer.from('smartboss-tpl-v1');
const TRANSPORT_HKDF_INFO = 'smartboss/biometric/transport/v1';

// ---------------------------------------------------------------------------
// Ed25519 → X25519
// ---------------------------------------------------------------------------

const P = 2n ** 255n - 19n;

function mod(a: bigint, m: bigint = P): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function powMod(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  let b = mod(base, modulus);
  let e = exponent;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = mod(result * b, modulus);
    b = mod(b * b, modulus);
    e >>= 1n;
  }
  return result;
}

function leToBigInt(bytes: Uint8Array): bigint {
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) value = (value << 8n) | BigInt(bytes[i] as number);
  return value;
}

function bigIntToLe(value: bigint, length: number): Buffer {
  const out = Buffer.alloc(length);
  let v = value;
  for (let i = 0; i < length; i += 1) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** Ed25519 public key (32 ไบต์ดิบ) → X25519 public key (u = (1+y)/(1-y) mod p) */
export function ed25519PublicToX25519(publicKey: Uint8Array): Buffer {
  if (publicKey.length !== 32) throw new Error('ed25519 public key must be 32 bytes');
  const copy = Buffer.from(publicKey);
  copy[31] = (copy[31] as number) & 0x7f; // ล้าง bit เครื่องหมายของ x
  const y = leToBigInt(copy);
  const denominator = mod(1n - y);
  if (denominator === 0n) throw new Error('invalid ed25519 public key (small order point)');
  const u = mod((1n + y) * powMod(denominator, P - 2n, P));
  return bigIntToLe(u, 32);
}

/**
 * Ed25519 seed (32 ไบต์) → X25519 private key — ตรงกับ libsodium
 * ใช้ในเครื่องทดสอบ/reference เท่านั้น; server ไม่เคยถือ private key ของเครื่อง
 */
export function ed25519SeedToX25519Private(seed: Uint8Array): Buffer {
  if (seed.length !== 32) throw new Error('ed25519 seed must be 32 bytes');
  const h = createHash('sha512').update(seed).digest().subarray(0, 32);
  const k = Buffer.from(h);
  k[0] = (k[0] as number) & 248;
  k[31] = ((k[31] as number) & 127) | 64;
  return k;
}

const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');
const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');

export function x25519PrivateKeyObject(raw: Uint8Array): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, Buffer.from(raw)]),
    format: 'der',
    type: 'pkcs8',
  });
}

export function x25519PublicKeyObject(raw: Uint8Array): KeyObject {
  return createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, Buffer.from(raw)]),
    format: 'der',
    type: 'spki',
  });
}

export function x25519PublicRaw(key: KeyObject): Buffer {
  return Buffer.from(key.export({ format: 'der', type: 'spki' })).subarray(12);
}

// ---------------------------------------------------------------------------
// Transport envelope (ECIES)
// ---------------------------------------------------------------------------

export interface TransportEnvelope {
  v: 1;
  /** ephemeral X25519 public key, base64 */
  epk: string;
  iv: string;
  tag: string;
  ct: string;
}

function deriveTransportKey(epk: Buffer, recipientPk: Buffer, shared: Buffer): Buffer {
  return createHash('sha256')
    .update(KDF_LABEL)
    .update(epk)
    .update(recipientPk)
    .update(shared)
    .digest();
}

/** เข้ารหัสให้ผู้รับที่ถือ X25519 private key ของ `recipientX25519Public` */
export function sealTransport(
  plaintext: Uint8Array,
  recipientX25519Public: Uint8Array,
  aad: string,
): TransportEnvelope {
  const recipient = Buffer.from(recipientX25519Public);
  const { privateKey, publicKey } = generateKeyPairSync('x25519');
  const epk = x25519PublicRaw(publicKey);
  const shared = diffieHellman({
    privateKey,
    publicKey: x25519PublicKeyObject(recipient),
  });
  const key = deriveTransportKey(epk, recipient, shared);
  const iv = randomBytes(GCM_IV);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    v: 1,
    epk: epk.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ct: ct.toString('base64'),
  };
}

/** ถอดซอง — โยน error ถ้า AAD/กุญแจ/ข้อมูลไม่ตรง (GCM authentication ล้มเหลว) */
export function openTransport(
  envelope: TransportEnvelope,
  recipientPrivate: KeyObject,
  recipientPublic: Uint8Array,
  aad: string,
): Buffer {
  if (envelope.v !== 1) throw new Error('unsupported envelope version');
  const epk = Buffer.from(envelope.epk, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ct = Buffer.from(envelope.ct, 'base64');
  if (epk.length !== 32 || iv.length !== GCM_IV || tag.length !== GCM_TAG) {
    throw new Error('malformed envelope');
  }
  const shared = diffieHellman({
    privateKey: recipientPrivate,
    publicKey: x25519PublicKeyObject(epk),
  });
  const key = deriveTransportKey(epk, Buffer.from(recipientPublic), shared);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/**
 * กุญแจ transport ของ server (สำหรับรับอัปโหลดจากเครื่อง) — derive จาก KEK ด้วย HKDF
 * จึงไม่ต้องเก็บ private key เพิ่ม และหมุนไปพร้อม KEK
 */
export function deriveServerTransportKeyPair(kek: Buffer): {
  privateKey: KeyObject;
  publicRaw: Buffer;
} {
  const raw = Buffer.from(hkdfSync('sha256', kek, Buffer.alloc(0), TRANSPORT_HKDF_INFO, 32));
  const k = Buffer.from(raw);
  k[0] = (k[0] as number) & 248;
  k[31] = ((k[31] as number) & 127) | 64;
  const privateKey = x25519PrivateKeyObject(k);
  const publicRaw = x25519PublicRaw(createPublicKey(privateKey));
  return { privateKey, publicRaw };
}

// ---------------------------------------------------------------------------
// Vault at rest
// ---------------------------------------------------------------------------

export interface VaultRecord {
  ciphertext: Buffer;
  wrappedDek: Buffer;
}

function gcmEncrypt(key: Buffer, plaintext: Uint8Array, aad: string): Buffer {
  const iv = randomBytes(GCM_IV);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

function gcmDecrypt(key: Buffer, payload: Uint8Array, aad: string): Buffer {
  const bytes = Buffer.from(payload);
  if (bytes.length < GCM_IV + GCM_TAG) throw new Error('vault payload is truncated');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, GCM_IV));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(bytes.subarray(GCM_IV, GCM_IV + GCM_TAG));
  return Buffer.concat([decipher.update(bytes.subarray(GCM_IV + GCM_TAG)), decipher.final()]);
}

/** AAD ผูกกับ record id + key id: ย้าย ciphertext ข้ามแถวแล้วถอดไม่ได้ */
export function vaultAad(templateId: string, keyId: string): string {
  return `vault|${templateId}|${keyId}`;
}

export function vaultEncrypt(
  plaintext: Uint8Array,
  kek: Buffer,
  keyId: string,
  templateId: string,
): VaultRecord {
  const dek = randomBytes(DEK_LEN);
  try {
    const aad = vaultAad(templateId, keyId);
    return {
      ciphertext: gcmEncrypt(dek, plaintext, aad),
      wrappedDek: gcmEncrypt(kek, dek, aad),
    };
  } finally {
    dek.fill(0);
  }
}

export function vaultDecrypt(
  record: { ciphertext: Uint8Array; wrappedDek: Uint8Array },
  kek: Buffer,
  keyId: string,
  templateId: string,
): Buffer {
  const aad = vaultAad(templateId, keyId);
  const dek = gcmDecrypt(kek, record.wrappedDek, aad);
  try {
    return gcmDecrypt(dek, record.ciphertext, aad);
  } finally {
    dek.fill(0);
  }
}

export function sha256(data: Uint8Array): Buffer {
  return createHash('sha256').update(data).digest();
}

/** ตรวจ bitmap ของ slot (bit i = slot i มี template) */
export function slotInBitmap(bitmap: Uint8Array | null | undefined, slot: number): boolean {
  if (bitmap === null || bitmap === undefined) return false;
  const byte = bitmap[slot >> 3];
  if (byte === undefined) return false;
  return ((byte >> (slot & 7)) & 1) === 1;
}

export function bitmapSlots(bitmap: Uint8Array, capacity: number): number[] {
  const slots: number[] = [];
  for (let slot = 0; slot < capacity; slot += 1) if (slotInBitmap(bitmap, slot)) slots.push(slot);
  return slots;
}
