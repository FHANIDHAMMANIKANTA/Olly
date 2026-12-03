import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, sendMessageSchema, SOCKET_EVENTS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { createNotification } from '../services/notification.service.js';
import { emitToRoom, emitToWorkspace } from '../services/realtime.js';
import { dispatchWorkflowEvent } from '../services/workflow.service.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const messagesRouter = Router();
messagesRouter.use(requireAuth);

const messageInclude = {
  sender: {
    select: {
      id: true,
      fullName: true,
      displayName: true,
      avatarUrl: true,
      jobTitle: true,
      presence: true,
    },
  },
  reactions: {
    include: { user: { select: { id: true, fullName: true } } },
  },
  attachments: {
    include: { file: true },
  },
  threadMeta: true,
  readReceipts: {
    select: { userId: true, readAt: true },
  },
};

messagesRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const channelId = req.query.channelId as string | undefined;
      const conversationId = req.query.conversationId as string | undefined;
      const limit = Math.min(Number(req.query.limit || 50), 100);
      const before = req.query.before as string | undefined;

      if (!channelId && !conversationId) {
        // Return recent workspace activity across accessible channels
        const channels = await prisma.channel.findMany({
          where: {
            workspaceId: req.workspace!.id,
            deletedAt: null,
            OR: [{ isPrivate: false }, { members: { some: { userId: req.user!.id } } }],
          },
          select: { id: true },
        });
        const messages = await prisma.message.findMany({
          where: {
            workspaceId: req.workspace!.id,
            channelId: { in: channels.map((c) => c.id) },
            parentMessageId: null,
            deletedAt: null,
            isScheduledSent: true,
          },
          include: {
            ...messageInclude,
            channel: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: limit,
        });
        sendSuccess(res, messages);
        return;
      }

      if (channelId) {
        const channel = await prisma.channel.findFirst({
          where: { id: channelId, workspaceId: req.workspace!.id, deletedAt: null },
        });
        if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');
        if (channel.isPrivate) {
          const member = await prisma.channelMember.findUnique({
            where: { channelId_userId: { channelId, userId: req.user!.id } },
          });
          if (!member) throw new AppError(403, 'CHANNEL_FORBIDDEN', 'Private channel access denied');
        }
        await prisma.channelMember.updateMany({
          where: { channelId, userId: req.user!.id },
          data: { lastReadAt: new Date() },
        });
      }

      if (conversationId) {
        const member = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId, userId: req.user!.id } },
        });
        if (!member) throw new AppError(403, 'FORBIDDEN_DM', 'Not a participant');
        await prisma.conversationMember.update({
          where: { id: member.id },
          data: { lastReadAt: new Date() },
        });
      }

      const messages = await prisma.message.findMany({
        where: {
          workspaceId: req.workspace!.id,
          ...(channelId ? { channelId } : { conversationId }),
          parentMessageId: null,
          deletedAt: null,
          isScheduledSent: true,
          ...(before ? { createdAt: { lt: new Date(before) } } : {}),
        },
        include: messageInclude,
        orderBy: { createdAt: 'asc' },
        take: limit,
      });

      sendSuccess(res, messages);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/',
  requireWorkspace(PERMISSIONS.MESSAGES_SEND),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = sendMessageSchema.parse(req.body);
      if (!body.channelId && !body.conversationId) {
        throw new AppError(400, 'TARGET_REQUIRED', 'Either channelId or conversationId is required');
      }
      if (!body.content.trim() && body.attachments.length === 0) {
        throw new AppError(400, 'EMPTY_MESSAGE', 'Message content or attachment is required');
      }

      // Idempotency check
      if (body.clientMutationId) {
        const dup = await prisma.message.findFirst({
          where: {
            workspaceId: req.workspace!.id,
            senderId: req.user!.id,
            clientMutationId: body.clientMutationId,
          },
          include: messageInclude,
        });
        if (dup) {
          sendSuccess(res, dup);
          return;
        }
      }

      if (body.channelId) {
        const channel = await prisma.channel.findFirst({
          where: { id: body.channelId, workspaceId: req.workspace!.id, deletedAt: null },
        });
        if (!channel || channel.isArchived) {
          throw new AppError(404, 'CHANNEL_UNAVAILABLE', 'Channel not found or archived');
        }
        if (
          (channel.type === 'readonly' || channel.type === 'announcement') &&
          !req.workspace!.permissions.has(PERMISSIONS.CHANNELS_MANAGE)
        ) {
          throw new AppError(403, 'READONLY_CHANNEL', 'Only channel managers can post in this channel');
        }
        if (channel.isPrivate) {
          const chMem = await prisma.channelMember.findUnique({
            where: { channelId_userId: { channelId: channel.id, userId: req.user!.id } },
          });
          if (!chMem) throw new AppError(403, 'CHANNEL_FORBIDDEN', 'Not a member of this channel');
        }
      }

      if (body.conversationId) {
        const dmMem = await prisma.conversationMember.findUnique({
          where: { conversationId_userId: { conversationId: body.conversationId, userId: req.user!.id } },
        });
        if (!dmMem) throw new AppError(403, 'DM_FORBIDDEN', 'Not a member of this conversation');
      }

      const scheduledDate = body.scheduledFor ? new Date(body.scheduledFor) : null;
      const isFutureScheduled = Boolean(scheduledDate && scheduledDate > new Date());

      const message = await prisma.message.create({
        data: {
          workspaceId: req.workspace!.id,
          channelId: body.channelId ?? null,
          conversationId: body.conversationId ?? null,
          parentMessageId: body.parentMessageId ?? null,
          senderId: req.user!.id,
          content: body.content,
          contentHtml: body.contentHtml ?? null,
          scheduledFor: scheduledDate,
          isScheduledSent: !isFutureScheduled,
          clientMutationId: body.clientMutationId ?? null,
          attachments:
            body.attachments.length > 0
              ? { create: body.attachments.map((fileId) => ({ fileId })) }
              : undefined,
        },
        include: messageInclude,
      });

      // Thread tracking
      if (body.parentMessageId) {
        await prisma.messageThread.upsert({
          where: { rootMessageId: body.parentMessageId },
          update: { replyCount: { increment: 1 }, lastReplyAt: new Date() },
          create: { rootMessageId: body.parentMessageId, replyCount: 1, lastReplyAt: new Date() },
        });
        await prisma.threadFollow.upsert({
          where: { messageId_userId: { messageId: body.parentMessageId, userId: req.user!.id } },
          update: {},
          create: { messageId: body.parentMessageId, userId: req.user!.id },
        });
      }

      if (body.conversationId) {
        await prisma.directConversation.update({
          where: { id: body.conversationId },
          data: { updatedAt: new Date() },
        });
      }

      if (!isFutureScheduled) {
        const room = body.channelId
          ? `channel:${body.channelId}`
          : `conversation:${body.conversationId}`;

        if (body.parentMessageId) {
          emitToRoom(room, SOCKET_EVENTS.THREAD_REPLY, {
            parentMessageId: body.parentMessageId,
            reply: message,
          });
          // Notify thread followers
          const followers = await prisma.threadFollow.findMany({
            where: { messageId: body.parentMessageId, userId: { not: req.user!.id } },
          });
          for (const f of followers) {
            await createNotification({
              workspaceId: req.workspace!.id,
              userId: f.userId,
              type: 'thread_reply',
              title: `${message.sender.fullName} replied in a thread`,
              body: message.content.slice(0, 120),
              actorId: req.user!.id,
              entityType: 'message',
              entityId: body.parentMessageId,
              linkUrl: body.channelId ? `/app/channels/${body.channelId}` : `/app/dm/${body.conversationId}`,
            });
          }
        } else {
          emitToRoom(room, SOCKET_EVENTS.MESSAGE_NEW, message);
        }

        // Handle @mentions (users, @channel, @here, @group)
        const mentions = body.content.match(/@([a-zA-Z0-9._-]+)/g) || [];
        if (mentions.length > 0 && body.channelId) {
          const cleanHandles = mentions.map((m) => m.slice(1).toLowerCase());
          const wsMembers = await prisma.workspaceMember.findMany({
            where: { workspaceId: req.workspace!.id, isDeactivated: false },
            include: { user: true },
          });
          const notifiedIds = new Set<string>();

          if (cleanHandles.includes('channel') || cleanHandles.includes('here')) {
            const chMembers = await prisma.channelMember.findMany({
              where: { channelId: body.channelId, userId: { not: req.user!.id } },
            });
            for (const cm of chMembers) notifiedIds.add(cm.userId);
          }

          for (const wm of wsMembers) {
            const handle = (wm.user.displayName || wm.user.fullName.split(' ')[0]).toLowerCase();
            if (wm.userId !== req.user!.id && cleanHandles.includes(handle)) {
              notifiedIds.add(wm.userId);
            }
          }

          const groups = await prisma.userGroup.findMany({
            where: { workspaceId: req.workspace!.id, handle: { in: cleanHandles } },
            include: { members: true },
          });
          for (const g of groups) {
            for (const gm of g.members) {
              if (gm.userId !== req.user!.id) notifiedIds.add(gm.userId);
            }
          }

          for (const uid of notifiedIds) {
            await createNotification({
              workspaceId: req.workspace!.id,
              userId: uid,
              type: 'mention',
              title: `${message.sender.fullName} mentioned you`,
              body: message.content.slice(0, 120),
              actorId: req.user!.id,
              entityType: 'message',
              entityId: message.id,
              linkUrl: `/app/channels/${body.channelId}`,
            });
          }
        }

        // Notify DM recipients
        if (body.conversationId) {
          const dmRecipients = await prisma.conversationMember.findMany({
            where: {
              conversationId: body.conversationId,
              userId: { not: req.user!.id },
              isMuted: false,
            },
          });
          for (const r of dmRecipients) {
            await createNotification({
              workspaceId: req.workspace!.id,
              userId: r.userId,
              type: 'message',
              title: `New message from ${message.sender.fullName}`,
              body: message.content.slice(0, 120),
              actorId: req.user!.id,
              entityType: 'conversation',
              entityId: body.conversationId,
              linkUrl: `/app/dm/${body.conversationId}`,
            });
          }
        }

        // Trigger workflows
        if (body.channelId) {
          await dispatchWorkflowEvent({
            workspaceId: req.workspace!.id,
            triggerType: 'message_created',
            payload: {
              messageId: message.id,
              channelId: body.channelId,
              senderId: req.user!.id,
              content: body.content,
            },
          });
          await dispatchWorkflowEvent({
            workspaceId: req.workspace!.id,
            triggerType: 'keyword_matched',
            payload: {
              messageId: message.id,
              channelId: body.channelId,
              senderId: req.user!.id,
              content: body.content,
            },
          });
        }
      }

      sendSuccess(res, message, 201);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.patch(
  '/:messageId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { content, contentHtml } = z
        .object({ content: z.string().min(1).max(10000), contentHtml: z.string().optional() })
        .parse(req.body);

      const existing = await prisma.message.findFirst({
        where: { id: p(req.params.messageId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!existing) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found');
      if (existing.senderId !== req.user!.id) {
        throw new AppError(403, 'FORBIDDEN', 'You can only edit your own messages');
      }

      const updated = await prisma.message.update({
        where: { id: existing.id },
        data: { content, ...(contentHtml !== undefined ? { contentHtml } : {}), isEdited: true },
        include: messageInclude,
      });

      const room = existing.channelId
        ? `channel:${existing.channelId}`
        : `conversation:${existing.conversationId}`;
      emitToRoom(room, SOCKET_EVENTS.MESSAGE_UPDATE, updated);

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.delete(
  '/:messageId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await prisma.message.findFirst({
        where: { id: p(req.params.messageId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!existing) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found');

      const canDelete =
        existing.senderId === req.user!.id ||
        req.workspace!.permissions.has(PERMISSIONS.MESSAGES_DELETE_ANY);
      if (!canDelete) {
        throw new AppError(403, 'FORBIDDEN', 'Cannot delete this message');
      }

      await prisma.message.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });

      const room = existing.channelId
        ? `channel:${existing.channelId}`
        : `conversation:${existing.conversationId}`;
      emitToRoom(room, SOCKET_EVENTS.MESSAGE_DELETE, {
        messageId: existing.id,
        channelId: existing.channelId,
        conversationId: existing.conversationId,
      });

      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/:messageId/reactions',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { emoji } = z.object({ emoji: z.string().min(1).max(32) }).parse(req.body);
      const message = await prisma.message.findFirst({
        where: { id: p(req.params.messageId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!message) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found');

      const existing = await prisma.messageReaction.findUnique({
        where: { messageId_userId_emoji: { messageId: message.id, userId: req.user!.id, emoji } },
      });

      let action: 'added' | 'removed' = 'added';
      if (existing) {
        await prisma.messageReaction.delete({ where: { id: existing.id } });
        action = 'removed';
      } else {
        await prisma.messageReaction.create({
          data: { messageId: message.id, userId: req.user!.id, emoji },
        });
      }

      const reactions = await prisma.messageReaction.findMany({
        where: { messageId: message.id },
        include: { user: { select: { id: true, fullName: true } } },
      });

      const room = message.channelId
        ? `channel:${message.channelId}`
        : `conversation:${message.conversationId}`;
      emitToRoom(room, SOCKET_EVENTS.MESSAGE_REACTION, {
        messageId: message.id,
        reactions,
        action,
        emoji,
        userId: req.user!.id,
      });

      sendSuccess(res, { action, reactions });
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.get(
  '/:messageId/threads',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const root = await prisma.message.findFirst({
        where: { id: p(req.params.messageId), workspaceId: req.workspace!.id, deletedAt: null },
        include: messageInclude,
      });
      if (!root) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Root message not found');

      const replies = await prisma.message.findMany({
        where: { parentMessageId: root.id, deletedAt: null },
        include: messageInclude,
        orderBy: { createdAt: 'asc' },
      });

      const following = await prisma.threadFollow.findUnique({
        where: { messageId_userId: { messageId: root.id, userId: req.user!.id } },
      });

      sendSuccess(res, { root, replies, isFollowing: Boolean(following) });
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/:messageId/threads/follow',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { follow } = z.object({ follow: z.boolean() }).parse(req.body);
      if (follow) {
        await prisma.threadFollow.upsert({
          where: { messageId_userId: { messageId: p(req.params.messageId), userId: req.user!.id } },
          update: {},
          create: { messageId: p(req.params.messageId), userId: req.user!.id },
        });
      } else {
        await prisma.threadFollow.deleteMany({
          where: { messageId: p(req.params.messageId), userId: req.user!.id },
        });
      }
      sendSuccess(res, { following: follow });
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/:messageId/threads/resolve',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { resolved } = z.object({ resolved: z.boolean() }).parse(req.body);
      const thread = await prisma.messageThread.upsert({
        where: { rootMessageId: p(req.params.messageId) },
        update: { isResolved: resolved, resolvedById: resolved ? req.user!.id : null },
        create: {
          rootMessageId: p(req.params.messageId),
          isResolved: resolved,
          resolvedById: resolved ? req.user!.id : null,
        },
      });
      sendSuccess(res, thread);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.get(
  '/threads/all',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const threads = await prisma.messageThread.findMany({
        where: {
          rootMessage: {
            workspaceId: req.workspace!.id,
            deletedAt: null,
            OR: [
              { senderId: req.user!.id },
              { replies: { some: { senderId: req.user!.id } } },
              { threadFollows: { some: { userId: req.user!.id } } },
            ],
          },
        },
        include: {
          rootMessage: {
            include: {
              ...messageInclude,
              channel: { select: { id: true, name: true } },
              replies: {
                where: { deletedAt: null },
                include: messageInclude,
                orderBy: { createdAt: 'asc' },
              },
            },
          },
        },
        orderBy: { lastReplyAt: 'desc' },
        take: 40,
      });
      sendSuccess(res, threads);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/:messageId/pin',
  requireWorkspace(PERMISSIONS.MESSAGES_PIN),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const msg = await prisma.message.findFirst({
        where: { id: p(req.params.messageId), workspaceId: req.workspace!.id, deletedAt: null },
      });
      if (!msg || !msg.channelId) {
        throw new AppError(400, 'PIN_FAILED', 'Only channel messages can be pinned');
      }

      const existing = await prisma.pinnedMessage.findUnique({
        where: { channelId_messageId: { channelId: msg.channelId, messageId: msg.id } },
      });
      if (existing) {
        await prisma.$transaction([
          prisma.pinnedMessage.delete({ where: { id: existing.id } }),
          prisma.message.update({ where: { id: msg.id }, data: { isPinned: false } }),
        ]);
        sendSuccess(res, { pinned: false });
        return;
      }

      await prisma.$transaction([
        prisma.pinnedMessage.create({
          data: {
            workspaceId: req.workspace!.id,
            channelId: msg.channelId,
            messageId: msg.id,
            pinnedById: req.user!.id,
          },
        }),
        prisma.message.update({ where: { id: msg.id }, data: { isPinned: true } }),
      ]);
      sendSuccess(res, { pinned: true });
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/:messageId/bookmark',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await prisma.bookmark.findUnique({
        where: { userId_messageId: { userId: req.user!.id, messageId: p(req.params.messageId) } },
      });
      if (existing) {
        await prisma.bookmark.delete({ where: { id: existing.id } });
        sendSuccess(res, { bookmarked: false });
        return;
      }
      await prisma.bookmark.create({
        data: {
          workspaceId: req.workspace!.id,
          userId: req.user!.id,
          messageId: p(req.params.messageId),
          note: typeof req.body?.note === 'string' ? req.body.note : null,
        },
      });
      sendSuccess(res, { bookmarked: true });
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.get(
  '/bookmarks/list',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const bookmarks = await prisma.bookmark.findMany({
        where: { workspaceId: req.workspace!.id, userId: req.user!.id },
        include: {
          message: {
            include: {
              ...messageInclude,
              channel: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, bookmarks);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/:messageId/read',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const receipt = await prisma.readReceipt.upsert({
        where: { messageId_userId: { messageId: p(req.params.messageId), userId: req.user!.id } },
        update: { readAt: new Date() },
        create: { messageId: p(req.params.messageId), userId: req.user!.id },
      });
      emitToWorkspace(req.workspace!.id, SOCKET_EVENTS.MESSAGE_READ, {
        messageId: p(req.params.messageId),
        userId: req.user!.id,
        readAt: receipt.readAt,
      });
      sendSuccess(res, receipt);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.get(
  '/drafts/list',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const drafts = await prisma.messageDraft.findMany({
        where: { workspaceId: req.workspace!.id, userId: req.user!.id },
        orderBy: { updatedAt: 'desc' },
      });
      sendSuccess(res, drafts);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.put(
  '/drafts/save',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          channelId: z.string().optional().nullable(),
          conversationId: z.string().optional().nullable(),
          content: z.string(),
        })
        .parse(req.body);

      const existing = await prisma.messageDraft.findFirst({
        where: {
          workspaceId: req.workspace!.id,
          userId: req.user!.id,
          channelId: body.channelId ?? null,
          conversationId: body.conversationId ?? null,
        },
      });

      if (!body.content.trim()) {
        if (existing) await prisma.messageDraft.delete({ where: { id: existing.id } });
        sendSuccess(res, { cleared: true });
        return;
      }

      const draft = existing
        ? await prisma.messageDraft.update({
            where: { id: existing.id },
            data: { content: body.content },
          })
        : await prisma.messageDraft.create({
            data: {
              workspaceId: req.workspace!.id,
              userId: req.user!.id,
              channelId: body.channelId ?? null,
              conversationId: body.conversationId ?? null,
              content: body.content,
            },
          });
      sendSuccess(res, draft);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.get(
  '/emojis/list',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const emojis = await prisma.customEmoji.findMany({
        where: { workspaceId: req.workspace!.id },
        orderBy: { name: 'asc' },
      });
      sendSuccess(res, emojis);
    } catch (err) {
      next(err);
    }
  }
);

messagesRouter.post(
  '/emojis',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          name: z.string().trim().min(2).max(32),
          imageUrl: z.string().min(1).max(500),
        })
        .parse(req.body);
      const emoji = await prisma.customEmoji.create({
        data: {
          workspaceId: req.workspace!.id,
          name: body.name.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
          imageUrl: body.imageUrl,
          createdById: req.user!.id,
        },
      });
      sendSuccess(res, emoji, 201);
    } catch (err) {
      next(err);
    }
  }
);
