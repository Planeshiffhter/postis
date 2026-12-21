import { R12F77TauriOfflineSyncService } from '../../libraries/nestjs-libraries/src/prod/batch16/r12_f77_tauri_offline_sync.service';
import { R12F77TauriOfflineSyncController } from '../../apps/backend/src/api/routes/prod-batch16/r12-f77.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F77 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F77TauriOfflineSyncService and R12F77TauriOfflineSyncController cleanly', () => {
    const service = new R12F77TauriOfflineSyncService(mockPrisma);
    const controller = new R12F77TauriOfflineSyncController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
