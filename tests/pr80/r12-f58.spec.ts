import { R12F58AbCreativeLabService } from '../../libraries/nestjs-libraries/src/prod/batch12/r12_f58_ab_creative_lab.service';
import { R12F58AbCreativeLabController } from '../../apps/backend/src/api/routes/prod-batch12/r12-f58.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F58 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F58AbCreativeLabService and R12F58AbCreativeLabController cleanly', () => {
    const service = new R12F58AbCreativeLabService(mockPrisma);
    const controller = new R12F58AbCreativeLabController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
