import { R12F48ExecGhostwritingService } from '../../libraries/nestjs-libraries/src/prod/batch10/r12_f48_exec_ghostwriting.service';
import { R12F48ExecGhostwritingController } from '../../apps/backend/src/api/routes/prod-batch10/r12-f48.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F48 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F48ExecGhostwritingService and R12F48ExecGhostwritingController cleanly', () => {
    const service = new R12F48ExecGhostwritingService(mockPrisma);
    const controller = new R12F48ExecGhostwritingController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
