import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, SOCKET_EVENTS } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { createNotification } from '../services/notification.service.js';
import { emitToRoom, emitToWorkspace } from '../services/realtime.js';
import { generateSecureToken } from '../utils/crypto.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const meetingsRouter = Router();
meetingsRouter.use(requireAuth);

meetingsRouter.get(
  '/ice-config',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  (_req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: env.STUN_URLS },
    ];
    if (env.TURN_URL) {
      iceServers.push({
        urls: env.TURN_URL,
        ...(env.TURN_USERNAME ? { username: env.TURN_USERNAME } : {}),
        ...(env.TURN_CREDENTIAL ? { credential: env.TURN_CREDENTIAL } : {}),
      });
    }
    sendSuccess(res, { iceServers, turnConfigured: Boolean(env.TURN_URL) });
  }
);

meetingsRouter.get(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const meetings = await prisma.meeting.findMany({
        where: { workspaceId: req.workspace!.id },
        include: {
          host: { select: { id: true, fullName: true, avatarUrl: true } },
          channel: { select: { id: true, name: true } },
          participants: {
            where: { leftAt: null },
            include: {
              user: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      sendSuccess(res, meetings);
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.post(
  '/',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(2).max(120),
        description: z.string().max(500).optional(),
        channelId: z.string().optional().nullable(),
        conversationId: z.string().optional().nullable(),
        isHuddle: z.boolean().optional().default(true),
        scheduledStart: z.string().datetime().optional().nullable(),
        scheduledEnd: z.string().datetime().optional().nullable(),
        inviteeIds: z.array(z.string()).optional().default([]),
      });
      const body = schema.parse(req.body);
      const isScheduled = Boolean(body.scheduledStart && new Date(body.scheduledStart) > new Date());

      const meeting = await prisma.meeting.create({
        data: {
          workspaceId: req.workspace!.id,
          hostId: req.user!.id,
          channelId: body.channelId ?? null,
          conversationId: body.conversationId ?? null,
          title: body.title,
          description: body.description ?? null,
          isHuddle: body.isHuddle,
          roomCode: generateSecureToken(6),
          status: isScheduled ? 'scheduled' : 'live',
          scheduledStart: body.scheduledStart ? new Date(body.scheduledStart) : null,
          scheduledEnd: body.scheduledEnd ? new Date(body.scheduledEnd) : null,
          startedAt: isScheduled ? null : new Date(),
          participants: !isScheduled
            ? { create: { userId: req.user!.id, role: 'host' } }
            : undefined,
        },
        include: {
          host: { select: { id: true, fullName: true, avatarUrl: true } },
          channel: { select: { id: true, name: true } },
          participants: {
            include: { user: { select: { id: true, fullName: true, avatarUrl: true } } },
          },
        },
      });

      emitToWorkspace(req.workspace!.id, SOCKET_EVENTS.HUDDLE_STARTED, meeting);

      // Post meeting card/link into channel if channelId was chosen
      if (body.channelId) {
        const scheduleNote = meeting.scheduledStart
          ? ` scheduled for ${meeting.scheduledStart.toLocaleString()}`
          : ' started now';
        const joinPath = `/app/huddles?join=${meeting.id}`;
        const msg = await prisma.message.create({
          data: {
            workspaceId: req.workspace!.id,
            channelId: body.channelId,
            senderId: req.user!.id,
            content: `📅 Meeting "${meeting.title}"${scheduleNote}. Join here: ${joinPath} (Room code: ${meeting.roomCode})`,
            metadataJson: JSON.stringify({ meetingId: meeting.id }),
          },
          include: {
            sender: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
          },
        });
        emitToRoom(`channel:${body.channelId}`, SOCKET_EVENTS.MESSAGE_NEW, msg);
      }

      for (const uid of body.inviteeIds) {
        if (uid !== req.user!.id) {
          await createNotification({
            workspaceId: req.workspace!.id,
            userId: uid,
            type: 'meeting',
            title: isScheduled ? `Meeting scheduled: ${meeting.title}` : `Huddle started: ${meeting.title}`,
            body: `Hosted by ${meeting.host.fullName}`,
            actorId: req.user!.id,
            entityType: 'meeting',
            entityId: meeting.id,
            linkUrl: `/app/huddles?join=${meeting.id}`,
          });
        }
      }

      sendSuccess(res, meeting, 201);
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.post(
  '/:meetingId/join',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const meeting = await prisma.meeting.findFirst({
        where: { id: p(req.params.meetingId), workspaceId: req.workspace!.id },
      });
      if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
      if (meeting.status === 'ended') {
        throw new AppError(400, 'MEETING_ENDED', 'This meeting has already ended');
      }

      if (meeting.status === 'scheduled') {
        await prisma.meeting.update({
          where: { id: meeting.id },
          data: { status: 'live', startedAt: new Date() },
        });
      }

      const participant = await prisma.meetingParticipant.upsert({
        where: { meetingId_userId: { meetingId: meeting.id, userId: req.user!.id } },
        update: { leftAt: null, joinedAt: new Date() },
        create: {
          meetingId: meeting.id,
          userId: req.user!.id,
          role: meeting.hostId === req.user!.id ? 'host' : 'participant',
        },
        include: {
          user: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
        },
      });

      emitToRoom(`huddle:${meeting.id}`, SOCKET_EVENTS.HUDDLE_JOINED, {
        meetingId: meeting.id,
        participant,
      });

      const activeParticipants = await prisma.meetingParticipant.findMany({
        where: { meetingId: meeting.id, leftAt: null },
        include: {
          user: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
        },
      });

      sendSuccess(res, { meeting, participant, participants: activeParticipants });
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.post(
  '/:meetingId/leave',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.meetingParticipant.updateMany({
        where: { meetingId: p(req.params.meetingId), userId: req.user!.id, leftAt: null },
        data: { leftAt: new Date(), isSharing: false },
      });

      emitToRoom(`huddle:${p(req.params.meetingId)}`, SOCKET_EVENTS.HUDDLE_LEFT, {
        meetingId: p(req.params.meetingId),
        userId: req.user!.id,
      });

      const remaining = await prisma.meetingParticipant.count({
        where: { meetingId: p(req.params.meetingId), leftAt: null },
      });
      if (remaining === 0) {
        await prisma.meeting.updateMany({
          where: { id: p(req.params.meetingId), isHuddle: true },
          data: { status: 'ended', endedAt: new Date() },
        });
      }

      sendSuccess(res, { left: true, remaining });
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.patch(
  '/:meetingId/state',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          isMuted: z.boolean().optional(),
          isVideoOn: z.boolean().optional(),
          isSharing: z.boolean().optional(),
          endMeeting: z.boolean().optional(),
        })
        .parse(req.body);

      if (body.endMeeting) {
        const meeting = await prisma.meeting.findUnique({ where: { id: p(req.params.meetingId) } });
        if (meeting && (meeting.hostId === req.user!.id || req.workspace!.roleName === 'owner')) {
          await prisma.meeting.update({
            where: { id: meeting.id },
            data: { status: 'ended', endedAt: new Date() },
          });
        }
      }

      const updated = await prisma.meetingParticipant.updateMany({
        where: { meetingId: p(req.params.meetingId), userId: req.user!.id },
        data: {
          ...(body.isMuted !== undefined ? { isMuted: body.isMuted } : {}),
          ...(body.isVideoOn !== undefined ? { isVideoOn: body.isVideoOn } : {}),
          ...(body.isSharing !== undefined ? { isSharing: body.isSharing } : {}),
        },
      });
      emitToRoom(`huddle:${p(req.params.meetingId)}`, 'huddle:state_updated', {
        meetingId: p(req.params.meetingId),
        userId: req.user!.id,
        ...body,
      });
      sendSuccess(res, { updated: updated.count });
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.post(
  '/:meetingId/invite',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { userIds, channelId } = z
        .object({
          userIds: z.array(z.string()).optional().default([]),
          channelId: z.string().optional(),
        })
        .parse(req.body);

      const meeting = await prisma.meeting.findFirst({
        where: { id: p(req.params.meetingId), workspaceId: req.workspace!.id },
        include: { host: { select: { fullName: true } } },
      });
      if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found');

      const inviter = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { fullName: true },
      });

      for (const uid of userIds) {
        if (uid !== req.user!.id) {
          await createNotification({
            workspaceId: req.workspace!.id,
            userId: uid,
            type: 'meeting',
            title: `Invited to meeting: ${meeting.title}`,
            body: `${inviter?.fullName || 'A teammate'} invited you to join right now.`,
            actorId: req.user!.id,
            entityType: 'meeting',
            entityId: meeting.id,
            linkUrl: `/app/huddles?join=${meeting.id}`,
          });
        }
      }

      if (channelId) {
        const msg = await prisma.message.create({
          data: {
            workspaceId: req.workspace!.id,
            channelId,
            senderId: req.user!.id,
            content: `🎥 Join meeting "${meeting.title}": /app/huddles?join=${meeting.id} (Room code: ${meeting.roomCode})`,
            metadataJson: JSON.stringify({ meetingId: meeting.id }),
          },
          include: {
            sender: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
          },
        });
        emitToRoom(`channel:${channelId}`, SOCKET_EVENTS.MESSAGE_NEW, msg);
      }

      sendSuccess(res, { invited: userIds.length, sharedToChannel: Boolean(channelId) });
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.get(
  '/:meetingId/chat',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const meetingId = p(req.params.meetingId);
      const meeting = await prisma.meeting.findFirst({
        where: { id: meetingId, workspaceId: req.workspace!.id },
      });
      if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found');

      const messages = await prisma.message.findMany({
        where: {
          workspaceId: req.workspace!.id,
          channelId: null,
          conversationId: null,
          deletedAt: null,
          metadataJson: { contains: `"meetingId":"${meetingId}"` },
        },
        include: {
          sender: { select: { id: true, fullName: true, avatarUrl: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });

      sendSuccess(res, messages);
    } catch (err) {
      next(err);
    }
  }
);

meetingsRouter.post(
  '/:meetingId/chat',
  requireWorkspace(PERMISSIONS.MESSAGES_SEND),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const meetingId = p(req.params.meetingId);
      const { content } = z.object({ content: z.string().trim().min(1).max(2000) }).parse(req.body);

      const meeting = await prisma.meeting.findFirst({
        where: { id: meetingId, workspaceId: req.workspace!.id },
      });
      if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found');

      const msg = await prisma.message.create({
        data: {
          workspaceId: req.workspace!.id,
          senderId: req.user!.id,
          content,
          metadataJson: JSON.stringify({ meetingId }),
        },
        include: {
          sender: { select: { id: true, fullName: true, avatarUrl: true } },
        },
      });

      emitToRoom(`huddle:${meetingId}`, 'huddle:chat', { meetingId, message: msg });
      sendSuccess(res, msg, 201);
    } catch (err) {
      next(err);
    }
  }
);
