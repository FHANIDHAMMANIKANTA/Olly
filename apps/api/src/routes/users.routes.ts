import { Router } from 'express';
import { z } from 'zod';
import { presenceUpdateSchema, SOCKET_EVENTS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { emitToWorkspace } from '../services/realtime.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get('/:userId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: p(req.params.userId) },
      select: {
        id: true,
        email: true,
        fullName: true,
        displayName: true,
        avatarUrl: true,
        jobTitle: true,
        department: true,
        phone: true,
        location: true,
        timezone: true,
        aboutMe: true,
        skillsJson: true,
        socialLinksJson: true,
        privacySettingsJson: true,
        presence: true,
        statuses: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');

    const privacy = JSON.parse(user.privacySettingsJson || '{}') as {
      showEmail?: boolean;
      showPhone?: boolean;
    };
    const isSelf = req.user!.id === user.id;

    sendSuccess(res, {
      ...user,
      email: isSelf || privacy.showEmail !== false ? user.email : null,
      phone: isSelf || privacy.showPhone ? user.phone : null,
    });
  } catch (err) {
    next(err);
  }
});

usersRouter.patch('/me/profile', async (req: AuthenticatedRequest, res, next) => {
  try {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(100).optional(),
      displayName: z.string().trim().min(1).max(60).optional(),
      avatarUrl: z.string().max(500).optional().nullable(),
      jobTitle: z.string().max(100).optional().nullable(),
      department: z.string().max(100).optional().nullable(),
      phone: z.string().max(32).optional().nullable(),
      location: z.string().max(100).optional().nullable(),
      timezone: z.string().max(64).optional(),
      aboutMe: z.string().max(1000).optional().nullable(),
      skills: z.array(z.string()).optional(),
      socialLinks: z.record(z.string()).optional(),
      privacySettings: z.object({ showEmail: z.boolean(), showPhone: z.boolean() }).optional(),
    });
    const body = schema.parse(req.body);

    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(body.fullName ? { fullName: body.fullName } : {}),
        ...(body.displayName ? { displayName: body.displayName } : {}),
        ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
        ...(body.jobTitle !== undefined ? { jobTitle: body.jobTitle } : {}),
        ...(body.department !== undefined ? { department: body.department } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.location !== undefined ? { location: body.location } : {}),
        ...(body.timezone ? { timezone: body.timezone } : {}),
        ...(body.aboutMe !== undefined ? { aboutMe: body.aboutMe } : {}),
        ...(body.skills ? { skillsJson: JSON.stringify(body.skills) } : {}),
        ...(body.socialLinks ? { socialLinksJson: JSON.stringify(body.socialLinks) } : {}),
        ...(body.privacySettings
          ? { privacySettingsJson: JSON.stringify(body.privacySettings) }
          : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        displayName: true,
        avatarUrl: true,
        jobTitle: true,
        department: true,
        phone: true,
        location: true,
        timezone: true,
        aboutMe: true,
        skillsJson: true,
        socialLinksJson: true,
        privacySettingsJson: true,
      },
    });

    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

usersRouter.put('/me/presence', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = presenceUpdateSchema.parse(req.body);

    const presence = await prisma.userPresence.upsert({
      where: { userId: req.user!.id },
      update: { status: body.status, lastSeenAt: new Date() },
      create: { userId: req.user!.id, status: body.status, lastSeenAt: new Date() },
    });

    let activeStatus = null;
    if (body.customText !== undefined) {
      await prisma.userStatus.updateMany({
        where: { userId: req.user!.id, isActive: true },
        data: { isActive: false },
      });
      if (body.customText) {
        activeStatus = await prisma.userStatus.create({
          data: {
            userId: req.user!.id,
            text: body.customText,
            emoji: body.customEmoji ?? '💬',
            expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
            isActive: true,
          },
        });
      }
    }

    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: req.user!.id, isDeactivated: false },
      select: { workspaceId: true },
    });
    for (const m of memberships) {
      emitToWorkspace(m.workspaceId, SOCKET_EVENTS.PRESENCE_UPDATE, {
        userId: req.user!.id,
        status: body.status,
        customStatus: activeStatus,
      });
    }

    sendSuccess(res, { presence, customStatus: activeStatus });
  } catch (err) {
    next(err);
  }
});

usersRouter.get('/me/devices', async (req: AuthenticatedRequest, res, next) => {
  try {
    const devices = await prisma.device.findMany({
      where: { userId: req.user!.id },
      orderBy: { lastSeenAt: 'desc' },
    });
    sendSuccess(res, devices);
  } catch (err) {
    next(err);
  }
});
