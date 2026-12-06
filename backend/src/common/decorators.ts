import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export interface RequestCtx {
  userId: string;
  orgId: string;
  companyId?: string;
  permissions: Set<string>;
  ip?: string;
}

export const IS_PUBLIC = 'isPublic';
export const PERMS = 'perms';
export const SCOPE = 'scope';
export const AUTHED = 'authed';

/** No authentication required. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Any authenticated user; no company context needed (e.g. /auth/me). */
export const Authed = () => SetMetadata(AUTHED, true);
/** Requires all listed permissions in the company named by the X-Company-Id header. */
export const Perms = (...perms: string[]) => SetMetadata(PERMS, perms);
/** Permissions are evaluated against org-wide roles only (no company header). */
export const OrgScope = () => SetMetadata(SCOPE, 'org');

export const Ctx = createParamDecorator((_data: unknown, context: ExecutionContext): RequestCtx => {
  return context.switchToHttp().getRequest().ctx;
});
