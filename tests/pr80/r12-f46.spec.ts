import { R12F46SupportEscalationService } from '../../libraries/nestjs-libraries/src/prod/batch10/r12_f46_support_escalation.service';
import { R12F46SupportEscalationController } from '../../apps/backend/src/api/routes/prod-batch10/r12-f46.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F46 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F46SupportEscalationService and R12F46SupportEscalationController cleanly', () => {
    const service = new R12F46SupportEscalationService(mockPrisma);
    const controller = new R12F46SupportEscalationController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
