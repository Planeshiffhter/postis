import { R12F01SocialSchedulerService } from '../../libraries/nestjs-libraries/src/prod/batch1/r12_f01_social_scheduler.service';
import { R12F01SocialSchedulerController } from '../../apps/backend/src/api/routes/prod-batch1/r12-f01.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F01 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F01SocialSchedulerService and R12F01SocialSchedulerController cleanly', () => {
    const service = new R12F01SocialSchedulerService(mockPrisma);
    const controller = new R12F01SocialSchedulerController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
