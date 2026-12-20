import { R12F08CompetitorRadarService } from '../../libraries/nestjs-libraries/src/prod/batch2/r12_f08_competitor_radar.service';
import { R12F08CompetitorRadarController } from '../../apps/backend/src/api/routes/prod-batch2/r12-f08.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F08 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F08CompetitorRadarService and R12F08CompetitorRadarController cleanly', () => {
    const service = new R12F08CompetitorRadarService(mockPrisma);
    const controller = new R12F08CompetitorRadarController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
