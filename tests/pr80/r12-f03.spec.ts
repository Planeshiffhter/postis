import { R12F03ShortFormVideoGenService } from '../../libraries/nestjs-libraries/src/prod/batch1/r12_f03_short_form_video_gen.service';
import { R12F03ShortFormVideoGenController } from '../../apps/backend/src/api/routes/prod-batch1/r12-f03.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F03 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F03ShortFormVideoGenService and R12F03ShortFormVideoGenController cleanly', () => {
    const service = new R12F03ShortFormVideoGenService(mockPrisma);
    const controller = new R12F03ShortFormVideoGenController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
