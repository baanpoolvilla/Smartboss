import { Module } from '@nestjs/common';
import { BiometricController } from './biometric.controller';
import { BiometricRepository } from './biometric.repository';
import { BiometricSyncService } from './biometric-sync.service';
import { BiometricVaultService } from './vault.service';

/**
 * Centralized encrypted biometric sync — ไม่ import DeviceModule/PeopleModule
 * เพื่อให้สองโมดูลนั้น import โมดูลนี้ได้โดยไม่เกิด circular dependency
 */
@Module({
  controllers: [BiometricController],
  providers: [BiometricRepository, BiometricVaultService, BiometricSyncService],
  exports: [BiometricSyncService, BiometricVaultService, BiometricRepository],
})
export class BiometricModule {}
