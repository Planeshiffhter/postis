import { R12F67DealSignalListeningService } from '../../libraries/nestjs-libraries/src/prod/batch14/r12_f67_deal_signal_listening.service';
import { R12F67DealSignalListeningController } from '../../apps/backend/src/api/routes/prod-batch14/r12-f67.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F67 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F67DealSignalListeningService and R12F67DealSignalListeningController cleanly', () => {
    const service = new R12F67DealSignalListeningService(mockPrisma);
    const controller = new R12F67DealSignalListeningController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
