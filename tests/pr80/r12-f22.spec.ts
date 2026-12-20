import { R12F22CrdtCollabService } from '../../libraries/nestjs-libraries/src/prod/batch5/r12_f22_crdt_collab.service';
import { R12F22CrdtCollabController } from '../../apps/backend/src/api/routes/prod-batch5/r12-f22.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F22 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F22CrdtCollabService and R12F22CrdtCollabController cleanly', () => {
    const service = new R12F22CrdtCollabService(mockPrisma);
    const controller = new R12F22CrdtCollabController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
