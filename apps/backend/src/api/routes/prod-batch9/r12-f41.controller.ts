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
import { R12F41AgencyPortalService } from '@gitroom/nestjs-libraries/prod/batch9/r12_f41_agency_portal.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import {
  createAgencyPortalSchema,
  updateAgencyPortalSchema,
} from './batch9.schemas';

@Controller([
  'api/v2/postis/white-label-agency-client-portals',
  'api/v2/postis/agency-portals',
])
export class R12F41AgencyPortalController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F41AgencyPortalService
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
        const parsed = parseZodOrThrow(createAgencyPortalSchema, body);
        return this.service.createPortal(auth.tenantId, auth.actorId, parsed);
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
      async (auth) => this.service.listPortals(auth.tenantId)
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
      async (auth) => this.service.getPortal(auth.tenantId, id)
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
        const parsed = parseZodOrThrow(updateAgencyPortalSchema, body);
        return this.service.updatePortal(auth.tenantId, id, parsed);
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
      async (auth) => this.service.deletePortal(auth.tenantId, id)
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
      async (auth) => this.service.streamPortal(auth.tenantId, id)
    );
  }
}
