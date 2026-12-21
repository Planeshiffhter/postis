import { R12F06BrandVoiceApprovalService } from '../../libraries/nestjs-libraries/src/prod/batch2/r12_f06_brand_voice_approval.service';
import { R12F06BrandVoiceApprovalController } from '../../apps/backend/src/api/routes/prod-batch2/r12-f06.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F06 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F06BrandVoiceApprovalService and R12F06BrandVoiceApprovalController cleanly', () => {
    const service = new R12F06BrandVoiceApprovalService(mockPrisma);
    const controller = new R12F06BrandVoiceApprovalController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
