import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { p, sendSuccess } from '../utils/response.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const unreadOnly = req.query.unreadOnly === 'true';
      const [items, unreadCount] = await Promise.all([
        prisma.notification.findMany({
          where: {
            workspaceId: req.workspace!.id,
            userId: req.user!.id,
            ...(unreadOnly ? { isRead: false } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.notification.count({
          where: {
            workspaceId: req.workspace!.id,
            userId: req.user!.id,
            isRead: false,
          },
        }),
      ]);
      sendSuccess(res, { items, unreadCount });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.patch(
  '/:notificationId/read',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await prisma.notification.updateMany({
        where: {
          id: p(req.params.notificationId),
          userId: req.user!.id,
          workspaceId: req.workspace!.id,
        },
        data: { isRead: true, readAt: new Date() },
      });
      sendSuccess(res, { updated: updated.count });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.post(
  '/read-all',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await prisma.notification.updateMany({
        where: {
          userId: req.user!.id,
          workspaceId: req.workspace!.id,
          isRead: false,
        },
        data: { isRead: true, readAt: new Date() },
      });
      sendSuccess(res, { markedRead: updated.count });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.get(
  '/preferences',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const prefs = await prisma.userNotificationSetting.upsert({
        where: {
          userId_workspaceId: { userId: req.user!.id, workspaceId: req.workspace!.id },
        },
        update: {},
        create: { userId: req.user!.id, workspaceId: req.workspace!.id },
      });
      sendSuccess(res, prefs);
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.put(
  '/preferences',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          inAppEnabled: z.boolean().optional(),
          browserEnabled: z.boolean().optional(),
          emailEnabled: z.boolean().optional(),
          pushEnabled: z.boolean().optional(),
          soundEnabled: z.boolean().optional(),
          dndEnabled: z.boolean().optional(),
          dndStartHour: z.number().int().min(0).max(23).optional().nullable(),
          dndEndHour: z.number().int().min(0).max(23).optional().nullable(),
          pausedUntil: z.string().datetime().optional().nullable(),
        })
        .parse(req.body);

      const prefs = await prisma.userNotificationSetting.upsert({
        where: {
          userId_workspaceId: { userId: req.user!.id, workspaceId: req.workspace!.id },
        },
        update: {
          ...body,
          ...(body.pausedUntil !== undefined
            ? { pausedUntil: body.pausedUntil ? new Date(body.pausedUntil) : null }
            : {}),
        },
        create: {
          userId: req.user!.id,
          workspaceId: req.workspace!.id,
          ...body,
          pausedUntil: body.pausedUntil ? new Date(body.pausedUntil) : null,
        },
      });
      sendSuccess(res, prefs);
    } catch (err) {
      next(err);
    }
  }
);
