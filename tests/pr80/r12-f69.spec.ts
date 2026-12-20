import { R12F69OAuthTokenHealthService } from '../../libraries/nestjs-libraries/src/prod/batch14/r12_f69_oauth_token_health.service';
import { R12F69OAuthTokenHealthController } from '../../apps/backend/src/api/routes/prod-batch14/r12-f69.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F69 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F69OAuthTokenHealthService and R12F69OAuthTokenHealthController cleanly', () => {
    const service = new R12F69OAuthTokenHealthService(mockPrisma);
    const controller = new R12F69OAuthTokenHealthController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
