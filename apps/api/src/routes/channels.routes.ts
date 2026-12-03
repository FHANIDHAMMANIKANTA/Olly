import { Router } from 'express';
import { z } from 'zod';
import { createChannelSchema, PERMISSIONS, SOCKET_EVENTS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { emitToRoom, emitToWorkspace } from '../services/realtime.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const channelsRouter = Router();
channelsRouter.use(requireAuth);

channelsRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const includeArchived = req.query.archived === 'true';
      const channels = await prisma.channel.findMany({
        where: {
          workspaceId: req.workspace!.id,
          deletedAt: null,
          ...(includeArchived ? {} : { isArchived: false }),
          OR: [
            { isPrivate: false },
            { members: { some: { userId: req.user!.id } } },
          ],
        },
        include: {
          _count: { select: { members: true, messages: true } },
          members: {
            where: { userId: req.user!.id },
            select: { role: true, isMuted: true, notificationLevel: true, lastReadAt: true },
          },
        },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });

      const enriched = await Promise.all(
        channels.map(async (ch) => {
          const membership = ch.members[0] || null;
          const unreadCount = membership
            ? await prisma.message.count({
                where: {
                  channelId: ch.id,
                  parentMessageId: null,
                  deletedAt: null,
                  createdAt: { gt: membership.lastReadAt },
                  senderId: { not: req.user!.id },
                },
              })
            : 0;
          return {
            ...ch,
            isMember: Boolean(membership),
            membership,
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

channelsRouter.post(
  '/',
  requireWorkspace(PERMISSIONS.CHANNELS_CREATE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createChannelSchema.parse(req.body);
      const isPrivate =
        body.type === 'private'
          ? true
          : body.type === 'public'
            ? false
            : body.isPrivate;

      const existing = await prisma.channel.findUnique({
        where: { workspaceId_name: { workspaceId: req.workspace!.id, name: body.name } },
      });
      if (existing) {
        throw new AppError(409, 'CHANNEL_EXISTS', `Channel #${body.name} already exists`);
      }

      const uniqueMembers = Array.from(new Set([req.user!.id, ...body.memberIds]));

      const channel = await prisma.channel.create({
        data: {
          workspaceId: req.workspace!.id,
          name: body.name,
          description: body.description,
          topic: body.topic,
          purpose: body.purpose,
          type: body.type,
          isPrivate,
          createdById: req.user!.id,
          expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
          members: {
            create: uniqueMembers.map((uid) => ({
              userId: uid,
              role: uid === req.user!.id ? 'admin' : 'member',
            })),
          },
        },
        include: {
          _count: { select: { members: true } },
        },
      });

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'channel.created',
        targetType: 'channel',
        targetId: channel.id,
        details: { name: channel.name, type: channel.type, isPrivate },
      });

      if (!channel.isPrivate) {
        emitToWorkspace(req.workspace!.id, 'channel:created', channel);
      }

      sendSuccess(res, channel, 201);
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.get(
  '/:channelId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const channel = await prisma.channel.findFirst({
        where: { id: p(req.params.channelId), workspaceId: req.workspace!.id, deletedAt: null },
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
                },
              },
            },
          },
          pinnedMessages: {
            include: {
              message: {
                include: {
                  sender: { select: { id: true, fullName: true, avatarUrl: true } },
                },
              },
            },
          },
        },
      });

      if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');
      if (channel.isPrivate && !channel.members.some((m) => m.userId === req.user!.id)) {
        throw new AppError(403, 'CHANNEL_FORBIDDEN', 'Private channel access denied');
      }

      sendSuccess(res, channel);
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.patch(
  '/:channelId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const channel = await prisma.channel.findFirst({
        where: { id: p(req.params.channelId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');

      const schema = z.object({
        name: z.string().trim().min(2).max(60).optional(),
        description: z.string().max(500).optional(),
        topic: z.string().max(250).optional(),
        purpose: z.string().max(500).optional(),
        isArchived: z.boolean().optional(),
      });
      const body = schema.parse(req.body);

      const membership = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId: channel.id, userId: req.user!.id } },
      });
      const canManage =
        req.workspace!.permissions.has(PERMISSIONS.CHANNELS_MANAGE) ||
        membership?.role === 'admin' ||
        channel.createdById === req.user!.id;

      if (!canManage) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to edit this channel');
      }

      const updated = await prisma.channel.update({
        where: { id: channel.id },
        data: body,
      });

      emitToRoom(`channel:${channel.id}`, 'channel:updated', updated);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.delete(
  '/:channelId',
  requireWorkspace(PERMISSIONS.CHANNELS_DELETE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const channel = await prisma.channel.findFirst({
        where: { id: p(req.params.channelId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');

      await prisma.channel.update({
        where: { id: channel.id },
        data: { deletedAt: new Date() },
      });
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'channel.deleted',
        targetType: 'channel',
        targetId: channel.id,
      });
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.post(
  '/:channelId/join',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const channel = await prisma.channel.findFirst({
        where: { id: p(req.params.channelId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');
      if (channel.isPrivate) {
        throw new AppError(403, 'PRIVATE_CHANNEL', 'Cannot self-join a private channel');
      }
      const membership = await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: channel.id, userId: req.user!.id } },
        update: {},
        create: { channelId: channel.id, userId: req.user!.id, role: 'member' },
      });
      emitToRoom(`channel:${channel.id}`, SOCKET_EVENTS.CHANNEL_MEMBER_ADDED, {
        channelId: channel.id,
        userId: req.user!.id,
      });
      sendSuccess(res, membership);
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.post(
  '/:channelId/leave',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.channelMember.deleteMany({
        where: { channelId: p(req.params.channelId), userId: req.user!.id },
      });
      emitToRoom(`channel:${p(req.params.channelId)}`, SOCKET_EVENTS.CHANNEL_MEMBER_REMOVED, {
        channelId: p(req.params.channelId),
        userId: req.user!.id,
      });
      sendSuccess(res, { left: true });
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.post(
  '/:channelId/members',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { userId } = z.object({ userId: z.string() }).parse(req.body);
      const channel = await prisma.channel.findFirst({
        where: { id: p(req.params.channelId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');

      const member = await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: channel.id, userId } },
        update: {},
        create: { channelId: channel.id, userId, role: 'member' },
      });
      emitToRoom(`channel:${channel.id}`, SOCKET_EVENTS.CHANNEL_MEMBER_ADDED, {
        channelId: channel.id,
        userId,
      });
      sendSuccess(res, member, 201);
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.delete(
  '/:channelId/members/:userId',
  requireWorkspace(PERMISSIONS.CHANNELS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.channelMember.deleteMany({
        where: { channelId: p(req.params.channelId), userId: p(req.params.userId) },
      });
      emitToRoom(`channel:${p(req.params.channelId)}`, SOCKET_EVENTS.CHANNEL_MEMBER_REMOVED, {
        channelId: p(req.params.channelId),
        userId: p(req.params.userId),
      });
      sendSuccess(res, { removed: true });
    } catch (err) {
      next(err);
    }
  }
);

channelsRouter.patch(
  '/:channelId/preferences',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          isMuted: z.boolean().optional(),
          notificationLevel: z.enum(['all', 'mentions', 'none']).optional(),
          markRead: z.boolean().optional(),
        })
        .parse(req.body);

      const updated = await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: p(req.params.channelId), userId: req.user!.id } },
        update: {
          ...(body.isMuted !== undefined ? { isMuted: body.isMuted } : {}),
          ...(body.notificationLevel ? { notificationLevel: body.notificationLevel } : {}),
          ...(body.markRead ? { lastReadAt: new Date() } : {}),
        },
        create: {
          channelId: p(req.params.channelId),
          userId: req.user!.id,
          isMuted: body.isMuted ?? false,
          notificationLevel: body.notificationLevel ?? 'all',
          lastReadAt: new Date(),
        },
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);
