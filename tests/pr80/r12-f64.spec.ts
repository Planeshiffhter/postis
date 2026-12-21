import { R12F64NewsletterRepurposerService } from '../../libraries/nestjs-libraries/src/prod/batch13/r12_f64_newsletter_repurposer.service';
import { R12F64NewsletterRepurposerController } from '../../apps/backend/src/api/routes/prod-batch13/r12-f64.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F64 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F64NewsletterRepurposerService and R12F64NewsletterRepurposerController cleanly', () => {
    const service = new R12F64NewsletterRepurposerService(mockPrisma);
    const controller = new R12F64NewsletterRepurposerController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
