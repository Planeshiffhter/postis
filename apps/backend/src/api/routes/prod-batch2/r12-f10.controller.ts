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
import { R12F10AiRouterDlpService } from '@gitroom/nestjs-libraries/prod/batch2/r12_f10_ai_router_dlp.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import { CreateAiRouteSchema, UpdateAiRouteSchema } from './batch2.schemas';

@Controller([
  '/api/v2/postis/r38-unified-ai-router-dlp-guardrails',
  '/api/v2/postis/ai-router',
])
export class R12F10AiRouterDlpController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F10AiRouterDlpService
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
        const parsed = parseZodOrThrow(CreateAiRouteSchema, body);
        return this.service.routePrompt(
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
      (principal) => this.service.listTraces(principal.tenantId)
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
      (principal) => this.service.getTrace(principal.tenantId, id)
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
        const parsed = parseZodOrThrow(UpdateAiRouteSchema, body);
        return this.service.updateTrace(principal.tenantId, id, parsed);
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
      (principal) => this.service.deleteTrace(principal.tenantId, id)
    );
  }
}
