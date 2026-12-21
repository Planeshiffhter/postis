import { R12F56WormArchiveService } from '../../libraries/nestjs-libraries/src/prod/batch12/r12_f56_worm_archive.service';
import { R12F56WormArchiveController } from '../../apps/backend/src/api/routes/prod-batch12/r12-f56.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F56 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F56WormArchiveService and R12F56WormArchiveController cleanly', () => {
    const service = new R12F56WormArchiveService(mockPrisma);
    const controller = new R12F56WormArchiveController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
