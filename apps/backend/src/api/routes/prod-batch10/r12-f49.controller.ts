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
import { R12F49ThreadCarouselCompilerService } from '@gitroom/nestjs-libraries/prod/batch10/r12_f49_thread_compiler.service';
import { executeAuthorized } from '../prod-batch1/batch1-http.util';
import { parseZodOrThrow } from '../prod-batch1/batch1.schemas';
import {
  createThreadCompilationSchema,
  updateThreadCompilationSchema,
} from './batch10.schemas';

@Controller([
  'api/v2/postis/native-thread-carousel-split-compiler',
  'api/v2/postis/thread-compiler',
])
export class R12F49ThreadCarouselCompilerController {
  constructor(
    private readonly authGuard: PostisAuthGuard,
    private readonly service: R12F49ThreadCarouselCompilerService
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
        const parsed = parseZodOrThrow(createThreadCompilationSchema, body);
        return this.service.compileThread(auth.tenantId, auth.actorId, parsed);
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
      async (auth) => this.service.listCompilations(auth.tenantId)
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
      async (auth) => this.service.getCompilation(auth.tenantId, id)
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
        const parsed = parseZodOrThrow(updateThreadCompilationSchema, body);
        return this.service.updateCompilation(auth.tenantId, id, parsed);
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
      async (auth) => this.service.deleteCompilation(auth.tenantId, id)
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
      async (auth) => this.service.streamCompilation(auth.tenantId, id)
    );
  }
}
