import { SOCKET_EVENTS } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { emitToUser } from './realtime.js';
import { isEmailDeliveryConfigured, sendTransactionalEmail } from './email.service.js';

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

    const shouldSendEmail =
      isEmailDeliveryConfigured() &&
      (prefs?.emailEnabled ?? ['mention', 'meeting_invite', 'dm'].includes(params.type));

    if (!isPaused && !isDnd && shouldSendEmail) {
      const user = await prisma.user.findUnique({
        where: { id: params.userId },
        select: { email: true },
      });
      if (user?.email) {
        const fullLink = params.linkUrl
          ? params.linkUrl.startsWith('http')
            ? params.linkUrl
            : `${env.APP_URL.replace(/\/$/, '')}${params.linkUrl.startsWith('/') ? '' : '/'}${params.linkUrl}`
          : '';
        await sendTransactionalEmail({
          to: user.email,
          subject: `[OllySpace] ${params.title}`,
          text: `${params.body}${fullLink ? `\nOpen in OllySpace: ${fullLink}` : ''}`,
          html: `<p><strong>${params.title}</strong></p><p>${params.body}</p>${fullLink ? `<p><a href="${fullLink}">Open in OllySpace</a></p>` : ''}`,
        });
      }
    }
  } catch (err) {
    console.error('[Notification] Failed to dispatch notification:', err);
  }
}
