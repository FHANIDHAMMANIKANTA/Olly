import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { SOCKET_EVENTS } from '@olly/shared';
import { env, getAllowedCorsOrigins } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { verifyAccessToken } from '../utils/crypto.js';

let ioInstance: SocketIOServer | null = null;
const onlineSocketsByUser = new Map<string, Set<string>>();

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function getOnlineUserIds(): string[] {
  return Array.from(onlineSocketsByUser.keys());
}

export async function initRealtimeServer(httpServer: HttpServer): Promise<SocketIOServer> {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedCorsOrigins(),
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  if (env.REDIS_URL) {
    try {
      const pubClient = new Redis(env.REDIS_URL);
      const subClient = pubClient.duplicate();
      io.adapter(createAdapter(pubClient, subClient));
      console.info('[Realtime] Connected Socket.IO Redis adapter');
    } catch (err) {
      console.warn('[Realtime] Redis adapter unavailable, falling back to in-memory:', err);
    }
  }

  io.use(async (socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string) ||
        socket.handshake.headers.authorization?.replace('Bearer ', '');

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const payload = verifyAccessToken(token);
      const session = await prisma.userSession.findUnique({
        where: { id: payload.sessionId },
        include: { user: true },
      });

      if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.isDeactivated) {
        return next(new Error('Invalid session'));
      }

      socket.data.userId = session.user.id;
      socket.data.email = session.user.email;
      socket.data.fullName = session.user.fullName;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;

    // Personal user room (synchronously)
    void socket.join(`user:${userId}`);

    // Track online sockets
    let sockets = onlineSocketsByUser.get(userId);
    if (!sockets) {
      sockets = new Set();
      onlineSocketsByUser.set(userId, sockets);
    }
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);

    let cachedMemberships: Array<{ workspaceId: string }> = [];

    // Register all event listeners synchronously to prevent race conditions on immediate client emit
    socket.on(
      SOCKET_EVENTS.ROOM_JOIN,
      async (payload: { type: 'channel' | 'conversation' | 'canvas' | 'huddle'; id: string }) => {
        try {
          if (!payload?.type || !payload?.id) return;
          if (payload.type === 'channel') {
            const channel = await prisma.channel.findUnique({ where: { id: payload.id } });
            if (!channel) return;
            const wsMember = await prisma.workspaceMember.findUnique({
              where: { workspaceId_userId: { workspaceId: channel.workspaceId, userId } },
            });
            if (!wsMember || wsMember.isDeactivated) return;
            if (channel.isPrivate) {
              const chMember = await prisma.channelMember.findUnique({
                where: { channelId_userId: { channelId: channel.id, userId } },
              });
              if (!chMember) return;
            }
            await socket.join(`channel:${channel.id}`);
          } else if (payload.type === 'conversation') {
            const convMember = await prisma.conversationMember.findUnique({
              where: { conversationId_userId: { conversationId: payload.id, userId } },
            });
            if (!convMember) return;
            await socket.join(`conversation:${payload.id}`);
          } else if (payload.type === 'canvas') {
            const canvas = await prisma.canvas.findUnique({ where: { id: payload.id } });
            if (!canvas) return;
            const wsMember = await prisma.workspaceMember.findUnique({
              where: { workspaceId_userId: { workspaceId: canvas.workspaceId, userId } },
            });
            if (!wsMember || wsMember.isDeactivated) return;
            await socket.join(`canvas:${canvas.id}`);
          } else if (payload.type === 'huddle') {
            const meeting = await prisma.meeting.findUnique({ where: { id: payload.id } });
            if (!meeting) return;
            const wsMember = await prisma.workspaceMember.findUnique({
              where: { workspaceId_userId: { workspaceId: meeting.workspaceId, userId } },
            });
            if (!wsMember || wsMember.isDeactivated) return;
            await socket.join(`huddle:${meeting.id}`);
          }
        } catch (err) {
          console.error('[Socket] room:join error:', err);
        }
      }
    );

    socket.on(SOCKET_EVENTS.ROOM_LEAVE, async (payload: { type: string; id: string }) => {
      if (payload?.type && payload?.id) {
        await socket.leave(`${payload.type}:${payload.id}`);
      }
    });

    // Typing indicators
    socket.on(
      SOCKET_EVENTS.TYPING_START,
      async (payload: { channelId?: string; conversationId?: string }) => {
        const room = payload.channelId
          ? `channel:${payload.channelId}`
          : payload.conversationId
            ? `conversation:${payload.conversationId}`
            : null;
        if (!room || !socket.rooms.has(room)) return;
        socket.to(room).emit(SOCKET_EVENTS.TYPING_START, {
          userId,
          fullName: socket.data.fullName,
          channelId: payload.channelId,
          conversationId: payload.conversationId,
        });
      }
    );

    socket.on(
      SOCKET_EVENTS.TYPING_STOP,
      async (payload: { channelId?: string; conversationId?: string }) => {
        const room = payload.channelId
          ? `channel:${payload.channelId}`
          : payload.conversationId
            ? `conversation:${payload.conversationId}`
            : null;
        if (!room || !socket.rooms.has(room)) return;
        socket.to(room).emit(SOCKET_EVENTS.TYPING_STOP, {
          userId,
          channelId: payload.channelId,
          conversationId: payload.conversationId,
        });
      }
    );

    // WebRTC peer-to-peer signaling for Huddles/Meetings
    socket.on(
      SOCKET_EVENTS.HUDDLE_SIGNAL,
      (payload: { meetingId: string; targetUserId: string; signal: unknown }) => {
        if (!payload?.meetingId || !payload?.targetUserId) return;
        if (!socket.rooms.has(`huddle:${payload.meetingId}`)) return;
        io.to(`user:${payload.targetUserId}`).emit(SOCKET_EVENTS.HUDDLE_SIGNAL, {
          meetingId: payload.meetingId,
          fromUserId: userId,
          fromUserName: socket.data.fullName,
          signal: payload.signal,
        });
      }
    );

    // Real-time collaborative canvas cursor & OT operations
    socket.on(
      SOCKET_EVENTS.CANVAS_OP,
      (payload: { canvasId: string; blocks: unknown[]; version: number }) => {
        if (!payload?.canvasId || !socket.rooms.has(`canvas:${payload.canvasId}`)) return;
        socket.to(`canvas:${payload.canvasId}`).emit(SOCKET_EVENTS.CANVAS_OP, {
          canvasId: payload.canvasId,
          blocks: payload.blocks,
          version: payload.version,
          userId,
          fullName: socket.data.fullName,
        });
      }
    );

    socket.on(
      SOCKET_EVENTS.CANVAS_CURSOR,
      (payload: { canvasId: string; blockId: string }) => {
        if (!payload?.canvasId || !socket.rooms.has(`canvas:${payload.canvasId}`)) return;
        socket.to(`canvas:${payload.canvasId}`).emit(SOCKET_EVENTS.CANVAS_CURSOR, {
          canvasId: payload.canvasId,
          blockId: payload.blockId,
          userId,
          fullName: socket.data.fullName,
        });
      }
    );

    socket.on('disconnect', async () => {
      const userSockets = onlineSocketsByUser.get(userId);
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          onlineSocketsByUser.delete(userId);
          await prisma.userPresence
            .upsert({
              where: { userId },
              update: { status: 'offline', lastSeenAt: new Date() },
              create: { userId, status: 'offline', lastSeenAt: new Date() },
            })
            .catch(() => {});

          for (const m of cachedMemberships) {
            io.to(`workspace:${m.workspaceId}`).emit(SOCKET_EVENTS.USER_OFFLINE, {
              userId,
              status: 'offline',
              lastSeenAt: new Date().toISOString(),
            });
          }
        }
      }
    });

    // Join all workspace rooms & update presence asynchronously
    void (async () => {
      try {
        cachedMemberships = await prisma.workspaceMember.findMany({
          where: { userId, isDeactivated: false },
          select: { workspaceId: true },
        });
        for (const m of cachedMemberships) {
          await socket.join(`workspace:${m.workspaceId}`);
          if (wasOffline) {
            io.to(`workspace:${m.workspaceId}`).emit(SOCKET_EVENTS.USER_ONLINE, {
              userId,
              status: 'active',
              timestamp: new Date().toISOString(),
            });
          }
        }
        if (wasOffline) {
          await prisma.userPresence.upsert({
            where: { userId },
            update: { status: 'active', lastSeenAt: new Date() },
            create: { userId, status: 'active', lastSeenAt: new Date() },
          });
        }
      } catch (err) {
        console.error('[Socket] Post-connect setup error:', err);
      }
    })();
  });

  ioInstance = io;
  return io;
}

export function emitToRoom(room: string, event: string, payload: unknown): void {
  ioInstance?.to(room).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}

export function emitToWorkspace(workspaceId: string, event: string, payload: unknown): void {
  ioInstance?.to(`workspace:${workspaceId}`).emit(event, payload);
}
