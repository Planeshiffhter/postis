import { R12F30NeuralOcrService } from '../../libraries/nestjs-libraries/src/prod/batch6/r12_f30_neural_ocr.service';
import { R12F30NeuralOcrController } from '../../apps/backend/src/api/routes/prod-batch6/r12-f30.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F30 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F30NeuralOcrService and R12F30NeuralOcrController cleanly', () => {
    const service = new R12F30NeuralOcrService(mockPrisma);
    const controller = new R12F30NeuralOcrController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
