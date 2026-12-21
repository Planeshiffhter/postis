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
import { R12F02ViralHookStudioService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f02_viral_hook_studio.service';
import { executeAuthorized } from './batch1-http.util';
import {
  CreateViralHookThreadSchema,
  parseZodOrThrow,
  UpdateViralHookThreadSchema,
} from './batch1.schemas';

@Controller([
  '/api/v2/postis/ai-viral-hook-thread-studio',
  '/api/v2/postis/viral-hooks',
])
export class R12F02ViralHookStudioController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F02ViralHookStudioService
  ) {}

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  public create(@Req() req: AuthRequestLike, @Body() body: unknown) {
    const requestedTenantId =
      typeof (body as Record<string, unknown>)?.tenantId === 'string'
        ? ((body as Record<string, unknown>).tenantId as string)
        : undefined;
    return executeAuthorized(
      this.authGuard,
      req,
      'editor',
      requestedTenantId,
      201,
      (principal) => {
        const parsed = parseZodOrThrow(CreateViralHookThreadSchema, body);
        return this.service.createThread(
          principal.tenantId,
          principal.actorId,
          parsed
        );
      }
    );
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  public list(@Req() req: AuthRequestLike) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      (principal) => this.service.listThreads(principal.tenantId)
    );
  }

  @Get('/:id')
  @Header('Cache-Control', 'no-store')
  public getById(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      (principal) => this.service.getThread(principal.tenantId, id)
    );
  }

  @Get('/:id/stream')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/event-stream')
  public stream(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      (principal) => this.service.streamProgress(principal.tenantId, id),
      { 'Content-Type': 'text/event-stream' }
    );
  }

  @Patch('/:id')
  @Header('Cache-Control', 'no-store')
  public update(
    @Req() req: AuthRequestLike,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    const requestedTenantId =
      typeof (body as Record<string, unknown>)?.tenantId === 'string'
        ? ((body as Record<string, unknown>).tenantId as string)
        : undefined;
    return executeAuthorized(
      this.authGuard,
      req,
      'editor',
      requestedTenantId,
      200,
      (principal) => {
        const parsed = parseZodOrThrow(UpdateViralHookThreadSchema, body);
        return this.service.updateThread(principal.tenantId, id, parsed);
      }
    );
  }

  @Delete('/:id')
  @Header('Cache-Control', 'no-store')
  public remove(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'admin',
      undefined,
      200,
      (principal) => this.service.deleteThread(principal.tenantId, id)
    );
  }
}
