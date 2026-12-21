import { R12F61CrisisKillSwitchService } from '../../libraries/nestjs-libraries/src/prod/batch13/r12_f61_crisis_kill_switch.service';
import { R12F61CrisisKillSwitchController } from '../../apps/backend/src/api/routes/prod-batch13/r12-f61.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F61 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F61CrisisKillSwitchService and R12F61CrisisKillSwitchController cleanly', () => {
    const service = new R12F61CrisisKillSwitchService(mockPrisma);
    const controller = new R12F61CrisisKillSwitchController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
