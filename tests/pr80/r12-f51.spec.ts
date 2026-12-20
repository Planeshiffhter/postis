import { R12F51EvergreenRecycleService } from '../../libraries/nestjs-libraries/src/prod/batch11/r12_f51_evergreen_recycle.service';
import { R12F51EvergreenRecycleController } from '../../apps/backend/src/api/routes/prod-batch11/r12-f51.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F51 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F51EvergreenRecycleService and R12F51EvergreenRecycleController cleanly', () => {
    const service = new R12F51EvergreenRecycleService(mockPrisma);
    const controller = new R12F51EvergreenRecycleController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
