import { R12F17StoragePartitionService } from '../../libraries/nestjs-libraries/src/prod/batch4/r12_f17_storage_partition.service';
import { R12F17StoragePartitionController } from '../../apps/backend/src/api/routes/prod-batch4/r12-f17.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F17 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F17StoragePartitionService and R12F17StoragePartitionController cleanly', () => {
    const service = new R12F17StoragePartitionService(mockPrisma);
    const controller = new R12F17StoragePartitionController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
