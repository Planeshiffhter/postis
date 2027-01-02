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
import { R12F03ShortFormVideoGenService } from '@gitroom/nestjs-libraries/prod/batch1/r12_f03_short_form_video_gen.service';
import { executeAuthorized } from './batch1-http.util';
import {
  CreateVideoJobSchema,
  parseZodOrThrow,
  UpdateVideoJobSchema,
} from './batch1.schemas';

@UseGuards(ActivityGuard)
@Controller([
  '/api/v2/postis/r09-r17-automated-short-form-video-gen',
  '/api/v2/postis/short-form-video',
])
export class R12F03ShortFormVideoGenController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly runtime: PostisRuntime,
    private readonly service: R12F03ShortFormVideoGenService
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
        const parsed = parseZodOrThrow(CreateVideoJobSchema, {
          ...source,
          idempotencyKey: key,
        });
        return this.service.createVideoJob(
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
      (principal) => this.service.listVideoJobs(principal.tenantId)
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
      (principal) => this.service.getVideoJob(principal.tenantId, id)
    );
  }

  @Sse(':id/stream')
  @Header('X-Accel-Buffering', 'no')
  stream(
    @Req() req: AuthRequestLike & { principal: AuthenticatedPrincipal },
    @Param('id') id: string
  ) {
    const tenant = req.principal.tenantId;
    return this.runtime.watch(tenant, 'R12-F03', id, async () => {
      await this.authGuard.authorizeAsync(req, 'viewer', tenant);
    });
  }

  @Get(':id/download')
  @Header('Cache-Control', 'no-store')
  download(@Req() req: AuthRequestLike, @Param('id') id: string) {
    return executeAuthorized(
      this.authGuard,
      req,
      'viewer',
      undefined,
      200,
      (p) => this.service.download(p.tenantId, id)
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
        const parsed = parseZodOrThrow(UpdateVideoJobSchema, body);
        return this.service.updateVideoJob(principal.tenantId, id, parsed);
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
      (principal) => this.service.deleteJobAndAssets(principal.tenantId, id)
    );
  }
}
