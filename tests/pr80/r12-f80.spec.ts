import { R12F80AutonomousNlExecService } from '../../libraries/nestjs-libraries/src/prod/batch16/r12_f80_autonomous_nl_exec.service';
import { R12F80AutonomousNlExecController } from '../../apps/backend/src/api/routes/prod-batch16/r12-f80.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F80 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F80AutonomousNlExecService and R12F80AutonomousNlExecController cleanly', () => {
    const service = new R12F80AutonomousNlExecService(mockPrisma);
    const controller = new R12F80AutonomousNlExecController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
