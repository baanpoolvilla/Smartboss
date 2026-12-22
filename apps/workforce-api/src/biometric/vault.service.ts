import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '@workforce/config';
import type { TransportEnvelope } from '@workforce/contracts';
import { AppError } from '@workforce/domain';
import type { KeyObject } from 'node:crypto';
import { APP_CONFIG } from '../shared/tokens';
import {
  deriveServerTransportKeyPair,
  ed25519PublicToX25519,
  openTransport,
  sealTransport,
  sha256,
  vaultDecrypt,
  vaultEncrypt,
} from './envelope-crypto';

const MAX_TEMPLATE_BYTES = 4096;

/**
 * Key management ของ biometric vault
 *
 *  - KEK มาจาก env (secrets manager) แยกจาก FIELD_ENCRYPTION_KEY และไม่อยู่ใน DB
 *  - หมุนกุญแจ: ตั้ง BIOMETRIC_VAULT_KEY ใหม่ + ย้ายตัวเก่าไป _PREVIOUS แล้ว record เก่ายังถอดได้
 *    (key_id เก็บต่อ record) — record ใหม่ใช้กุญแจปัจจุบันเสมอ
 *  - ไม่มี method ไหนคืน/พิมพ์ KEK หรือ template; ผู้เรียกต้องไม่ log ค่าที่ได้
 */
@Injectable()
export class BiometricVaultService {
  private readonly keyring = new Map<string, Buffer>();
  private readonly currentKeyId: string;
  private readonly transport: { privateKey: KeyObject; publicRaw: Buffer } | null;
  readonly featureEnabled: boolean;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.featureEnabled = config.BIOMETRIC_SYNC_ENABLED;
    this.currentKeyId = config.BIOMETRIC_VAULT_KEY_ID;
    if (config.BIOMETRIC_VAULT_KEY !== undefined) {
      const kek = Buffer.from(config.BIOMETRIC_VAULT_KEY, 'base64');
      this.keyring.set(this.currentKeyId, kek);
      this.transport = deriveServerTransportKeyPair(kek);
    } else {
      this.transport = null;
    }
    if (
      config.BIOMETRIC_VAULT_KEY_PREVIOUS !== undefined &&
      config.BIOMETRIC_VAULT_KEY_PREVIOUS_ID !== undefined
    ) {
      this.keyring.set(
        config.BIOMETRIC_VAULT_KEY_PREVIOUS_ID,
        Buffer.from(config.BIOMETRIC_VAULT_KEY_PREVIOUS, 'base64'),
      );
    }
  }

  /** env เปิด + มีกุญแจ — ยังไม่รวมสวิตช์ระดับบริษัท */
  get isOperational(): boolean {
    return this.featureEnabled && this.transport !== null;
  }

  private requireCurrentKey(): Buffer {
    const kek = this.keyring.get(this.currentKeyId);
    if (kek === undefined) {
      // ไม่ fallback เป็น plaintext เด็ดขาด
      throw AppError.validation('BIOMETRIC_VAULT_KEY is not configured; vault is unavailable');
    }
    return kek;
  }

  serverTransportPublicKey(): Buffer {
    if (this.transport === null) {
      throw AppError.validation('BIOMETRIC_VAULT_KEY is not configured; vault is unavailable');
    }
    return this.transport.publicRaw;
  }

  /** ถอดซองที่เครื่องเข้ารหัสไว้ให้ server — โยน error ถ้า AAD/ข้อมูลไม่ตรง */
  openUpload(envelope: TransportEnvelope, aad: string): Buffer {
    if (this.transport === null) {
      throw AppError.validation('BIOMETRIC_VAULT_KEY is not configured; vault is unavailable');
    }
    const plaintext = openTransport(envelope, this.transport.privateKey, this.transport.publicRaw, aad);
    if (plaintext.length < 1 || plaintext.length > MAX_TEMPLATE_BYTES) {
      throw AppError.validation('template size is out of range');
    }
    return plaintext;
  }

  store(
    plaintext: Buffer,
    templateId: string,
  ): { ciphertext: Buffer; wrappedDek: Buffer; keyId: string; hash: Buffer; size: number } {
    const kek = this.requireCurrentKey();
    const record = vaultEncrypt(plaintext, kek, this.currentKeyId, templateId);
    return { ...record, keyId: this.currentKeyId, hash: sha256(plaintext), size: plaintext.length };
  }

  load(
    row: { id: string; keyId: string; ciphertext: Uint8Array | null; wrappedDek: Uint8Array | null },
  ): Buffer {
    if (row.ciphertext === null || row.wrappedDek === null) {
      throw AppError.conflict('template has been deleted');
    }
    const kek = this.keyring.get(row.keyId);
    if (kek === undefined) {
      throw AppError.internal(`vault key ${row.keyId} is not available`);
    }
    return vaultDecrypt({ ciphertext: row.ciphertext, wrappedDek: row.wrappedDek }, kek, row.keyId, row.id);
  }

  /** เข้ารหัสให้เครื่องเดียวด้วย public key Ed25519 ของเครื่องนั้น (แปลงเป็น X25519) */
  sealForDevice(devicePublicKey: Uint8Array, plaintext: Buffer, aad: string): TransportEnvelope {
    return sealTransport(plaintext, ed25519PublicToX25519(devicePublicKey), aad);
  }
}
