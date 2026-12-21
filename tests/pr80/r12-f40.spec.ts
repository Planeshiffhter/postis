import { R12F40PlatformIntegrationService } from '../../libraries/nestjs-libraries/src/prod/batch8/r12_f40_platform_integration.service';
import { R12F40PlatformIntegrationController } from '../../apps/backend/src/api/routes/prod-batch8/r12-f40.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F40 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F40PlatformIntegrationService and R12F40PlatformIntegrationController cleanly', () => {
    const service = new R12F40PlatformIntegrationService(mockPrisma);
    const controller = new R12F40PlatformIntegrationController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
