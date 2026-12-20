import { R12F62UgcRightsVaultService } from '../../libraries/nestjs-libraries/src/prod/batch13/r12_f62_ugc_rights_vault.service';
import { R12F62UgcRightsVaultController } from '../../apps/backend/src/api/routes/prod-batch13/r12-f62.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F62 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F62UgcRightsVaultService and R12F62UgcRightsVaultController cleanly', () => {
    const service = new R12F62UgcRightsVaultService(mockPrisma);
    const controller = new R12F62UgcRightsVaultController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
