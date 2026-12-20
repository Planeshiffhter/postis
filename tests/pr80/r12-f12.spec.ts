import { R12F12McpGatewayService } from '../../libraries/nestjs-libraries/src/prod/batch3/r12_f12_mcp_gateway.service';
import { R12F12McpGatewayController } from '../../apps/backend/src/api/routes/prod-batch3/r12-f12.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F12 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F12McpGatewayService and R12F12McpGatewayController cleanly', () => {
    const service = new R12F12McpGatewayService(mockPrisma);
    const controller = new R12F12McpGatewayController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
