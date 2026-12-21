import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import {
  AuthRequestLike,
  PostisAuthGuard,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { R12F61CrisisKillSwitchService } from '@gitroom/nestjs-libraries/prod/batch13/r12_f61_crisis_kill_switch.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import {
  createCrisisKillSwitchSchema,
  updateCrisisKillSwitchSchema,
} from './batch13.schemas';

@Controller([
  'api/v2/postis/crisis-pause-global-kill-switch',
  'api/v2/postis/crisis-pause',
])
export class R12F61CrisisKillSwitchController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F61CrisisKillSwitchService
  ) {}

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async create(@Req() req: AuthRequestLike, @Body() body: unknown) {
    return executeAuthorized(
      this.authGuard,
      req,
      'admin',
      undefined,
      201,
      async (auth) => {
        const parsed = parseZodOrThrow(createCrisisKillSwitchSchema, body);
        return this.service.activatePause(auth.tenantId, auth.actorId, {
          ...parsed,
          r22ExecAuthorized:
            parsed.r22ExecAuthorized && auth.roles.includes('admin'),
        });
      }
    );
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: AuthRequestLike) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      async (auth) => this.service.listPauses(auth.tenantId)
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      async (auth) => this.service.getPause(auth.tenantId, id)
    );
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  async update(
    @Req() req: AuthRequestLike,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    return executeAuthorized(
      this.authGuard,
      req,
      'admin',
      undefined,
      200,
      async (auth) => {
        const parsed = parseZodOrThrow(updateCrisisKillSwitchSchema, body);
        return this.service.updatePause(auth.tenantId, id, parsed);
      }
    );
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  async remove(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'admin',
      undefined,
      200,
      async (auth) => this.service.deletePause(auth.tenantId, id)
    );
  }

  @Get(':id/stream')
  @Header('Content-Type', 'text/event-stream')
  @Header('Cache-Control', 'no-store')
  async stream(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      async (auth) => this.service.streamPause(auth.tenantId, id)
    );
  }
}
