import { R12F25FeatureFlagsService } from '../../libraries/nestjs-libraries/src/prod/batch5/r12_f25_feature_flags.service';
import { R12F25FeatureFlagsController } from '../../apps/backend/src/api/routes/prod-batch5/r12-f25.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F25 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F25FeatureFlagsService and R12F25FeatureFlagsController cleanly', () => {
    const service = new R12F25FeatureFlagsService(mockPrisma);
    const controller = new R12F25FeatureFlagsController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
