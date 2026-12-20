import { R12F36GeoReplicationService } from '../../libraries/nestjs-libraries/src/prod/batch8/r12_f36_geo_replication.service';
import { R12F36GeoReplicationController } from '../../apps/backend/src/api/routes/prod-batch8/r12-f36.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F36 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F36GeoReplicationService and R12F36GeoReplicationController cleanly', () => {
    const service = new R12F36GeoReplicationService(mockPrisma);
    const controller = new R12F36GeoReplicationController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
