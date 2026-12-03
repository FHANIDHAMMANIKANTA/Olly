import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

conversationsRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const conversations = await prisma.directConversation.findMany({
        where: {
          workspaceId: req.workspace!.id,
          members: { some: { userId: req.user!.id } },
        },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  displayName: true,
                  email: true,
                  avatarUrl: true,
                  jobTitle: true,
                  presence: true,
                  statuses: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
                },
              },
            },
          },
          messages: {
            where: { deletedAt: null, parentMessageId: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { updatedAt: 'desc' },
      });

      const enriched = await Promise.all(
        conversations.map(async (conv) => {
          const selfMember = conv.members.find((m) => m.userId === req.user!.id);
          const unreadCount = selfMember
            ? await prisma.message.count({
                where: {
                  conversationId: conv.id,
                  parentMessageId: null,
                  deletedAt: null,
                  createdAt: { gt: selfMember.lastReadAt },
                  senderId: { not: req.user!.id },
                },
              })
            : 0;
          return {
            ...conv,
            selfMember,
            unreadCount,
          };
        })
      );

      sendSuccess(res, enriched);
    } catch (err) {
      next(err);
    }
  }
);

conversationsRouter.post(
  '/',
  requireWorkspace(PERMISSIONS.MESSAGES_SEND),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        participantIds: z.array(z.string()).min(1),
        isGroup: z.boolean().optional(),
        name: z.string().max(100).optional(),
        description: z.string().max(400).optional(),
      });
      const body = schema.parse(req.body);
      const uniqueParticipants = Array.from(new Set([req.user!.id, ...body.participantIds]));
      const isGroup = body.isGroup ?? uniqueParticipants.length > 2;

      if (!isGroup && uniqueParticipants.length === 2) {
        const otherUserId = uniqueParticipants.find((id) => id !== req.user!.id)!;
        const existing = await prisma.directConversation.findFirst({
          where: {
            workspaceId: req.workspace!.id,
            isGroup: false,
            AND: [
              { members: { some: { userId: req.user!.id } } },
              { members: { some: { userId: otherUserId } } },
            ],
          },
          include: {
            members: {
              include: {
                user: {
                  select: {
                    id: true,
                    fullName: true,
                    displayName: true,
                    avatarUrl: true,
                    presence: true,
                  },
                },
              },
            },
          },
        });
        if (existing) {
          sendSuccess(res, existing);
          return;
        }
      }

      const conversation = await prisma.directConversation.create({
        data: {
          workspaceId: req.workspace!.id,
          isGroup,
          name: body.name ?? null,
          description: body.description ?? null,
          createdById: req.user!.id,
          members: {
            create: uniqueParticipants.map((uid) => ({
              userId: uid,
              role: uid === req.user!.id ? 'admin' : 'member',
            })),
          },
        },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  displayName: true,
                  avatarUrl: true,
                  presence: true,
                },
              },
            },
          },
        },
      });

      sendSuccess(res, conversation, 201);
    } catch (err) {
      next(err);
    }
  }
);

conversationsRouter.get(
  '/:conversationId/messages',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const membership = await prisma.conversationMember.findUnique({
        where: {
          conversationId_userId: {
            conversationId: p(req.params.conversationId),
            userId: req.user!.id,
          },
        },
      });
      if (!membership) {
        throw new AppError(403, 'FORBIDDEN_DM', 'You are not a participant in this conversation');
      }

      const limit = Math.min(Number(req.query.limit || 50), 100);
      const messages = await prisma.message.findMany({
        where: {
          conversationId: p(req.params.conversationId),
          parentMessageId: null,
          deletedAt: null,
          isScheduledSent: true,
        },
        include: {
          sender: {
            select: { id: true, fullName: true, displayName: true, avatarUrl: true, presence: true },
          },
          reactions: {
            include: { user: { select: { id: true, fullName: true } } },
          },
          attachments: { include: { file: true } },
          threadMeta: true,
          readReceipts: true,
        },
        orderBy: { createdAt: 'asc' },
        take: limit,
      });

      await prisma.conversationMember.update({
        where: { id: membership.id },
        data: { lastReadAt: new Date() },
      });

      sendSuccess(res, messages);
    } catch (err) {
      next(err);
    }
  }
);

conversationsRouter.patch(
  '/:conversationId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          name: z.string().max(100).optional(),
          description: z.string().max(400).optional(),
          isMuted: z.boolean().optional(),
          isArchived: z.boolean().optional(),
          isBlocked: z.boolean().optional(),
        })
        .parse(req.body);

      const membership = await prisma.conversationMember.findUnique({
        where: {
          conversationId_userId: {
            conversationId: p(req.params.conversationId),
            userId: req.user!.id,
          },
        },
      });
      if (!membership) throw new AppError(403, 'FORBIDDEN_DM', 'Not a conversation participant');

      if (body.name !== undefined || body.description !== undefined) {
        await prisma.directConversation.update({
          where: { id: p(req.params.conversationId) },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
          },
        });
      }

      const updatedMember = await prisma.conversationMember.update({
        where: { id: membership.id },
        data: {
          ...(body.isMuted !== undefined ? { isMuted: body.isMuted } : {}),
          ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
          ...(body.isBlocked !== undefined ? { isBlocked: body.isBlocked } : {}),
        },
      });

      sendSuccess(res, updatedMember);
    } catch (err) {
      next(err);
    }
  }
);

conversationsRouter.post(
  '/:conversationId/participants',
  requireWorkspace(PERMISSIONS.MESSAGES_SEND),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { userId } = z.object({ userId: z.string() }).parse(req.body);
      const member = await prisma.conversationMember.upsert({
        where: { conversationId_userId: { conversationId: p(req.params.conversationId), userId } },
        update: {},
        create: { conversationId: p(req.params.conversationId), userId },
      });
      sendSuccess(res, member, 201);
    } catch (err) {
      next(err);
    }
  }
);

conversationsRouter.delete(
  '/:conversationId/leave',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.conversationMember.deleteMany({
        where: { conversationId: p(req.params.conversationId), userId: req.user!.id },
      });
      sendSuccess(res, { left: true });
    } catch (err) {
      next(err);
    }
  }
);
