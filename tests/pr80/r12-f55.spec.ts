import { R12F55CompetitorSovService } from '../../libraries/nestjs-libraries/src/prod/batch11/r12_f55_competitor_sov.service';
import { R12F55CompetitorSovController } from '../../apps/backend/src/api/routes/prod-batch11/r12-f55.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F55 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F55CompetitorSovService and R12F55CompetitorSovController cleanly', () => {
    const service = new R12F55CompetitorSovService(mockPrisma);
    const controller = new R12F55CompetitorSovController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
