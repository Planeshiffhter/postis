import { R12F20BillingEntitlementsService } from '../../libraries/nestjs-libraries/src/prod/batch4/r12_f20_billing_entitlements.service';
import { R12F20BillingEntitlementsController } from '../../apps/backend/src/api/routes/prod-batch4/r12-f20.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F20 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F20BillingEntitlementsService and R12F20BillingEntitlementsController cleanly', () => {
    const service = new R12F20BillingEntitlementsService(mockPrisma);
    const controller = new R12F20BillingEntitlementsController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
