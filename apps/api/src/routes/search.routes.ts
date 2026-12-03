import { Router } from 'express';
import { PERMISSIONS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { sendSuccess } from '../utils/response.js';

export const searchRouter = Router();
searchRouter.use(requireAuth);

searchRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = ((req.query.q as string) || '').trim();
      const fromUserId = req.query.fromUserId as string | undefined;
      const inChannelId = req.query.inChannelId as string | undefined;
      const after = req.query.after as string | undefined;
      const before = req.query.before as string | undefined;
      const fileType = req.query.fileType as string | undefined;
      const hasAttachments = req.query.hasAttachments === 'true';
      const hasLinks = req.query.hasLinks === 'true';
      const mentionsMe = req.query.mentions === 'true';

      if (q) {
        await prisma.searchHistory.create({
          data: {
            workspaceId: req.workspace!.id,
            userId: req.user!.id,
            query: q,
            filtersJson: JSON.stringify({
              fromUserId,
              inChannelId,
              after,
              before,
              fileType,
              hasAttachments,
              hasLinks,
            }),
          },
        });
      }

      // Only search channels user has access to
      const accessibleChannels = await prisma.channel.findMany({
        where: {
          workspaceId: req.workspace!.id,
          deletedAt: null,
          OR: [{ isPrivate: false }, { members: { some: { userId: req.user!.id } } }],
        },
        select: { id: true, name: true, description: true, isPrivate: true },
      });
      const accessibleChannelIds = accessibleChannels.map((c) => c.id);

      const accessibleDms = await prisma.directConversation.findMany({
        where: {
          workspaceId: req.workspace!.id,
          members: { some: { userId: req.user!.id } },
        },
        select: { id: true },
      });
      const accessibleDmIds = accessibleDms.map((d) => d.id);

      const selfUser = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { fullName: true, displayName: true },
      });
      const selfMentionHandle = `@${(selfUser?.displayName || selfUser?.fullName?.split(' ')[0] || '').toLowerCase()}`;

      const messageWhere: Record<string, unknown> = {
        workspaceId: req.workspace!.id,
        deletedAt: null,
        isScheduledSent: true,
        OR: [
          { channelId: { in: inChannelId ? [inChannelId] : accessibleChannelIds } },
          ...(!inChannelId ? [{ conversationId: { in: accessibleDmIds } }] : []),
        ],
        ...(fromUserId ? { senderId: fromUserId } : {}),
        ...(after || before
          ? {
              createdAt: {
                ...(after ? { gte: new Date(after) } : {}),
                ...(before ? { lte: new Date(before) } : {}),
              },
            }
          : {}),
        ...(q ? { content: { contains: q } } : {}),
        ...(hasLinks ? { content: { contains: 'http' } } : {}),
        ...(hasAttachments ? { attachments: { some: {} } } : {}),
        ...(mentionsMe ? { content: { contains: selfMentionHandle } } : {}),
      };

      const [messages, files, canvases, members] = await Promise.all([
        prisma.message.findMany({
          where: messageWhere,
          include: {
            sender: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
            channel: { select: { id: true, name: true } },
            attachments: { include: { file: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        prisma.fileRecord.findMany({
          where: {
            workspaceId: req.workspace!.id,
            deletedAt: null,
            ...(q ? { originalName: { contains: q } } : {}),
            ...(fileType ? { category: fileType } : {}),
            ...(fromUserId ? { uploaderId: fromUserId } : {}),
            ...(inChannelId ? { channelId: inChannelId } : {}),
          },
          include: {
            uploader: { select: { id: true, fullName: true, avatarUrl: true } },
            channel: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.canvas.findMany({
          where: {
            workspaceId: req.workspace!.id,
            deletedAt: null,
            ...(q
              ? { OR: [{ title: { contains: q } }, { contentJson: { contains: q } }] }
              : {}),
          },
          include: { createdBy: { select: { id: true, fullName: true } } },
          take: 20,
        }),
        prisma.workspaceMember.findMany({
          where: {
            workspaceId: req.workspace!.id,
            isDeactivated: false,
            ...(q
              ? {
                  user: {
                    OR: [
                      { fullName: { contains: q } },
                      { email: { contains: q } },
                      { jobTitle: { contains: q } },
                    ],
                  },
                }
              : {}),
          },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                displayName: true,
                email: true,
                jobTitle: true,
                avatarUrl: true,
                presence: true,
              },
            },
          },
          take: 20,
        }),
      ]);

      const matchingChannels = q
        ? accessibleChannels.filter(
            (c) =>
              c.name.toLowerCase().includes(q.toLowerCase()) ||
              c.description.toLowerCase().includes(q.toLowerCase())
          )
        : accessibleChannels.slice(0, 10);

      sendSuccess(res, {
        query: q,
        messages,
        files,
        canvases,
        channels: matchingChannels,
        users: members.map((m) => m.user),
      });
    } catch (err) {
      next(err);
    }
  }
);

searchRouter.get(
  '/history',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const history = await prisma.searchHistory.findMany({
        where: { workspaceId: req.workspace!.id, userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 15,
      });
      sendSuccess(res, history);
    } catch (err) {
      next(err);
    }
  }
);
