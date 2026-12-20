import { R12F07AttributionUtmSyncService } from '../../libraries/nestjs-libraries/src/prod/batch2/r12_f07_attribution_utm_sync.service';
import { R12F07AttributionUtmSyncController } from '../../apps/backend/src/api/routes/prod-batch2/r12-f07.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F07 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F07AttributionUtmSyncService and R12F07AttributionUtmSyncController cleanly', () => {
    const service = new R12F07AttributionUtmSyncService(mockPrisma);
    const controller = new R12F07AttributionUtmSyncController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
