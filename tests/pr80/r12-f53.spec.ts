import { R12F53CrdtCalendarService } from '../../libraries/nestjs-libraries/src/prod/batch11/r12_f53_crdt_calendar.service';
import { R12F53CrdtCalendarController } from '../../apps/backend/src/api/routes/prod-batch11/r12-f53.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F53 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F53CrdtCalendarService and R12F53CrdtCalendarController cleanly', () => {
    const service = new R12F53CrdtCalendarService(mockPrisma);
    const controller = new R12F53CrdtCalendarController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
