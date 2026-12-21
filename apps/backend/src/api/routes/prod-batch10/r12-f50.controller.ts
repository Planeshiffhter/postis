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
import { R12F50FirstCommentAutoLinkerService } from '@gitroom/nestjs-libraries/prod/batch10/r12_f50_first_comment_linker.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import {
  createFirstCommentLinkSchema,
  updateFirstCommentLinkSchema,
} from './batch10.schemas';

@Controller([
  'api/v2/postis/platform-safe-first-comment-auto-linker',
  'api/v2/postis/first-comment-linker',
])
export class R12F50FirstCommentAutoLinkerController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F50FirstCommentAutoLinkerService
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
        const parsed = parseZodOrThrow(createFirstCommentLinkSchema, body);
        return this.service.createAutoLink(auth.tenantId, auth.actorId, parsed);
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
      async (auth) => this.service.listAutoLinks(auth.tenantId)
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
      async (auth) => this.service.getAutoLink(auth.tenantId, id)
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
        const parsed = parseZodOrThrow(updateFirstCommentLinkSchema, body);
        return this.service.updateAutoLink(auth.tenantId, id, parsed);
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
      async (auth) => this.service.deleteAutoLink(auth.tenantId, id)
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
      async (auth) => this.service.streamAutoLink(auth.tenantId, id)
    );
  }
}
