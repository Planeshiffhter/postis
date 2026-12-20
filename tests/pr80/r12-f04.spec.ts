import { R12F04CreativeAbTestingService } from '../../libraries/nestjs-libraries/src/prod/batch1/r12_f04_creative_ab_testing.service';
import { R12F04CreativeAbTestingController } from '../../apps/backend/src/api/routes/prod-batch1/r12-f04.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F04 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F04CreativeAbTestingService and R12F04CreativeAbTestingController cleanly', () => {
    const service = new R12F04CreativeAbTestingService(mockPrisma);
    const controller = new R12F04CreativeAbTestingController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
