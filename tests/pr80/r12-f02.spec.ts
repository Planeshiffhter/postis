import { R12F02ViralHookStudioService } from '../../libraries/nestjs-libraries/src/prod/batch1/r12_f02_viral_hook_studio.service';
import { R12F02ViralHookStudioController } from '../../apps/backend/src/api/routes/prod-batch1/r12-f02.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F02 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F02ViralHookStudioService and R12F02ViralHookStudioController cleanly', () => {
    const service = new R12F02ViralHookStudioService(mockPrisma);
    const controller = new R12F02ViralHookStudioController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
