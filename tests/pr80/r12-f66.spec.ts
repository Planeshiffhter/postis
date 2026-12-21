import { R12F66WcagAltCaptionService } from '../../libraries/nestjs-libraries/src/prod/batch14/r12_f66_wcag_alt_caption.service';
import { R12F66WcagAltCaptionController } from '../../apps/backend/src/api/routes/prod-batch14/r12-f66.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F66 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F66WcagAltCaptionService and R12F66WcagAltCaptionController cleanly', () => {
    const service = new R12F66WcagAltCaptionService(mockPrisma);
    const controller = new R12F66WcagAltCaptionController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
