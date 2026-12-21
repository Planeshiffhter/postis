import { HttpException } from '@nestjs/common';
import {
  AuthenticatedPrincipal,
  AuthRequestLike,
  PostisAuthError,
  PostisAuthGuard,
  PostisRole,
} from '@gitroom/nestjs-libraries/security/postis-auth-guard';
import { ProdDomainError } from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';

export interface ProdHttpResponse<TData> {
  statusCode: number;
  headers: Record<string, string>;
  data: TData;
}

export async function executeAuthorized<TData>(
  authGuard: PostisAuthGuard,
  req: AuthRequestLike,
  requiredRole: PostisRole,
  requestedTenantId: string | undefined,
  statusCode: 200 | 201,
  handler: (principal: AuthenticatedPrincipal) => Promise<TData> | TData,
  extraHeaders?: Record<string, string>
): Promise<ProdHttpResponse<TData>> {
  try {
    const principal = await authGuard.authorizeAsync(
      req,
      requiredRole,
      requestedTenantId
    );
    const data = await handler(principal);
    return {
      statusCode,
      headers: { 'Cache-Control': 'no-store', ...(extraHeaders ?? {}) },
      data,
    };
  } catch (err) {
    if (err instanceof PostisAuthError) {
      throw new HttpException(err.toJsonResponse(), err.statusCode);
    }
    if (err instanceof ProdDomainError) {
      throw new HttpException(
        {
          statusCode: err.statusCode,
          headers: { 'Cache-Control': 'no-store' },
          body: err.toEnvelope(),
        },
        err.statusCode
      );
    }
    throw err;
  }
}
