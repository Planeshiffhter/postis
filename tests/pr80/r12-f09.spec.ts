import { R12F09RebacTenantIsolationService } from '../../libraries/nestjs-libraries/src/prod/batch2/r12_f09_rebac_tenant_isolation.service';
import { R12F09RebacTenantIsolationController } from '../../apps/backend/src/api/routes/prod-batch2/r12-f09.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F09 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F09RebacTenantIsolationService and R12F09RebacTenantIsolationController cleanly', () => {
    const service = new R12F09RebacTenantIsolationService(mockPrisma);
    const controller = new R12F09RebacTenantIsolationController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
