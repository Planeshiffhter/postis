import { R12F75DmLeadFunnelsService } from '../../libraries/nestjs-libraries/src/prod/batch15/r12_f75_dm_lead_funnels.service';
import { R12F75DmLeadFunnelsController } from '../../apps/backend/src/api/routes/prod-batch15/r12-f75.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F75 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F75DmLeadFunnelsService and R12F75DmLeadFunnelsController cleanly', () => {
    const service = new R12F75DmLeadFunnelsService(mockPrisma);
    const controller = new R12F75DmLeadFunnelsController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
