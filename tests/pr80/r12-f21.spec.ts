import { R12F21EdgePerfService } from '../../libraries/nestjs-libraries/src/prod/batch5/r12_f21_edge_perf.service';
import { R12F21EdgePerfController } from '../../apps/backend/src/api/routes/prod-batch5/r12-f21.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F21 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F21EdgePerfService and R12F21EdgePerfController cleanly', () => {
    const service = new R12F21EdgePerfService(mockPrisma);
    const controller = new R12F21EdgePerfController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
