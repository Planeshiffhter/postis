import { R12F57InboxPriorityTriageService } from '../../libraries/nestjs-libraries/src/prod/batch12/r12_f57_inbox_priority_triage.service';
import { R12F57InboxPriorityTriageController } from '../../apps/backend/src/api/routes/prod-batch12/r12-f57.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F57 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F57InboxPriorityTriageService and R12F57InboxPriorityTriageController cleanly', () => {
    const service = new R12F57InboxPriorityTriageService(mockPrisma);
    const controller = new R12F57InboxPriorityTriageController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
