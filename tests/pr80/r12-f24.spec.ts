import { R12F24PdfExportService } from '../../libraries/nestjs-libraries/src/prod/batch5/r12_f24_pdf_export.service';
import { R12F24PdfExportController } from '../../apps/backend/src/api/routes/prod-batch5/r12-f24.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F24 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F24PdfExportService and R12F24PdfExportController cleanly', () => {
    const service = new R12F24PdfExportService(mockPrisma);
    const controller = new R12F24PdfExportController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
