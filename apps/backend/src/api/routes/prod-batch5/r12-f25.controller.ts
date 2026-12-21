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
import { R12F25FeatureFlagsService } from '@gitroom/nestjs-libraries/prod/batch5/r12_f25_feature_flags.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import {
  CreateFeatureFlagAssignmentSchema,
  UpdateFeatureFlagAssignmentSchema,
} from './batch5.schemas';

@Controller([
  '/api/v2/postis/r16-feature-flags-controlled-rollout-sdk',
  '/api/v2/postis/feature-flags',
])
export class R12F25FeatureFlagsController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F25FeatureFlagsService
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
        const parsed = parseZodOrThrow(CreateFeatureFlagAssignmentSchema, body);
        return this.service.evaluateFlag(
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
      (principal) => this.service.listAssignments(principal.tenantId)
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
      (principal) => this.service.getAssignment(principal.tenantId, id)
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
        const parsed = parseZodOrThrow(UpdateFeatureFlagAssignmentSchema, body);
        return this.service.updateAssignment(principal.tenantId, id, parsed);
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
      (principal) => this.service.deleteAssignment(principal.tenantId, id)
    );
  }
}
