import { R12F26EmailEdgeService } from '../../libraries/nestjs-libraries/src/prod/batch6/r12_f26_email_edge.service';
import { R12F26EmailEdgeController } from '../../apps/backend/src/api/routes/prod-batch6/r12-f26.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F26 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F26EmailEdgeService and R12F26EmailEdgeController cleanly', () => {
    const service = new R12F26EmailEdgeService(mockPrisma);
    const controller = new R12F26EmailEdgeController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
