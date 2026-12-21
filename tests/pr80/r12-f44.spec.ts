import { R12F44ProgrammaticVideoService } from '../../libraries/nestjs-libraries/src/prod/batch9/r12_f44_programmatic_video.service';
import { R12F44ProgrammaticVideoController } from '../../apps/backend/src/api/routes/prod-batch9/r12-f44.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F44 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F44ProgrammaticVideoService and R12F44ProgrammaticVideoController cleanly', () => {
    const service = new R12F44ProgrammaticVideoService(mockPrisma);
    const controller = new R12F44ProgrammaticVideoController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
