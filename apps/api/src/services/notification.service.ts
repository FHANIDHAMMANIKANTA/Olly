import { SOCKET_EVENTS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import { emitToUser } from './realtime.js';
import { sendTransactionalEmail } from './email.service.js';

export async function createNotification(params: {
  workspaceId: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  linkUrl?: string;
  actorId?: string;
  entityType?: string;
  entityId?: string;
}): Promise<void> {
  try {
    const prefs = await prisma.userNotificationSetting.findUnique({
      where: {
        userId_workspaceId: {
          userId: params.userId,
          workspaceId: params.workspaceId,
        },
      },
    });

    const isPaused = prefs?.pausedUntil && prefs.pausedUntil > new Date();
    const isDnd = Boolean(prefs?.dndEnabled);

    const notification = await prisma.notification.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        type: params.type,
        title: params.title,
        body: params.body,
        linkUrl: params.linkUrl ?? null,
        actorId: params.actorId ?? null,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
      },
    });

    if (!isPaused && !isDnd && (prefs?.inAppEnabled ?? true)) {
      emitToUser(params.userId, SOCKET_EVENTS.NOTIFICATION_NEW, notification);
    }

    if (!isPaused && !isDnd && prefs?.emailEnabled) {
      const user = await prisma.user.findUnique({
        where: { id: params.userId },
        select: { email: true },
      });
      if (user?.email) {
        await sendTransactionalEmail({
          to: user.email,
          subject: `[Olly] ${params.title}`,
          text: `${params.body}${params.linkUrl ? `\nOpen: ${params.linkUrl}` : ''}`,
          html: `<p><strong>${params.title}</strong></p><p>${params.body}</p>`,
        });
      }
    }
  } catch (err) {
    console.error('[Notification] Failed to dispatch notification:', err);
  }
}
