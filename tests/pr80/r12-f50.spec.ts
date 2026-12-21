import { R12F50FirstCommentAutoLinkerService } from '../../libraries/nestjs-libraries/src/prod/batch10/r12_f50_first_comment_linker.service';
import { R12F50FirstCommentAutoLinkerController } from '../../apps/backend/src/api/routes/prod-batch10/r12-f50.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F50 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F50FirstCommentAutoLinkerService and R12F50FirstCommentAutoLinkerController cleanly', () => {
    const service = new R12F50FirstCommentAutoLinkerService(mockPrisma);
    const controller = new R12F50FirstCommentAutoLinkerController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
