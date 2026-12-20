import { R12F10AiRouterDlpService } from '../../libraries/nestjs-libraries/src/prod/batch2/r12_f10_ai_router_dlp.service';
import { R12F10AiRouterDlpController } from '../../apps/backend/src/api/routes/prod-batch2/r12-f10.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F10 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F10AiRouterDlpService and R12F10AiRouterDlpController cleanly', () => {
    const service = new R12F10AiRouterDlpService(mockPrisma);
    const controller = new R12F10AiRouterDlpController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
