import { R12F38WebAppSessionService } from '../../libraries/nestjs-libraries/src/prod/batch8/r12_f38_web_app.service';
import { R12F38WebAppSessionController } from '../../apps/backend/src/api/routes/prod-batch8/r12-f38.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F38 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F38WebAppSessionService and R12F38WebAppSessionController cleanly', () => {
    const service = new R12F38WebAppSessionService(mockPrisma);
    const controller = new R12F38WebAppSessionController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
