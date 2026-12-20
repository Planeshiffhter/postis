import { R12F14HybridSearchService } from '../../libraries/nestjs-libraries/src/prod/batch3/r12_f14_hybrid_search.service';
import { R12F14HybridSearchController } from '../../apps/backend/src/api/routes/prod-batch3/r12-f14.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F14 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F14HybridSearchService and R12F14HybridSearchController cleanly', () => {
    const service = new R12F14HybridSearchService(mockPrisma);
    const controller = new R12F14HybridSearchController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
