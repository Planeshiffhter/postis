import { R12F31SovereignDeployService } from '../../libraries/nestjs-libraries/src/prod/batch7/r12_f31_sovereign_deploy.service';
import { R12F31SovereignDeployController } from '../../apps/backend/src/api/routes/prod-batch7/r12-f31.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F31 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F31SovereignDeployService and R12F31SovereignDeployController cleanly', () => {
    const service = new R12F31SovereignDeployService(mockPrisma);
    const controller = new R12F31SovereignDeployController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
