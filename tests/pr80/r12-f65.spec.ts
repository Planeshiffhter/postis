import { R12F65BulkPostSyncService } from '../../libraries/nestjs-libraries/src/prod/batch13/r12_f65_bulk_post_sync.service';
import { R12F65BulkPostSyncController } from '../../apps/backend/src/api/routes/prod-batch13/r12-f65.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F65 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F65BulkPostSyncService and R12F65BulkPostSyncController cleanly', () => {
    const service = new R12F65BulkPostSyncService(mockPrisma);
    const controller = new R12F65BulkPostSyncController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
