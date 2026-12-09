import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { createWorkspaceSchema, PERMISSIONS } from '@olly/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { buildOtpEmailHtml, sendTransactionalEmail } from '../services/email.service.js';
import {
  listSupabaseDatastoreItems,
  syncMemberToSupabaseDatastore,
  syncSupabaseAuthUser,
  syncUserToSupabaseDatastore,
  upsertSupabaseDatastoreItem,
} from '../services/supabase.service.js';
import { createWorkspaceWithDefaults } from '../services/workspace.service.js';
import { dispatchWorkflowEvent } from '../services/workflow.service.js';
import { generateOtpCode, generateSecureToken, hashPassword, hashToken } from '../utils/crypto.js';
import { AppError, p, sendSuccess } from '../utils/response.js';

export const workspacesRouter = Router();
workspacesRouter.use(requireAuth);

workspacesRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: req.user!.id, isDeactivated: false },
      include: {
        workspace: {
          include: {
            subscription: true,
            _count: { select: { members: true, channels: true } },
          },
        },
        role: true,
      },
    });
    sendSuccess(
      res,
      memberships
        .filter((m) => !m.workspace.deletedAt)
        .map((m) => ({
          ...m.workspace,
          role: m.role.name,
        }))
    );
  } catch (err) {
    next(err);
  }
});

workspacesRouter.post('/otp/send', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().email().toLowerCase() }).parse(req.body);
    if (email !== req.user!.email.toLowerCase()) {
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        throw new AppError(
          409,
          'EMAIL_EXISTS',
          'That email belongs to another account. Use your own email or enter a new email.'
        );
      }
    }

    const otp = generateOtpCode(8);
    const challengeToken = jwt.sign(
      { purpose: 'workspace_create_otp', userId: req.user!.id, email, codeHash: hashToken(otp) },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );

    const emailResult = await sendTransactionalEmail({
      to: email,
      subject: `Verify your email to create an OllySpace workspace (${otp})`,
      text: `Your 8-character OllySpace workspace verification OTP is: ${otp}. It expires in 15 minutes.`,
      html: buildOtpEmailHtml(
        'Verify your email to create a workspace',
        'Enter this 8-character OTP code on OllySpace to verify your email and create your new workspace.',
        otp
      ),
      devCode: otp,
    });

    sendSuccess(res, {
      sent: true,
      challengeToken,
      emailVerification: emailResult,
    });
  } catch (err) {
    next(err);
  }
});

workspacesRouter.post('/otp/verify', async (req: AuthenticatedRequest, res, next) => {
  try {
    const schema = z.object({
      email: z.string().trim().email().toLowerCase(),
      code: z.string().trim().min(8, 'Enter all 8 characters of your OTP').max(8),
      challengeToken: z.string().min(10),
    });
    const body = schema.parse(req.body);

    let decoded: { purpose?: string; userId?: string; email?: string; codeHash?: string };
    try {
      decoded = jwt.verify(body.challengeToken, env.JWT_ACCESS_SECRET) as {
        purpose?: string;
        userId?: string;
        email?: string;
        codeHash?: string;
      };
    } catch {
      throw new AppError(400, 'OTP_EXPIRED', 'Verification session expired. Request a new 8-character OTP.');
    }

    if (
      decoded.purpose !== 'workspace_create_otp' ||
      decoded.userId !== req.user!.id ||
      decoded.email?.toLowerCase() !== body.email ||
      decoded.codeHash !== hashToken(body.code.toUpperCase())
    ) {
      throw new AppError(400, 'INVALID_OTP', 'Invalid 8-character OTP code. Please check and try again.');
    }

    const verifiedEmailToken = jwt.sign(
      { purpose: 'workspace_email_verified', userId: req.user!.id, email: body.email },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '30m' }
    );

    sendSuccess(res, { verified: true, verifiedEmailToken });
  } catch (err) {
    next(err);
  }
});

workspacesRouter.post('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = createWorkspaceSchema
      .extend({
        country: z.string().max(100).optional(),
        fullName: z.string().trim().min(2).max(100).optional(),
        avatarUrl: z.string().max(1_000_000).optional(),
      })
      .parse(req.body);

    if (body.fullName || body.avatarUrl) {
      await prisma.user.update({
        where: { id: req.user!.id },
        data: {
          ...(body.fullName ? { fullName: body.fullName } : {}),
          ...(body.avatarUrl ? { avatarUrl: body.avatarUrl } : {}),
        },
      });
    }

    const result = await createWorkspaceWithDefaults({
      ownerId: req.user!.id,
      name: body.name,
      description: body.description,
      companySize: body.companySize,
      country: body.country,
    });
    await recordAuditLog({
      workspaceId: result.workspace.id,
      actorId: req.user!.id,
      action: 'workspace.created',
      targetType: 'workspace',
      targetId: result.workspace.id,
    });
    sendSuccess(res, result, 201);
  } catch (err) {
    next(err);
  }
});

workspacesRouter.get(
  '/:workspaceId',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const workspace = await prisma.workspace.findUnique({
        where: { id: req.workspace!.id },
        include: {
          subscription: true,
          roles: { include: { permissions: { include: { permission: true } } } },
          _count: { select: { members: true, channels: true, files: true } },
        },
      });
      sendSuccess(res, {
        ...workspace,
        currentRole: req.workspace!.roleName,
        permissions: Array.from(req.workspace!.permissions),
      });
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.patch(
  '/:workspaceId',
  requireWorkspace(PERMISSIONS.WORKSPACE_UPDATE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(2).max(80).optional(),
        description: z.string().max(500).optional(),
        industry: z.string().max(100).optional(),
        companySize: z.string().max(50).optional(),
        timezone: z.string().max(64).optional(),
        defaultLanguage: z.string().max(16).optional(),
        logoUrl: z.string().max(500).optional().nullable(),
        brandingJson: z.string().optional(),
        securityPolicyJson: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const updated = await prisma.workspace.update({
        where: { id: req.workspace!.id },
        data: body,
      });
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'workspace.updated',
        targetType: 'workspace',
        targetId: req.workspace!.id,
        details: body,
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.delete(
  '/:workspaceId',
  requireWorkspace(PERMISSIONS.WORKSPACE_DELETE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.workspace.update({
        where: { id: req.workspace!.id },
        data: { deletedAt: new Date() },
      });
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'workspace.deleted',
        targetType: 'workspace',
        targetId: req.workspace!.id,
      });
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.get(
  '/:workspaceId/export',
  requireWorkspace(PERMISSIONS.WORKSPACE_EXPORT),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const [workspace, channels, members, projects, tasks] = await Promise.all([
        prisma.workspace.findUnique({ where: { id: req.workspace!.id } }),
        prisma.channel.findMany({ where: { workspaceId: req.workspace!.id, deletedAt: null } }),
        prisma.workspaceMember.findMany({
          where: { workspaceId: req.workspace!.id },
          include: { user: { select: { id: true, email: true, fullName: true } }, role: true },
        }),
        prisma.project.findMany({ where: { workspaceId: req.workspace!.id, deletedAt: null } }),
        prisma.task.findMany({ where: { workspaceId: req.workspace!.id, deletedAt: null } }),
      ]);
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'workspace.exported',
        targetType: 'workspace',
        targetId: req.workspace!.id,
      });
      sendSuccess(res, {
        exportedAt: new Date().toISOString(),
        workspace,
        channels,
        members,
        projects,
        tasks,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Members & Invitations
workspacesRouter.get(
  '/:workspaceId/members',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const members = await prisma.workspaceMember.findMany({
        where: { workspaceId: req.workspace!.id },
        include: {
          role: true,
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              displayName: true,
              avatarUrl: true,
              jobTitle: true,
              department: true,
              location: true,
              aboutMe: true,
              timezone: true,
              presence: true,
              statuses: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
            },
          },
        },
        orderBy: { joinedAt: 'asc' },
      });
      sendSuccess(res, members);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post(
  '/:workspaceId/invitations',
  requireWorkspace(PERMISSIONS.MEMBERS_INVITE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { email, roleName } = z
        .object({
          email: z.string().trim().email().toLowerCase(),
          roleName: z.string().default('member'),
        })
        .parse(req.body);

      const token = generateSecureToken(24);
      const invite = await prisma.workspaceInvitation.create({
        data: {
          workspaceId: req.workspace!.id,
          email,
          roleName,
          invitedById: req.user!.id,
          token,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      const ws = await prisma.workspace.findUnique({
        where: { id: req.workspace!.id },
        select: { name: true },
      });
      const wsName = ws?.name || 'OllySpace';
      const appBase = env.APP_URL.replace(/\/$/, '');
      const inviteLink = `${appBase}/register?invite=${token}`;
      const emailResult = await sendTransactionalEmail({
        to: email,
        subject: `You have been invited to join ${wsName} on OllySpace`,
        text: `You have been invited to join ${wsName} on OllySpace. Click to join: ${inviteLink} — or paste this Invite token inside OllySpace (Sign In -> "Have a workspace invite token?", or Workspace menu -> "+ Join with invite token"): ${token}`,
        html: `<p>You have been invited to join <strong>${wsName}</strong> on <strong>OllySpace</strong>.</p><p><a href="${inviteLink}">Accept workspace invitation</a></p><p>Or paste this Invite token inside OllySpace (<em>Sign In &rarr; Have a workspace invite token?</em> or <em>Workspace menu &rarr; + Join with invite token</em>):</p><p><code>${token}</code></p>`,
        devCode: token,
      });

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'member.invited',
        targetType: 'invitation',
        targetId: invite.id,
        details: { email, roleName },
      });

      sendSuccess(res, { invitation: invite, emailResult }, 201);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.get(
  '/:workspaceId/invitations',
  requireWorkspace(PERMISSIONS.MEMBERS_INVITE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const invitations = await prisma.workspaceInvitation.findMany({
        where: { workspaceId: req.workspace!.id },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, invitations);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post('/invitations/accept', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(8) }).parse(req.body);
    const invite = await prisma.workspaceInvitation.findUnique({ where: { token } });
    if (!invite || invite.status !== 'pending' || invite.expiresAt < new Date()) {
      throw new AppError(400, 'INVALID_INVITE', 'Invitation is invalid or expired');
    }

    const role =
      (await prisma.role.findUnique({
        where: { workspaceId_name: { workspaceId: invite.workspaceId, name: invite.roleName } },
      })) ||
      (await prisma.role.findFirst({ where: { workspaceId: invite.workspaceId, name: 'member' } }));

    if (!role) throw new AppError(500, 'ROLE_MISSING', 'Workspace role missing');

    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: req.user!.id } },
      update: { isDeactivated: false, roleId: role.id },
      create: {
        workspaceId: invite.workspaceId,
        userId: req.user!.id,
        roleId: role.id,
        isGuest: invite.roleName === 'guest',
      },
    });

    // Join default public channels
    const defaultChannels = await prisma.channel.findMany({
      where: { workspaceId: invite.workspaceId, isDefault: true, isPrivate: false },
    });
    for (const ch of defaultChannels) {
      await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: ch.id, userId: req.user!.id } },
        update: {},
        create: { channelId: ch.id, userId: req.user!.id, role: 'member' },
      });
    }

    await prisma.workspaceInvitation.update({
      where: { id: invite.id },
      data: { status: 'accepted', acceptedAt: new Date() },
    });

    await dispatchWorkflowEvent({
      workspaceId: invite.workspaceId,
      triggerType: 'member_joined',
      payload: { userId: req.user!.id, email: req.user!.email },
    });

    sendSuccess(res, { workspaceId: invite.workspaceId, joined: true });
  } catch (err) {
    next(err);
  }
});

workspacesRouter.patch(
  '/:workspaceId/members/:memberId',
  requireWorkspace(PERMISSIONS.MEMBERS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        roleId: z.string().optional(),
        department: z.string().max(100).optional(),
        isDeactivated: z.boolean().optional(),
        isGuest: z.boolean().optional(),
      });
      const body = schema.parse(req.body);
      const target = await prisma.workspaceMember.findUnique({
        where: { id: p(req.params.memberId) },
        include: { role: true },
      });
      if (!target || target.workspaceId !== req.workspace!.id) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'Workspace member not found');
      }
      if (target.role.name === 'owner' && (body.isDeactivated || (body.roleId && body.roleId !== target.roleId))) {
        const ownerCount = await prisma.workspaceMember.count({
          where: { workspaceId: req.workspace!.id, isDeactivated: false, role: { name: 'owner' } },
        });
        if (ownerCount <= 1) {
          throw new AppError(400, 'LAST_OWNER', 'Workspace must retain at least one active owner');
        }
      }

      const updated = await prisma.workspaceMember.update({
        where: { id: target.id },
        data: body,
        include: { role: true, user: { select: { id: true, email: true, fullName: true } } },
      });
      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'member.updated',
        targetType: 'workspace_member',
        targetId: updated.id,
        details: body,
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post(
  '/:workspaceId/members/direct-add',
  requireWorkspace(PERMISSIONS.MEMBERS_INVITE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        email: z.string().trim().email().toLowerCase(),
        fullName: z.string().trim().min(2).max(100).optional(),
        roleName: z.enum(['member', 'admin', 'guest']).default('member'),
        department: z.string().max(100).optional(),
      });
      const body = schema.parse(req.body);

      const role =
        (await prisma.role.findUnique({
          where: {
            workspaceId_name: {
              workspaceId: req.workspace!.id,
              name: body.roleName,
            },
          },
        })) ||
        (await prisma.role.findFirst({
          where: { workspaceId: req.workspace!.id, name: 'member' },
        }));

      if (!role) {
        throw new AppError(500, 'ROLE_MISSING', 'Workspace role missing');
      }

      let user = await prisma.user.findUnique({ where: { email: body.email } });
      let tempPassword: string | undefined;

      if (!user) {
        const displayName = body.fullName
          ? body.fullName.trim()
          : body.email.split('@')[0];
        tempPassword = `Olly@${generateSecureToken(4)}`;
        user = await prisma.user.create({
          data: {
            email: body.email,
            fullName: displayName,
            displayName: displayName.split(' ')[0].toLowerCase(),
            department: body.department ?? null,
            passwordHash: await hashPassword(tempPassword),
            emailVerified: true,
          },
        });
      }

      const membership = await prisma.workspaceMember.upsert({
        where: {
          workspaceId_userId: { workspaceId: req.workspace!.id, userId: user.id },
        },
        update: {
          isDeactivated: false,
          roleId: role.id,
          isGuest: body.roleName === 'guest',
          ...(body.department ? { department: body.department } : {}),
        },
        create: {
          workspaceId: req.workspace!.id,
          userId: user.id,
          roleId: role.id,
          isGuest: body.roleName === 'guest',
          department: body.department ?? null,
        },
        include: {
          role: true,
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              displayName: true,
              avatarUrl: true,
            },
          },
        },
      });

      // Automatically join public default channels so they appear right away
      const publicChannels = await prisma.channel.findMany({
        where: {
          workspaceId: req.workspace!.id,
          isPrivate: false,
          isArchived: false,
          deletedAt: null,
        },
      });
      for (const ch of publicChannels) {
        await prisma.channelMember.upsert({
          where: { channelId_userId: { channelId: ch.id, userId: user.id } },
          update: {},
          create: { channelId: ch.id, userId: user.id, role: 'member' },
        });
      }

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'member.direct_added',
        targetType: 'workspace_member',
        targetId: membership.id,
        details: { email: body.email, roleName: body.roleName },
      });

      await dispatchWorkflowEvent({
        workspaceId: req.workspace!.id,
        triggerType: 'member_joined',
        payload: { userId: user.id, email: user.email },
      });

      if (tempPassword) {
        void syncSupabaseAuthUser({
          email: user.email,
          password: tempPassword,
          fullName: user.fullName,
          emailConfirm: true,
        });
      }
      void syncUserToSupabaseDatastore({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        emailVerified: true,
      });
      void syncMemberToSupabaseDatastore({
        id: membership.id,
        workspaceId: req.workspace!.id,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        roleName: membership.role.name,
        department: membership.department,
        isDeactivated: membership.isDeactivated,
      });

      const ws = await prisma.workspace.findUnique({
        where: { id: req.workspace!.id },
        select: { name: true },
      });
      const wsName = ws?.name || 'OllySpace';
      const loginUrl = `${env.APP_URL.replace(/\/$/, '')}/login`;
      const emailResult = await sendTransactionalEmail({
        to: user.email,
        subject: `You were added to ${wsName} on OllySpace`,
        text: tempPassword
          ? `Hi ${user.fullName}, you were added to ${wsName} on OllySpace. Sign in at ${loginUrl} with ${user.email} and starter password ${tempPassword} (or Continue with Google).`
          : `Hi ${user.fullName}, you were added to ${wsName} on OllySpace. Sign in at ${loginUrl} using your email or Continue with Google.`,
        html: tempPassword
          ? `<p>Hi <strong>${user.fullName}</strong>,</p><p>You have been added to <strong>${wsName}</strong> on OllySpace.</p><p>Sign in at <a href="${loginUrl}">${loginUrl}</a> using:</p><ul><li>Email: <code>${user.email}</code></li><li>Starter password: <code>${tempPassword}</code></li></ul><p>Or click <strong>Continue with Google</strong> with this Gmail address.</p>`
          : `<p>Hi <strong>${user.fullName}</strong>,</p><p>You have been added to <strong>${wsName}</strong> on OllySpace.</p><p>Sign in at <a href="${loginUrl}">${loginUrl}</a> using your email or <strong>Continue with Google</strong>.</p>`,
      });

      sendSuccess(
        res,
        {
          member: membership,
          isNewAccount: Boolean(tempPassword),
          ...(tempPassword ? { starterPassword: tempPassword } : {}),
          emailResult,
        },
        201
      );
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post(
  '/:workspaceId/members/bulk-import',
  requireWorkspace(PERMISSIONS.MEMBERS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        users: z.array(
          z.object({
            email: z.string().email().toLowerCase(),
            fullName: z.string().min(2),
            department: z.string().optional(),
            roleName: z.string().default('member'),
          })
        ),
      });
      const { users } = schema.parse(req.body);
      const imported: string[] = [];

      for (const item of users) {
        let user = await prisma.user.findUnique({ where: { email: item.email } });
        if (!user) {
          user = await prisma.user.create({
            data: {
              email: item.email,
              fullName: item.fullName,
              displayName: item.fullName.split(' ')[0],
              department: item.department ?? null,
              passwordHash: await hashPassword(generateSecureToken(12)),
            },
          });
        }
        const role =
          (await prisma.role.findUnique({
            where: { workspaceId_name: { workspaceId: req.workspace!.id, name: item.roleName } },
          })) ||
          (await prisma.role.findFirst({ where: { workspaceId: req.workspace!.id, name: 'member' } }));
        if (role) {
          await prisma.workspaceMember.upsert({
            where: { workspaceId_userId: { workspaceId: req.workspace!.id, userId: user.id } },
            update: { isDeactivated: false, department: item.department ?? null },
            create: {
              workspaceId: req.workspace!.id,
              userId: user.id,
              roleId: role.id,
              department: item.department ?? null,
              isGuest: item.roleName === 'guest',
            },
          });
          imported.push(item.email);
        }
      }
      sendSuccess(res, { importedCount: imported.length, emails: imported }, 201);
    } catch (err) {
      next(err);
    }
  }
);

// User Groups (@developers, @designers, etc.)
workspacesRouter.get(
  '/:workspaceId/groups',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const groups = await prisma.userGroup.findMany({
        where: { workspaceId: req.workspace!.id },
        include: {
          members: {
            include: { user: { select: { id: true, fullName: true, email: true, avatarUrl: true } } },
          },
        },
        orderBy: { name: 'asc' },
      });
      sendSuccess(res, groups);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post(
  '/:workspaceId/groups',
  requireWorkspace(PERMISSIONS.MEMBERS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(2).max(60),
        handle: z
          .string()
          .trim()
          .min(2)
          .max(40)
          .transform((v) => v.toLowerCase().replace(/[^a-z0-9-_]+/g, '')),
        description: z.string().max(300).optional().default(''),
        memberIds: z.array(z.string()).optional().default([]),
      });
      const body = schema.parse(req.body);
      const group = await prisma.userGroup.create({
        data: {
          workspaceId: req.workspace!.id,
          name: body.name,
          handle: body.handle,
          description: body.description,
          createdById: req.user!.id,
          members: {
            create: body.memberIds.map((userId) => ({ userId })),
          },
        },
        include: { members: true },
      });
      sendSuccess(res, group, 201);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post(
  '/:workspaceId/groups/:groupId/members',
  requireWorkspace(PERMISSIONS.MEMBERS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { userId } = z.object({ userId: z.string() }).parse(req.body);
      const member = await prisma.userGroupMember.upsert({
        where: { groupId_userId: { groupId: p(req.params.groupId), userId } },
        update: {},
        create: { groupId: p(req.params.groupId), userId },
      });
      sendSuccess(res, member, 201);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.delete(
  '/:workspaceId/groups/:groupId',
  requireWorkspace(PERMISSIONS.MEMBERS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.userGroup.deleteMany({
        where: { id: p(req.params.groupId), workspaceId: req.workspace!.id },
      });
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.delete(
  '/:workspaceId/groups/:groupId/members/:userId',
  requireWorkspace(PERMISSIONS.MEMBERS_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await prisma.userGroupMember.deleteMany({
        where: { groupId: p(req.params.groupId), userId: p(req.params.userId) },
      });
      sendSuccess(res, { removed: true });
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.get(
  '/:workspaceId/datastore',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await listSupabaseDatastoreItems(req.workspace!.id);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

workspacesRouter.post(
  '/:workspaceId/datastore',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const schema = z.object({
        key: z.string().trim().min(1).max(120),
        category: z.string().trim().min(1).max(60).default('team'),
        payload: z.record(z.unknown()),
      });
      const body = schema.parse(req.body);
      const item = await upsertSupabaseDatastoreItem({
        workspaceId: req.workspace!.id,
        key: body.key,
        category: body.category,
        payload: body.payload,
        updatedBy: req.user!.id,
      });
      sendSuccess(res, item, 201);
    } catch (err) {
      next(err);
    }
  }
);
