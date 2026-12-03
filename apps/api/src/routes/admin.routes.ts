import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@olly/shared';
import { prisma } from '../db/prisma.js';
import {
  requireAuth,
  requireWorkspace,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.service.js';
import { getOnlineUserIds } from '../services/realtime.js';
import { ensureGlobalPermissions } from '../services/workspace.service.js';
import { sendSuccess } from '../utils/response.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

adminRouter.get(
  '/overview',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const wid = req.workspace!.id;
      const [
        totalMembers,
        totalChannels,
        totalMessages,
        storageAgg,
        activeIntegrations,
        pendingInvites,
        subscription,
        totalTasks,
        completedTasks,
        workflowRuns,
      ] = await Promise.all([
        prisma.workspaceMember.count({ where: { workspaceId: wid, isDeactivated: false } }),
        prisma.channel.count({ where: { workspaceId: wid, deletedAt: null } }),
        prisma.message.count({ where: { workspaceId: wid, deletedAt: null } }),
        prisma.fileRecord.aggregate({
          where: { workspaceId: wid, deletedAt: null },
          _sum: { sizeBytes: true },
        }),
        prisma.integration.count({ where: { workspaceId: wid, status: 'connected' } }),
        prisma.workspaceInvitation.count({ where: { workspaceId: wid, status: 'pending' } }),
        prisma.subscription.findUnique({ where: { workspaceId: wid } }),
        prisma.task.count({ where: { workspaceId: wid, deletedAt: null } }),
        prisma.task.count({ where: { workspaceId: wid, deletedAt: null, status: 'completed' } }),
        prisma.workflowExecution.count({ where: { workflow: { workspaceId: wid } } }),
      ]);

      sendSuccess(res, {
        totalMembers,
        activeUsersOnline: getOnlineUserIds().length,
        totalChannels,
        totalMessages,
        storageBytes: storageAgg._sum.sizeBytes || 0,
        activeIntegrations,
        pendingInvites,
        subscription,
        totalTasks,
        completedTasks,
        workflowRuns,
      });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/analytics',
  requireWorkspace(PERMISSIONS.ANALYTICS_VIEW),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const wid = req.workspace!.id;
      const channels = await prisma.channel.findMany({
        where: { workspaceId: wid, deletedAt: null },
        include: { _count: { select: { messages: true, members: true } } },
        orderBy: { messages: { _count: 'desc' } },
        take: 10,
      });

      const recentMessages = await prisma.message.findMany({
        where: { workspaceId: wid, deletedAt: null },
        select: { createdAt: true, senderId: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });

      const dailyBuckets = new Map<string, number>();
      const activeSenders = new Set<string>();
      for (const m of recentMessages) {
        const day = m.createdAt.toISOString().slice(0, 10);
        dailyBuckets.set(day, (dailyBuckets.get(day) || 0) + 1);
        activeSenders.add(m.senderId);
      }

      const [fileStats, meetingCount, tasksByStatus] = await Promise.all([
        prisma.fileRecord.groupBy({
          by: ['category'],
          where: { workspaceId: wid, deletedAt: null },
          _count: { id: true },
          _sum: { sizeBytes: true },
        }),
        prisma.meeting.count({ where: { workspaceId: wid } }),
        prisma.task.groupBy({
          by: ['status'],
          where: { workspaceId: wid, deletedAt: null },
          _count: { id: true },
        }),
      ]);

      sendSuccess(res, {
        dailyActiveUsers: activeSenders.size,
        messagesByDay: Array.from(dailyBuckets.entries())
          .map(([date, count]) => ({ date, count }))
          .sort((a, b) => a.date.localeCompare(b.date)),
        topChannels: channels.map((c) => ({
          id: c.id,
          name: c.name,
          messages: c._count.messages,
          members: c._count.members,
        })),
        filesByCategory: fileStats.map((f) => ({
          category: f.category,
          count: f._count.id,
          bytes: f._sum.sizeBytes || 0,
        })),
        meetingCount,
        tasksByStatus: tasksByStatus.map((t) => ({ status: t.status, count: t._count.id })),
      });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/analytics/export.csv',
  requireWorkspace(PERMISSIONS.ANALYTICS_VIEW),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const channels = await prisma.channel.findMany({
        where: { workspaceId: req.workspace!.id, deletedAt: null },
        include: { _count: { select: { messages: true, members: true } } },
      });
      const rows = [
        'channel_id,channel_name,type,is_private,members,messages',
        ...channels.map(
          (c) =>
            `"${c.id}","${c.name}","${c.type}",${c.isPrivate},${c._count.members},${c._count.messages}`
        ),
      ].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="olly-workspace-analytics.csv"');
      res.send(rows);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/audit-logs',
  requireWorkspace(PERMISSIONS.AUDIT_VIEW),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const logs = await prisma.auditLog.findMany({
        where: { workspaceId: req.workspace!.id },
        include: { actor: { select: { id: true, fullName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      sendSuccess(res, logs);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/roles',
  requireWorkspace(PERMISSIONS.WORKSPACE_READ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const permMap = await ensureGlobalPermissions();
      const [roles, permissions] = await Promise.all([
        prisma.role.findMany({
          where: { workspaceId: req.workspace!.id },
          include: {
            permissions: { include: { permission: true } },
            _count: { select: { members: true } },
          },
        }),
        prisma.permission.findMany({ orderBy: { key: 'asc' } }),
      ]);
      void permMap;
      sendSuccess(res, { roles, permissions });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/roles',
  requireWorkspace(PERMISSIONS.ROLES_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          name: z.string().trim().min(2).max(40),
          description: z.string().max(250).optional(),
          permissionKeys: z.array(z.string()),
        })
        .parse(req.body);

      const perms = await prisma.permission.findMany({
        where: { key: { in: body.permissionKeys } },
      });

      const role = await prisma.role.create({
        data: {
          workspaceId: req.workspace!.id,
          name: body.name.toLowerCase(),
          description: body.description ?? '',
          isSystem: false,
          permissions: {
            create: perms.map((p) => ({ permissionId: p.id })),
          },
        },
        include: { permissions: { include: { permission: true } } },
      });

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'role.created',
        targetType: 'role',
        targetId: role.id,
        details: { name: role.name, permissions: body.permissionKeys },
      });

      sendSuccess(res, role, 201);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.put(
  '/security-policy',
  requireWorkspace(PERMISSIONS.SECURITY_MANAGE),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          requireMfa: z.boolean().optional(),
          allowedDomains: z.array(z.string()).optional(),
          minPasswordLength: z.number().int().min(8).max(64).optional(),
          retentionDays: z.number().int().min(7).max(3650).optional(),
          maxUploadMb: z.number().int().min(1).max(500).optional(),
          allowExternalSharing: z.boolean().optional(),
          aiEnabled: z.boolean().optional(),
        })
        .parse(req.body);

      const ws = await prisma.workspace.findUnique({ where: { id: req.workspace!.id } });
      const current = JSON.parse(ws?.securityPolicyJson || '{}') as Record<string, unknown>;
      const merged = { ...current, ...body };

      const updated = await prisma.workspace.update({
        where: { id: req.workspace!.id },
        data: { securityPolicyJson: JSON.stringify(merged) },
      });

      await recordAuditLog({
        workspaceId: req.workspace!.id,
        actorId: req.user!.id,
        action: 'security_policy.updated',
        targetType: 'workspace',
        targetId: req.workspace!.id,
        details: merged,
      });

      sendSuccess(res, { securityPolicy: merged, workspace: updated });
    } catch (err) {
      next(err);
    }
  }
);
