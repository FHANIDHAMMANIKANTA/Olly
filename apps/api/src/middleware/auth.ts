import type { NextFunction, Request, Response } from 'express';
import type { PermissionKey } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import { verifyAccessToken } from '../utils/crypto.js';
import { AppError } from '../utils/response.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    sessionId: string;
    isSystemAdmin: boolean;
  };
  workspace?: {
    id: string;
    memberId: string;
    roleName: string;
    permissions: Set<string>;
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    const cookieToken = req.cookies?.olly_access_token as string | undefined;
    const token = bearerToken || cookieToken;

    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const payload = verifyAccessToken(token);
    const session = await prisma.userSession.findUnique({
      where: { id: payload.sessionId },
      include: { user: true },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      session.user.isDeactivated ||
      session.user.deletedAt
    ) {
      throw new AppError(401, 'SESSION_INVALID', 'Session expired or revoked');
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
      sessionId: session.id,
      isSystemAdmin: session.user.isSystemAdmin,
    };

    next();
  } catch (err) {
    if (err instanceof AppError) {
      next(err);
      return;
    }
    next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token'));
  }
}

export function requireWorkspace(requiredPermission?: PermissionKey) {
  return async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const workspaceId =
        (req.params.workspaceId as string) ||
        (req.headers['x-workspace-id'] as string) ||
        (req.query.workspaceId as string) ||
        (req.body?.workspaceId as string);

      if (!workspaceId) {
        throw new AppError(400, 'WORKSPACE_REQUIRED', 'Workspace context is required');
      }

      const membership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: req.user.id,
          },
        },
        include: {
          workspace: true,
          role: {
            include: {
              permissions: {
                include: { permission: true },
              },
            },
          },
        },
      });

      if (
        !membership ||
        membership.isDeactivated ||
        membership.workspace.deletedAt
      ) {
        throw new AppError(
          403,
          'FORBIDDEN_WORKSPACE',
          'You do not have access to this workspace'
        );
      }

      const permissions = new Set(
        membership.role.permissions.map((rp) => rp.permission.key)
      );

      if (requiredPermission && !permissions.has(requiredPermission)) {
        throw new AppError(
          403,
          'FORBIDDEN_PERMISSION',
          `Missing required permission: ${requiredPermission}`
        );
      }

      req.workspace = {
        id: workspaceId,
        memberId: membership.id,
        roleName: membership.role.name,
        permissions,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(permission: PermissionKey) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.workspace) {
      next(new AppError(400, 'WORKSPACE_REQUIRED', 'Workspace context missing'));
      return;
    }
    if (!req.workspace.permissions.has(permission)) {
      next(
        new AppError(
          403,
          'FORBIDDEN_PERMISSION',
          `Missing required permission: ${permission}`
        )
      );
      return;
    }
    next();
  };
}
