import { R12F23BiEmbedsService } from '../../libraries/nestjs-libraries/src/prod/batch5/r12_f23_bi_embeds.service';
import { R12F23BiEmbedsController } from '../../apps/backend/src/api/routes/prod-batch5/r12-f23.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F23 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F23BiEmbedsService and R12F23BiEmbedsController cleanly', () => {
    const service = new R12F23BiEmbedsService(mockPrisma);
    const controller = new R12F23BiEmbedsController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
