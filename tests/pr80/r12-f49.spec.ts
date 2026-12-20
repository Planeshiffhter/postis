import { R12F49ThreadCarouselCompilerService } from '../../libraries/nestjs-libraries/src/prod/batch10/r12_f49_thread_compiler.service';
import { R12F49ThreadCarouselCompilerController } from '../../apps/backend/src/api/routes/prod-batch10/r12-f49.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F49 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F49ThreadCarouselCompilerService and R12F49ThreadCarouselCompilerController cleanly', () => {
    const service = new R12F49ThreadCarouselCompilerService(mockPrisma);
    const controller = new R12F49ThreadCarouselCompilerController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
