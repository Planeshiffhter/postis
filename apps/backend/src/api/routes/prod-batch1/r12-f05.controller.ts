import { ActivityGuard } from '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller';
import { PostisRuntime } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import { AuthenticatedPrincipal } from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { ProdDomainError } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import { Sse, UseGuards } from '@nestjs/common';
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
import { R12F05SocialInboxTriageService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f05_social_inbox_triage.service';
import { executeAuthorized } from './batch1-http.util';
import {
  CreateInboxTriageClusterSchema,
  parseZodOrThrow,
  UpdateInboxTriageClusterSchema,
} from './batch1.schemas';

@UseGuards(ActivityGuard)
@Controller([
  '/api/v2/postis/unified-social-inbox-comment-triage',
  '/api/v2/postis/social-inbox-triage',
])
export class R12F05SocialInboxTriageController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly runtime: PostisRuntime,
    private readonly service: R12F05SocialInboxTriageService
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
        const source =
          body && typeof body === 'object' && !Array.isArray(body)
            ? (body as Record<string, unknown>)
            : {};
        const key = req.headers['idempotency-key'] ?? source.idempotencyKey;
        if (
          typeof key !== 'string' ||
          !key.trim() ||
          key.length > 200 ||
          (source.idempotencyKey !== undefined && source.idempotencyKey !== key)
        )
          throw new ProdDomainError(
            400,
            'INVALID_KEY',
            'Provide a single consistent Idempotency-Key'
          );
        const parsed = parseZodOrThrow(CreateInboxTriageClusterSchema, {
          ...source,
          idempotencyKey: key,
        });
        return this.service.createTriageCluster(
          principal.tenantId,
          principal.actorId,
          parsed
        );
      }
    );
  }

  @Post('webhook')
  @HttpCode(201)
  ingest(@Req() req: AuthRequestLike, @Body() body: unknown) {
    return executeAuthorized(
      this.authGuard,
      req,
      'editor',
      undefined,
      201,
      async (principal) => {
        const input = parseZodOrThrow(CreateInboxTriageClusterSchema, body);
        if (
          principal.authMethod !== 'api_key' ||
          (input.tenantId && input.tenantId !== principal.tenantId)
        )
          throw new ProdDomainError(
            403,
            'WEBHOOK_IDENTITY',
            'Requires an organization key'
          );
        const timestamp = req.headers['x-postis-timestamp'],
          signature = req.headers['x-postis-signature'];
        if (typeof timestamp !== 'string' || typeof signature !== 'string')
          throw new ProdDomainError(
            403,
            'SIGNATURE_REQUIRED',
            'Signed webhook required'
          );
        return this.service.ingest(
          principal.tenantId,
          principal.actorId,
          input,
          timestamp,
          signature
        );
      }
    );
  }
  @Post(':id/replies')
  @HttpCode(201)
  reply(
    @Req() req: AuthRequestLike,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    return executeAuthorized(
      this.authGuard,
      req,
      'editor',
      undefined,
      201,
      async (principal) => {
        const key = req.headers['idempotency-key'];
        const data = body as Record<string, unknown>;
        if (
          typeof key !== 'string' ||
          !key.trim() ||
          key.length > 200 ||
          typeof data?.messageId !== 'string' ||
          typeof data?.text !== 'string' ||
          !data.text.trim() ||
          data.text.length > 5000
        )
          throw new ProdDomainError(
            400,
            'INVALID_REPLY',
            'Key, message ID and text are required'
          );
        return this.service.reply(
          principal.tenantId,
          principal.actorId,
          id,
          data.messageId,
          data.text.trim(),
          key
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
      (principal) => this.service.listTriageClusters(principal.tenantId)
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
      (principal) => this.service.getTriageCluster(principal.tenantId, id)
    );
  }

  @Sse(':id/stream')
  @Header('X-Accel-Buffering', 'no')
  stream(
    @Req() req: AuthRequestLike & { principal: AuthenticatedPrincipal },
    @Param('id') id: string
  ) {
    const tenant = req.principal.tenantId;
    return this.runtime.watch(tenant, 'R12-F05', id, async () => {
      await this.authGuard.authorizeAsync(req, 'viewer', tenant);
    });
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
        const parsed = parseZodOrThrow(UpdateInboxTriageClusterSchema, body);
        return this.service.updateTriageCluster(principal.tenantId, id, parsed);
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
      (principal) =>
        this.service.deleteClusterAndMessages(principal.tenantId, id)
    );
  }
}
