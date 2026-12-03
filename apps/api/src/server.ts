import http from 'node:http';
import { SOCKET_EVENTS } from '@olly/shared';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './db/prisma.js';
import { emitToRoom, initRealtimeServer } from './services/realtime.js';

async function bootstrap() {
  const app = createApp();
  const server = http.createServer(app);

  await initRealtimeServer(server);

  // Scheduled message background dispatcher
  setInterval(async () => {
    try {
      const dueMessages = await prisma.message.findMany({
        where: {
          isScheduledSent: false,
          scheduledFor: { lte: new Date() },
          deletedAt: null,
        },
        include: {
          sender: { select: { id: true, fullName: true, displayName: true, avatarUrl: true } },
          attachments: { include: { file: true } },
          reactions: true,
        },
        take: 25,
      });

      for (const msg of dueMessages) {
        await prisma.message.update({
          where: { id: msg.id },
          data: { isScheduledSent: true },
        });
        const room = msg.channelId
          ? `channel:${msg.channelId}`
          : `conversation:${msg.conversationId}`;
        emitToRoom(room, SOCKET_EVENTS.MESSAGE_NEW, msg);
      }
    } catch (err) {
      console.error('[Scheduler] Failed dispatching scheduled messages:', err);
    }
  }, 15000);

  server.listen(env.PORT, () => {
    console.log(`[Olly API] Running on http://localhost:${env.PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('[Olly API] Failed to start:', err);
  process.exit(1);
});
