import { R12F60CulturalAdaptationService } from '../../libraries/nestjs-libraries/src/prod/batch12/r12_f60_cultural_adaptation.service';
import { R12F60CulturalAdaptationController } from '../../apps/backend/src/api/routes/prod-batch12/r12-f60.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F60 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F60CulturalAdaptationService and R12F60CulturalAdaptationController cleanly', () => {
    const service = new R12F60CulturalAdaptationService(mockPrisma);
    const controller = new R12F60CulturalAdaptationController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
