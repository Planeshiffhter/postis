import { R12F27EnterpriseSsoService } from '../../libraries/nestjs-libraries/src/prod/batch6/r12_f27_enterprise_sso.service';
import { R12F27EnterpriseSsoController } from '../../apps/backend/src/api/routes/prod-batch6/r12-f27.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F27 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F27EnterpriseSsoService and R12F27EnterpriseSsoController cleanly', () => {
    const service = new R12F27EnterpriseSsoService(mockPrisma);
    const controller = new R12F27EnterpriseSsoController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
