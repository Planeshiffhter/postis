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
import { R12F63ExecClientReportsService } from '@gitroom/nestjs-libraries/prod/batch13/r12_f63_exec_client_reports.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import {
  createExecClientReportSchema,
  updateExecClientReportSchema,
} from './batch13.schemas';

@Controller([
  'api/v2/postis/executive-pdf-slide-client-reports',
  'api/v2/postis/exec-client-reports',
])
export class R12F63ExecClientReportsController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F63ExecClientReportsService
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
        const parsed = parseZodOrThrow(createExecClientReportSchema, body);
        return this.service.generateReport(auth.tenantId, auth.actorId, parsed);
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
      async (auth) => this.service.listReports(auth.tenantId)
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
      async (auth) => this.service.getReport(auth.tenantId, id)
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
        const parsed = parseZodOrThrow(updateExecClientReportSchema, body);
        return this.service.updateReport(auth.tenantId, id, parsed);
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
      async (auth) => this.service.deleteReport(auth.tenantId, id)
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
      async (auth) => this.service.streamReport(auth.tenantId, id)
    );
  }
}
