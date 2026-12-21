import { R12F29VoiceTtsService } from '../../libraries/nestjs-libraries/src/prod/batch6/r12_f29_voice_tts.service';
import { R12F29VoiceTtsController } from '../../apps/backend/src/api/routes/prod-batch6/r12-f29.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F29 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F29VoiceTtsService and R12F29VoiceTtsController cleanly', () => {
    const service = new R12F29VoiceTtsService(mockPrisma);
    const controller = new R12F29VoiceTtsController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
