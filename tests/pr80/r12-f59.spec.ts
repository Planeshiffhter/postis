import { R12F59CommunityRuleLinterService } from '../../libraries/nestjs-libraries/src/prod/batch12/r12_f59_community_rule_linter.service';
import { R12F59CommunityRuleLinterController } from '../../apps/backend/src/api/routes/prod-batch12/r12-f59.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F59 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F59CommunityRuleLinterService and R12F59CommunityRuleLinterController cleanly', () => {
    const service = new R12F59CommunityRuleLinterService(mockPrisma);
    const controller = new R12F59CommunityRuleLinterController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
