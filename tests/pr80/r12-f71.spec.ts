import { R12F71UtmTaxonomyService } from '../../libraries/nestjs-libraries/src/prod/batch15/r12_f71_utm_taxonomy.service';
import { R12F71UtmTaxonomyController } from '../../apps/backend/src/api/routes/prod-batch15/r12-f71.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F71 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F71UtmTaxonomyService and R12F71UtmTaxonomyController cleanly', () => {
    const service = new R12F71UtmTaxonomyService(mockPrisma);
    const controller = new R12F71UtmTaxonomyController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
