import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, SOCKET_EVENTS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { emitToRoom } from '../services/realtime.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const canvasesRouter = Router();
canvasesRouter.use(requireAuth);

canvasesRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const canvases = await prisma.canvas.findMany({
        where: { workspaceId: req.workspace!.id, deletedAt: null },
        include: {
          createdBy: { select: { id: true, fullName: true, avatarUrl: true } },
          channel: { select: { id: true, name: true } },
          _count: { select: { collaborators: true, versions: true } },
        },
        orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
      });
      sendSuccess(res, canvases);
    } catch (err) {
      next(err);
    }
  }
);

canvasesRouter.post(
  '/',
  requireWorkspace(PERMISSIONS.CANVASES_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          title: z.string().trim().min(1).max(160),
          channelId: z.string().optional().nullable(),
          accessLevel: z.enum(['workspace', 'channel', 'private']).optional().default('workspace'),
          contentJson: z.string().optional(),
        })
        .parse(req.body);

      const initialContent =
        body.contentJson ||
        JSON.stringify({
          blocks: [
            { id: 'b1', type: 'heading', text: body.title },
            { id: 'b2', type: 'paragraph', text: 'Start collaborating here...' },
          ],
        });

      const canvas = await prisma.canvas.create({
        data: {
          workspaceId: req.workspace!.id,
          channelId: body.channelId ?? null,
          createdById: req.user!.id,
          title: body.title,
          accessLevel: body.accessLevel,
          contentJson: initialContent,
          collaborators: {
            create: { userId: req.user!.id, permission: 'owner' },
          },
          versions: {
            create: { version: 1, contentJson: initialContent, editedById: req.user!.id },
          },
        },
        include: {
          createdBy: { select: { id: true, fullName: true, avatarUrl: true } },
        },
      });

      sendSuccess(res, canvas, 201);
    } catch (err) {
      next(err);
    }
  }
);

canvasesRouter.get(
  '/:canvasId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const canvas = await prisma.canvas.findFirst({
        where: { id: p(req.params.canvasId), workspaceId: req.workspace!.id, deletedAt: null },
        include: {
          createdBy: { select: { id: true, fullName: true, avatarUrl: true } },
          collaborators: {
            include: { user: { select: { id: true, fullName: true, avatarUrl: true } } },
          },
          versions: { orderBy: { version: 'desc' }, take: 20 },
        },
      });
      if (!canvas) throw new AppError(404, 'CANVAS_NOT_FOUND', 'Canvas not found');
      sendSuccess(res, canvas);
    } catch (err) {
      next(err);
    }
  }
);

canvasesRouter.patch(
  '/:canvasId',
  requireWorkspace(PERMISSIONS.CANVASES_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          title: z.string().trim().min(1).max(160).optional(),
          contentJson: z.string().optional(),
          isPinned: z.boolean().optional(),
          baseVersion: z.number().int().optional(),
          saveVersionSnapshot: z.boolean().optional(),
        })
        .parse(req.body);

      const canvas = await prisma.canvas.findFirst({
        where: { id: p(req.params.canvasId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!canvas) throw new AppError(404, 'CANVAS_NOT_FOUND', 'Canvas not found');

      // Operational-transformation / CRDT block-level merge if client baseVersion is older
      let mergedContentJson = body.contentJson ?? canvas.contentJson;
      if (body.contentJson && body.baseVersion !== undefined && body.baseVersion < canvas.version) {
        try {
          const serverDoc = JSON.parse(canvas.contentJson) as {
            blocks: Array<{ id: string; [k: string]: unknown }>;
          };
          const clientDoc = JSON.parse(body.contentJson) as {
            blocks: Array<{ id: string; [k: string]: unknown }>;
          };
          const mergedMap = new Map(serverDoc.blocks.map((b) => [b.id, b]));
          for (const b of clientDoc.blocks) {
            mergedMap.set(b.id, b);
          }
          mergedContentJson = JSON.stringify({ blocks: Array.from(mergedMap.values()) });
        } catch {
          mergedContentJson = body.contentJson;
        }
      }

      const nextVersion = canvas.version + 1;
      const updated = await prisma.canvas.update({
        where: { id: canvas.id },
        data: {
          ...(body.title ? { title: body.title } : {}),
          ...(body.isPinned !== undefined ? { isPinned: body.isPinned } : {}),
          contentJson: mergedContentJson,
          version: nextVersion,
        },
      });

      if (body.saveVersionSnapshot || nextVersion % 5 === 0) {
        await prisma.canvasVersion.create({
          data: {
            canvasId: canvas.id,
            version: nextVersion,
            contentJson: mergedContentJson,
            editedById: req.user!.id,
          },
        });
      }

      emitToRoom(`canvas:${canvas.id}`, SOCKET_EVENTS.CANVAS_OP, {
        canvasId: canvas.id,
        version: nextVersion,
        contentJson: mergedContentJson,
        userId: req.user!.id,
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

canvasesRouter.delete(
  '/:canvasId',
  requireWorkspace(PERMISSIONS.CANVASES_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.canvas.updateMany({
        where: { id: p(req.params.canvasId), workspaceId: req.workspace!.id },
        data: { deletedAt: new Date() },
      });
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);
