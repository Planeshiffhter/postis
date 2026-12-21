import { R12F72MediaSemanticSearchService } from '../../libraries/nestjs-libraries/src/prod/batch15/r12_f72_media_semantic_search.service';
import { R12F72MediaSemanticSearchController } from '../../apps/backend/src/api/routes/prod-batch15/r12-f72.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F72 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F72MediaSemanticSearchService and R12F72MediaSemanticSearchController cleanly', () => {
    const service = new R12F72MediaSemanticSearchService(mockPrisma);
    const controller = new R12F72MediaSemanticSearchController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
