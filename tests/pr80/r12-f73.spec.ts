import { R12F73LaunchWarRoomService } from '../../libraries/nestjs-libraries/src/prod/batch15/r12_f73_launch_war_room.service';
import { R12F73LaunchWarRoomController } from '../../apps/backend/src/api/routes/prod-batch15/r12-f73.controller';
import { PostisAuthGuard } from '../../libraries/nestjs-libraries/src/security/postis-auth-guard';

describe('R12-F73 isolated PR branch verification', () => {
  const mockPrisma = {} as never;
  const authGuard = new PostisAuthGuard(mockPrisma);

  it('instantiates R12F73LaunchWarRoomService and R12F73LaunchWarRoomController cleanly', () => {
    const service = new R12F73LaunchWarRoomService(mockPrisma);
    const controller = new R12F73LaunchWarRoomController(service, authGuard);
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });
});
