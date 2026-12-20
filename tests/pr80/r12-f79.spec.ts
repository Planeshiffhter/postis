import { R12F79OpenWeightRegistryService } from '../../libraries/nestjs-libraries/src/prod/batch16/r12_f79_open_weight_registry.service';
import { R12F79OpenWeightRegistryController } from '../../apps/backend/src/api/routes/prod-batch16/r12-f79.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F79 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F79OpenWeightRegistryService and R12F79OpenWeightRegistryController cleanly', () => {
    const service = new R12F79OpenWeightRegistryService(mockPrisma);
    const controller = new R12F79OpenWeightRegistryController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
