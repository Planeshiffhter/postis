import { R12F05SocialInboxTriageService } from '../../libraries/nestjs-libraries/src/prod/batch1/r12_f05_social_inbox_triage.service';
import { R12F05SocialInboxTriageController } from '../../apps/backend/src/api/routes/prod-batch1/r12-f05.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F05 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F05SocialInboxTriageService and R12F05SocialInboxTriageController cleanly', () => {
    const service = new R12F05SocialInboxTriageService(mockPrisma);
    const controller = new R12F05SocialInboxTriageController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
