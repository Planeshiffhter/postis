import { R12F28LightRagGraphService } from '../../libraries/nestjs-libraries/src/prod/batch6/r12_f28_lightrag_graph.service';
import { R12F28LightRagGraphController } from '../../apps/backend/src/api/routes/prod-batch6/r12-f28.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F28 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F28LightRagGraphService and R12F28LightRagGraphController cleanly', () => {
    const service = new R12F28LightRagGraphService(mockPrisma);
    const controller = new R12F28LightRagGraphController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
