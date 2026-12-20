import { R12F41AgencyPortalService } from '../../libraries/nestjs-libraries/src/prod/batch9/r12_f41_agency_portal.service';
import { R12F41AgencyPortalController } from '../../apps/backend/src/api/routes/prod-batch9/r12-f41.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F41 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F41AgencyPortalService and R12F41AgencyPortalController cleanly', () => {
    const service = new R12F41AgencyPortalService(mockPrisma);
    const controller = new R12F41AgencyPortalController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
