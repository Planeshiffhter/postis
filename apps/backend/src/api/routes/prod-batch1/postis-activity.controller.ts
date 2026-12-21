import {
  Controller,
  Get,
  Header,
  Req,
  Sse,
  Param,
  NotFoundException,
  ForbiddenException,
  Post,
  Delete,
  HttpException,
  UseGuards,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  AuthRequestLike,
  PostisAuthGuard,
  PostisAuthError,
  sha256Hex,
  signPostisToken,
  mapPrismaRoleToPostisRole,
  AuthenticatedPrincipal,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { getValidatedSigningSecret } from '@gitroom/nestjs-libraries/security/postis-env';
import { ProdDomainError } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import { PostisRuntime } from './postis-runtime';

type Session = {
  org: { id: string };
  user: { id: string };
  headers: { origin?: string };
};
type AuthorizedRequest = AuthRequestLike & {
  principal: AuthenticatedPrincipal;
};

// Registered on the existing AuthMiddleware boundary, never on public routes.
@Controller('api/v2/postis/access')
export class PostisAccessController {
  constructor(private readonly db: PrismaService) {}
  private async member(req: Session, admin = false) {
    const actor = req.user?.id,
      tenant = req.org?.id;
    if (!actor || !tenant) throw new ForbiddenException();
    if (
      admin &&
      (!req.headers.origin ||
        !process.env.FRONTEND_URL ||
        req.headers.origin !== new URL(process.env.FRONTEND_URL).origin)
    )
      throw new ForbiddenException();
    const member = await this.db.userOrganization.findFirst({
      where: {
        userId: actor,
        organizationId: tenant,
        disabled: false,
        user: { activated: true, deletedAt: null },
        organization: { deletedAt: null },
      },
    });
    if (!member || (admin && member.role === 'USER'))
      throw new ForbiddenException();
    return member;
  }
  @Get('session')
  @Header('Cache-Control', 'no-store')
  async session(@Req() req: Session) {
    const m = await this.member(req);
    return {
      token: signPostisToken(
        {
          tenantId: m.organizationId,
          actorId: m.userId,
          roles: mapPrismaRoleToPostisRole(m.role),
          ttlSec: 600,
        },
        getValidatedSigningSecret()
      ),
    };
  }
  @Post('api-key')
  @Header('Cache-Control', 'no-store')
  async rotate(@Req() req: Session) {
    const m = await this.member(req, true);
    const apiKey = randomBytes(32).toString('base64url');
    await this.db.organization.update({
      where: { id: m.organizationId },
      data: { postisApiKeyHash: sha256Hex(apiKey) },
    });
    return { apiKey };
  }
  @Delete('api-key')
  @Header('Cache-Control', 'no-store')
  async revoke(@Req() req: Session) {
    const m = await this.member(req, true);
    await this.db.organization.update({
      where: { id: m.organizationId },
      data: { postisApiKeyHash: null },
    });
    return { revoked: true };
  }
}

@Injectable()
export class ActivityGuard implements CanActivate {
  constructor(
    private readonly guard: PostisAuthGuard,
    private readonly runtime: PostisRuntime
  ) {}
  async canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    http.getResponse().setHeader('Cache-Control', 'no-store, no-transform');
    const req = http.getRequest<
      AuthorizedRequest & { params: { feature?: string; id?: string } }
    >();
    try {
      req.principal = await this.guard.authorizeAsync(req, 'viewer');
      await this.runtime.admit(req.principal.tenantId);
      if (
        req.params.feature &&
        req.params.id &&
        !(await this.runtime.current(
          req.principal.tenantId,
          req.params.feature,
          req.params.id
        ))
      )
        throw new NotFoundException();
      return true;
    } catch (err) {
      if (err instanceof PostisAuthError)
        throw new HttpException(err.toJsonResponse().body, err.statusCode);
      if (err instanceof ProdDomainError)
        throw new HttpException(err.toEnvelope(), err.statusCode);
      if (err instanceof HttpException) throw err;
      throw new HttpException('Cannot verify access', 503);
    }
  }
}

@Controller('api/v2/postis/activity')
@UseGuards(ActivityGuard)
export class PostisActivityController {
  constructor(
    private readonly guard: PostisAuthGuard,
    private readonly runtime: PostisRuntime
  ) {}
  @Get()
  async recent(@Req() req: AuthorizedRequest) {
    return this.runtime.list(req.principal.tenantId);
  }
  @Sse(':feature/:id/stream')
  @Header('X-Accel-Buffering', 'no')
  stream(
    @Req() req: AuthorizedRequest,
    @Param('feature') feature: string,
    @Param('id') id: string
  ) {
    const { tenantId } = req.principal;
    return this.runtime.watch(tenantId, feature, id, async () => {
      await this.guard.authorizeAsync(req, 'viewer', tenantId);
    });
  }
}
