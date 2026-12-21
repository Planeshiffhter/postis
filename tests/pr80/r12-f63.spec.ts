import { R12F63ExecClientReportsService } from '../../libraries/nestjs-libraries/src/prod/batch13/r12_f63_exec_client_reports.service';
import { R12F63ExecClientReportsController } from '../../apps/backend/src/api/routes/prod-batch13/r12-f63.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F63 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F63ExecClientReportsService and R12F63ExecClientReportsController cleanly', () => {
    const service = new R12F63ExecClientReportsService(mockPrisma);
    const controller = new R12F63ExecClientReportsController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
